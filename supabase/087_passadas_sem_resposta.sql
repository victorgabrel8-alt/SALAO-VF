-- 087: clientes que a IA passou para a dona (transferir_para_humano) e ninguém respondeu.
-- 29/11/2026 (Patricia, Caroline): a cliente reclamou com fotos, a IA passou para a dona na hora e a cliente ficou três
-- dias sem resposta. O resumo da noite da assistente passa a lembrar (n8n/demo-agente/assistente-02-12.js).
-- Só soma: função nova de leitura.

create or replace function public.n8n_passadas_sem_resposta(p_empresa_id uuid)
returns table (nome text, tel_final text, quando timestamptz, motivo text)
language sql stable
set search_path to 'public'
as $$
  select c.nome, right(c.telefone, 4), c.resumo_ia_em,
         nullif(btrim(regexp_replace(split_part(c.resumo_ia, E'\n', 1), '^Motivo:\s*', '')), '')
    from clientes c
   where c.empresa_id = p_empresa_id
     -- o resumo da transferência começa por "Motivo:" (workflow Pausar IA)
     and c.resumo_ia like 'Motivo:%'
     and c.resumo_ia_em > now() - interval '72 hours'
     and c.resumo_ia_em < now() - interval '1 hour'
     -- a dona assumiu a conversa (pausa manual) ou alguém do salão já escreveu para ela depois
     and coalesce(c.motivo_pausa, '') <> 'manual'
     and not ('sistema:excluida' = any (coalesce(c.etiquetas, '{}')))
     and not exists (select 1 from mensagens m
                      where m.cliente_id = c.id and m.autor in ('humano', 'ia')
                        and m.criado_em > c.resumo_ia_em + interval '3 minutes')
   order by c.resumo_ia_em
$$;

revoke all on function public.n8n_passadas_sem_resposta(uuid) from public, anon, authenticated;
grant execute on function public.n8n_passadas_sem_resposta(uuid) to service_role;
