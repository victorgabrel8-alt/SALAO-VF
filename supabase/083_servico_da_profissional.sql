-- =====================================================================
-- 083 - Serviço da profissional e nome só com emoji (pedidos da Caroline, 26/11/2026)
--
-- 1. "Tenha preferência em agendar os alongamentos para mim, a Eduarda tem pouca experiência ainda em alongamentos então
--    passo mais esmaltas em gel e banho de gel pra ela." Virou só uma regra de texto da assistente, que a IA de
--    atendimento e a agenda não leem: a Duda (preferencia 1) continuava sendo oferecida primeiro para toda cliente nova,
--    alongamento também (Rebeca, 26/11).
--    profissionais.servicos_primeiro: palavras (sem acento, minúsculas) dos serviços em que ela é oferecida primeiro,
--    na frente da preferência geral e da profissional de antes da cliente. Vazio (o padrão) não muda nada.
--    n8n_equipe_da_agenda_v2: a mesma da 069, devolvendo também servicos_primeiro (equipe-agenda.js lê esta).
-- 2. n8n_assistente_conferir_nome_v2: a mesma da 044, e o nome igual ao da ficha passa (26/11: a cliente "🙌🏻" não
--    passava na conferência, porque emoji não tem letra para comparar, e a assistente acabou renomeando a cliente).
-- 3. Regras de texto da Caroline que agora o sistema faz: alongamento com a Caroline (item 1) e avisar a Duda dos horários
--    dela (082). Saem da lista para não ficarem duas fontes.
-- Só soma: coluna nova com valor padrão, funções novas e dados da Caroline.
-- =====================================================================

alter table profissionais add column if not exists servicos_primeiro text[] not null default '{}';
comment on column profissionais.servicos_primeiro is 'Palavras dos serviços (sem acento, minúsculas) em que a IA oferece esta profissional primeiro';

create or replace function n8n_equipe_da_agenda_v2(p_empresa_id uuid, p_telefone text)
returns jsonb language plpgsql stable set search_path = public as $$
declare
  v_tel       text := telefone_com9(regexp_replace(coalesce(p_telefone, ''), '\D', '', 'g'));
  v_principal uuid;
  v_dela      uuid;
  v_tem       boolean := false;
begin
  select p.id into v_principal from profissionais p
   where p.empresa_id = p_empresa_id and p.ativo order by p.criado_em, p.id limit 1;

  -- o último horário dela que valeu (marcado ou feito); sem profissional gravado = com a dona
  if v_tel <> '' then
    select true, coalesce(a.profissional_id, v_principal) into v_tem, v_dela
      from agendamentos a join clientes c on c.id = a.cliente_id
     where a.empresa_id = p_empresa_id and a.status in ('agendado', 'realizado')
       and c.empresa_id = p_empresa_id
       and c.telefone in (v_tel, regexp_replace(v_tel, '^(55[0-9]{2})9([0-9]{8})$', '\1\2'))
     order by a.inicio desc limit 1;
  end if;
  -- profissional que saiu da equipe não segura a cliente
  if v_dela is not null and not exists (
    select 1 from profissionais p where p.id = v_dela and p.empresa_id = p_empresa_id and p.ativo) then
    v_dela := null;
  end if;

  return jsonb_build_object(
    'profissionais', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'preferencia', p.preferencia, 'apelidos', to_jsonb(p.apelidos),
                                          'servicos_primeiro', to_jsonb(p.servicos_primeiro))
                       order by p.criado_em, p.id)
        from profissionais p where p.empresa_id = p_empresa_id and p.ativo), '[]'::jsonb),
    'da_cliente', case when coalesce(v_tem, false) then v_dela end);
end $$;

revoke all on function n8n_equipe_da_agenda_v2(uuid, text) from public, anon, authenticated;
grant execute on function n8n_equipe_da_agenda_v2(uuid, text) to service_role;

