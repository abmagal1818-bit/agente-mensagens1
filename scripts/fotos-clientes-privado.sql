-- Correção 23/12/2026 — pasta PRIVADA para as fotos que os clientes mandam (RG, CNH, carro de troca).
-- Rodar UMA vez no SQL Editor do Supabase da Premium ANTES de publicar o index.js novo.
-- Sem políticas de acesso: só a chave de serviço (service_role) do servidor lê e grava.
-- O painel mostra cada foto por um link assinado que vale 1 hora.
insert into storage.buckets (id, name, public, file_size_limit)
values ('fotos-clientes', 'fotos-clientes', false, 16777216)
on conflict (id) do update set public = false;

-- Conferência: deve mostrar public = false
select id, public from storage.buckets where id = 'fotos-clientes';
