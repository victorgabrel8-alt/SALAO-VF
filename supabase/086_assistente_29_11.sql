-- 086: consertos da assistente da Caroline, 29/11/2026 (análise de 27 a 29/11). Só soma: funções e tabela novas.
-- Usado por n8n/demo-agente/assistente-29-11.js (loja.json "assistente_29_11"). A Gleide não chama nada daqui.

-- 1. Cancelar o horário certo. Em 28/11 a Caroline escreveu "tira a poly da agenda" (falava do dia 05/12) e a
--    assistente cancelou os dois horários certos da cliente (04/12 e 23/12). Cliente com mais de um horário marcado
--    e fala sem o dia: não cancela, volta para a assistente perguntar qual. p_visto = a dona já viu essa pergunta.
create or replace function n8n_assistente_status_agendamento_v2(
  p_empresa_id uuid, p_pedido_por text, p_agendamento_id uuid, p_status text,
  p_valor numeric default null, p_fala text default null, p_visto boolean default false)
returns jsonb language plpgsql set search_path to 'public' as $$
declare ag agendamentos%rowtype; v_n int; v_lista text; v_dia date; v_hoje date; v_fala text; v_nome text; v_tem_data boolean;
  v_semana text[] := array['domingo', 'segunda', 'ter[cç]a', 'quarta', 'quinta', 'sexta', 's[aá]bado'];
begin
  if not assistente_autorizado(p_empresa_id, p_pedido_por) then raise exception 'número % não autorizado', p_pedido_por; end if;
  if p_status = 'cancelado' and not coalesce(p_visto, false) then
    select * into ag from agendamentos where id = p_agendamento_id and empresa_id = p_empresa_id;
    if found and ag.status = 'agendado' and ag.inicio > now() then
      select count(*), string_agg(to_char(a.inicio at time zone 'America/Cuiaba', 'DD/MM HH24:MI'), ', ' order by a.inicio)
        into v_n, v_lista
        from agendamentos a
       where a.empresa_id = p_empresa_id and a.cliente_id = ag.cliente_id and a.status = 'agendado' and a.inicio > now();
      if v_n > 1 then
        v_dia := (ag.inicio at time zone 'America/Cuiaba')::date;
        v_hoje := (now() at time zone 'America/Cuiaba')::date;
        -- "meio dia 4" não é o dia 4
        v_fala := regexp_replace(lower(coalesce(p_fala, '')), 'meio[ -]dia', 'meiodia', 'g');
        -- a fala traz uma data ("dia 11", "11/12")? Então só vale essa data: "sexta que vem dia 11" não cancela a sexta dia 4
        v_tem_data := v_fala ~ '(^|[^0-9])[0-9]{1,2}/[0-9]{1,2}([^0-9]|$)' or v_fala ~ '(^|[^a-zà-ú])dia [0-9]{1,2}([^0-9]|$)';
        if not (
             v_fala ~ ('(^|[^0-9])0?' || extract(day from v_dia)::int || '/0?' || extract(month from v_dia)::int || '([^0-9]|$)')
          or v_fala ~ ('(^|[^a-zà-ú])dia 0?' || extract(day from v_dia)::int || '([^0-9/]|$)')
          or v_fala ~ '(^|[^a-zà-ú])(todos os|todas as|os dois|as duas|ambos|ambas)([^a-zà-ú]|$)'
          or (not v_tem_data and v_dia = v_hoje and v_fala ~ '(^|[^a-zà-ú])hoje([^a-zà-ú]|$)')
          or (not v_tem_data and v_dia = v_hoje + 1 and v_fala ~ '(^|[^a-zà-ú])amanh[aã]([^a-zà-ú]|$)')
          or (not v_tem_data and v_dia < v_hoje + 7 and v_fala ~ ('(^|[^a-zà-ú])' || v_semana[extract(dow from v_dia)::int + 1] || '([^a-zà-ú]|$)'))
        ) then
          select nome into v_nome from clientes where id = ag.cliente_id;
          raise exception 'NÃO CANCELEI: % tem % horários marcados (%) e ela não disse o dia. Nada foi cancelado e nada foi avisado à cliente. Pergunte em uma linha qual deles é (ou se são todos) e só cancele o que ela responder.',
            coalesce(nullif(v_nome, ''), 'a cliente'), v_n, v_lista;
        end if;
      end if;
    end if;
  end if;
  return n8n_assistente_status_agendamento(p_empresa_id, p_pedido_por, p_agendamento_id, p_status, p_valor);
end $$;

