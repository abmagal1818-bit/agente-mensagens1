// Correção 23/12/2026 — copia as fotos de clientes que já estão na pasta PÚBLICA
// (bucket "veiculos", pasta "fotos-clientes/") para o bucket PRIVADO "fotos-clientes".
//
// Uso (com as mesmas variáveis do servidor):
//   SUPABASE_URL=... SUPABASE_KEY=... node scripts/migrar-fotos-clientes.js
//       → só copia e confere. Não apaga nada.
//   SUPABASE_URL=... SUPABASE_KEY=... node scripts/migrar-fotos-clientes.js --apagar-originais
//       → copia, confere e, se TODAS as cópias deram certo, apaga as originais da pasta pública.
//
// O painel funciona nos dois momentos: antes de apagar, mostra a cópia privada; se alguma
// foto não foi copiada, continua mostrando a original.
const { createClient } = require("@supabase/supabase-js");

const ORIGEM_BUCKET = "veiculos";
const ORIGEM_PASTA = "fotos-clientes";
const DESTINO_BUCKET = process.env.BUCKET_FOTOS_CLIENTES || "fotos-clientes";
const apagarOriginais = process.argv.includes("--apagar-originais");

function papelDaChave(chave) {
  if (!chave) return "vazia";
  if (chave.startsWith("sb_secret_")) return "service_role";
  if (chave.startsWith("sb_publishable_")) return "anon";
  try {
    const payload = JSON.parse(Buffer.from(chave.split(".")[1], "base64url").toString("utf8"));
    return payload.role || "desconhecido";
  } catch (e) { return "desconhecido"; }
}

async function listarTudo(supabase) {
  const todos = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase.storage.from(ORIGEM_BUCKET).list(ORIGEM_PASTA, { limit: 1000, offset });
    if (error) throw new Error("Erro ao listar: " + error.message);
    const arquivos = (data || []).filter(a => a.id);
    todos.push(...arquivos);
    if ((data || []).length < 1000) break;
  }
  return todos;
}

(async () => {
  const { SUPABASE_URL, SUPABASE_KEY } = process.env;
  const papel = papelDaChave(SUPABASE_KEY);
  console.log(`Chave do Supabase: ${papel}`);
  if (papel !== "service_role") {
    console.error("❌ A pasta privada só funciona com a chave de serviço (service_role). Pare aqui e confira a SUPABASE_KEY do servidor.");
    process.exit(1);
  }
  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
  const arquivos = await listarTudo(supabase);
  console.log(`Encontradas ${arquivos.length} fotos em ${ORIGEM_BUCKET}/${ORIGEM_PASTA}/`);

  let copiadas = 0; const falhas = [];
  for (const arq of arquivos) {
    const origem = `${ORIGEM_PASTA}/${arq.name}`;
    try {
      const { data: blob, error: erroDown } = await supabase.storage.from(ORIGEM_BUCKET).download(origem);
      if (erroDown) throw erroDown;
      const buffer = Buffer.from(await blob.arrayBuffer());
      const { error: erroUp } = await supabase.storage.from(DESTINO_BUCKET).upload(arq.name, buffer, {
        contentType: arq.metadata?.mimetype || "image/jpeg", upsert: true
      });
      if (erroUp) throw erroUp;
      const { data: conf, error: erroConf } = await supabase.storage.from(DESTINO_BUCKET).createSignedUrl(arq.name, 60);
      if (erroConf || !conf?.signedUrl) throw erroConf || new Error("sem link assinado");
      copiadas++;
    } catch (e) {
      falhas.push(`${arq.name}: ${e.message}`);
    }
  }
  console.log(`✅ Copiadas e conferidas: ${copiadas}/${arquivos.length}`);
  if (falhas.length) {
    console.log(`⚠️ ${falhas.length} falharam:\n` + falhas.join("\n"));
  }

  if (!apagarOriginais) {
    console.log("Nada foi apagado. Para apagar as originais da pasta pública, rode de novo com --apagar-originais.");
    return;
  }
  if (falhas.length) {
    console.log("❌ Não apaguei nada porque houve falhas. Resolva e rode de novo.");
    process.exit(1);
  }
  const caminhos = arquivos.map(a => `${ORIGEM_PASTA}/${a.name}`);
  for (let i = 0; i < caminhos.length; i += 100) {
    const { error } = await supabase.storage.from(ORIGEM_BUCKET).remove(caminhos.slice(i, i + 100));
    if (error) { console.error("Erro ao apagar:", error.message); process.exit(1); }
  }
  console.log(`🗑️ Apagadas ${caminhos.length} originais de ${ORIGEM_BUCKET}/${ORIGEM_PASTA}/`);
})().catch(e => { console.error(e.message); process.exit(1); });