create or replace function n8n_assistente_conferir_nome_v2(p_empresa_id uuid, p_cliente_id uuid, p_agendamento_id uuid, p_nome text)
returns text language plpgsql stable set search_path = public as $$
declare v_nome text; v_id uuid := p_cliente_id;
begin
  if coalesce(trim(p_nome), '') = '' then return 'ok'; end if;
  if v_id is null and p_agendamento_id is not null then
    select cliente_id into v_id from agendamentos where id = p_agendamento_id and empresa_id = p_empresa_id;
  end if;
  if v_id is null then return 'ok'; end if;
  select nome into v_nome from clientes where id = v_id and empresa_id = p_empresa_id;
  if coalesce(trim(v_nome), '') = '' then return 'ok'; end if;
  -- o nome como está na ficha (também o que não tem letra: emoji, símbolo)
  if lower(trim(p_nome)) = lower(trim(v_nome)) then return 'ok'; end if;
  -- um dos dois sem nenhuma palavra para comparar (só emoji): vale ele ser uma palavra inteira do outro ("🙌🏻" e
  -- "Motorista 🙌🏻"); ponto, número ou traço sozinho não conta
  if assistente_normalizar(v_nome) !~ '[a-z0-9]{2}' and trim(v_nome) !~ '^[[:punct:][:digit:][:space:]]*$'
     and lower(trim(v_nome)) = any(regexp_split_to_array(lower(trim(p_nome)), '\s+')) then return 'ok'; end if;
  if assistente_normalizar(p_nome) !~ '[a-z0-9]{2}' and trim(p_nome) !~ '^[[:punct:][:digit:][:space:]]*$'
     and lower(trim(p_nome)) = any(regexp_split_to_array(lower(trim(v_nome)), '\s+')) then return 'ok'; end if;
  if exists (
    select 1
      from unnest(regexp_split_to_array(assistente_normalizar(p_nome), '[^a-z0-9]+')) t,
           unnest(regexp_split_to_array(assistente_normalizar(v_nome), '[^a-z0-9]+')) w
     where length(t) >= 2 and length(w) >= 2
       and t not in ('de', 'da', 'do', 'das', 'dos', 'dona', 'cliente')
       and (assistente_som(w) like assistente_som(t) || '%'
            or assistente_som(t) like assistente_som(w) || '%'
            or (length(assistente_som(t)) >= 5 and extensions.levenshtein(assistente_som(w), assistente_som(t)) <= 1))
  ) then return 'ok'; end if;
  return format('esse id é da cliente "%s", não de "%s". Nada foi feito. Use buscar_cliente com o nome certo e chame de novo com o id dela.', v_nome, p_nome);
end $$;

revoke all on function n8n_assistente_conferir_nome_v2(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function n8n_assistente_conferir_nome_v2(uuid, uuid, uuid, text) to service_role;

-- Studio Caroline Ferreira: alongamento (aplicação, manutenção e remoção) é oferecido primeiro com a Caroline
update profissionais set servicos_primeiro = '{alongamento}'
 where id = 'bcc300c7-a83f-4c8c-81a7-0f50c65bf5dc' and empresa_id = '26a5d3eb-e8e4-4ed8-b206-095095292fdd';

-- as duas regras de texto que agora o sistema faz saem da lista da assistente
update empresas e set config = jsonb_set(e.config, '{assistente_regras}', coalesce((
    select jsonb_agg(r.x order by r.ord)
      from jsonb_array_elements(e.config->'assistente_regras') with ordinality as r(x, ord)
     where r.x->>'texto' not like 'Sempre preferir agendar alongamentos para a Caroline%'
       and r.x->>'texto' not like 'Sempre avisar a Duda sobre qualquer novo agendamento%'), '[]'::jsonb))
 where e.id = '26a5d3eb-e8e4-4ed8-b206-095095292fdd' and jsonb_typeof(e.config->'assistente_regras') = 'array';