-- 2. Confirmação da véspera que não saiu. Em 25/11 a Edinanda recebeu "seu horário mudou das 8h pra 7h, fica bom?" e não
--    respondeu; o aviso sem resposta segurou a confirmação do dia 28/11 (a regra segurava por 14 dias). Aviso sem resposta
--    há mais de 24 h não segura mais: a confirmação sai com o horário novo. Aviso respondido continua segurando.
create or replace function n8n_lembretes_para_mandar_c2(p_empresa_id uuid, p_agora timestamptz default now())
returns table(agendamento_id uuid, cliente_id uuid, nome text, telefone text, inicio timestamptz, servico text, online boolean, endereco text, momento text)
language sql stable set search_path to 'public' as $$
  with base as (
    select a.id, c.id as cli, c.nome, c.telefone, a.inicio, s.nome as servico,
           coalesce(s.nome ilike '%online%', false) as online, e.config->>'endereco' as endereco,
           coalesce(nullif(e.config->'lembretes'->>'horas_antes', '')::numeric, 2) as horas,
           coalesce(e.config->'lembretes'->>'vespera', '18:00')::time as hora_vespera
      from agendamentos a
      join clientes c on c.id = a.cliente_id
      join empresas e on e.id = a.empresa_id
      left join servicos s on s.id = a.servico_id
     where a.empresa_id = p_empresa_id
       and a.status = 'agendado'
       and coalesce((e.config->'lembretes'->>'ligado')::boolean, false)
       and (jsonb_array_length(coalesce(e.config->'lembretes'->'so_para', '[]'::jsonb)) = 0
            or (e.config->'lembretes'->'so_para') ? c.telefone)
       and a.inicio > p_agora + interval '45 minutes'
       and a.inicio >= coalesce(nullif(e.config->'lembretes'->>'desde', '')::timestamptz, '-infinity'::timestamptz)
       and not exists (select 1 from contatos ct where ct.cliente_id = c.id and ct.tipo in ('remarcacao', 'aviso')
                        and ct.agendamento_id is not null
                        and ((ct.resultado = 'respondeu' and ct.criado_em > p_agora - interval '14 days')
                          or (ct.resultado = 'pendente' and ct.criado_em > p_agora - interval '24 hours')))
       and not exists (select 1 from mensagens m where m.cliente_id = c.id and m.autor in ('cliente', 'humano')
                        and m.criado_em > p_agora - interval '1 hour')
       and not ('sistema:excluida' = any (c.etiquetas))
       and (c.ia_pausada_ate is null or c.ia_pausada_ate < p_agora)
  )
  select b.id, b.cli, b.nome, b.telefone, b.inicio, b.servico, b.online, b.endereco,
         case when b.inicio <= p_agora + make_interval(mins => (b.horas * 60)::int) then 'horas_antes' else 'vespera' end
    from base b
   where (
           (b.inicio <= p_agora + make_interval(mins => (b.horas * 60)::int)
            and not exists (select 1 from contatos ct where ct.agendamento_id = b.id and ct.tipo = 'lembrete'
                             and ct.horario_original = b.inicio and ct.criado_em > b.inicio - make_interval(mins => (b.horas * 60)::int + 60)))
        or ((b.inicio at time zone 'America/Cuiaba')::date = (p_agora at time zone 'America/Cuiaba')::date + 1
            and (p_agora at time zone 'America/Cuiaba')::time >= b.hora_vespera
            and exists (select 1 from agendamentos a2 where a2.id = b.id and a2.criado_em < p_agora - interval '2 hours')
            and not exists (select 1 from contatos ct where ct.agendamento_id = b.id and ct.tipo = 'lembrete'
                             and ct.horario_original = b.inicio))
         )
   order by b.inicio
$$;

-- 3. A conversa da assistente fica guardada (o n8n só guarda 24 h e o texto dos áudios da dona se perdia): o que ela
--    mandou, já com o áudio escrito, o que a assistente respondeu e as ferramentas que rodaram. Só para conferir depois.
create table if not exists assistente_conversas (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references empresas(id) on delete cascade,
  numero text not null,
  ela text,
  resposta text,
  ferramentas jsonb,
  criado_em timestamptz not null default now()
);
create index if not exists assistente_conversas_empresa_em on assistente_conversas (empresa_id, criado_em desc);
alter table assistente_conversas enable row level security;
revoke all on assistente_conversas from anon, authenticated;

create or replace function n8n_assistente_guardar_conversa(p_empresa_id uuid, p_numero text, p_ela text, p_resposta text, p_ferramentas jsonb default null)
returns jsonb language plpgsql set search_path to 'public' as $$
declare v_id uuid;
begin
  if coalesce(trim(p_ela), '') = '' and coalesce(trim(p_resposta), '') = '' then return jsonb_build_object('guardou', false); end if;
  insert into assistente_conversas (empresa_id, numero, ela, resposta, ferramentas)
  values (p_empresa_id, regexp_replace(coalesce(p_numero, ''), '\D', '', 'g'), left(p_ela, 6000), left(p_resposta, 6000), p_ferramentas)
  returning id into v_id;
  return jsonb_build_object('guardou', true, 'id', v_id);
end $$;

revoke all on function n8n_assistente_status_agendamento_v2(uuid, text, uuid, text, numeric, text, boolean) from public, anon, authenticated;
revoke all on function n8n_lembretes_para_mandar_c2(uuid, timestamptz) from public, anon, authenticated;
revoke all on function n8n_assistente_guardar_conversa(uuid, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function n8n_assistente_status_agendamento_v2(uuid, text, uuid, text, numeric, text, boolean) to service_role;
grant execute on function n8n_lembretes_para_mandar_c2(uuid, timestamptz) to service_role;
grant execute on function n8n_assistente_guardar_conversa(uuid, text, text, text, jsonb) to service_role;
