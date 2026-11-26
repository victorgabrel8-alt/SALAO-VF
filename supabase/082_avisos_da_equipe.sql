-- =====================================================================
-- 082 - Avisos da equipe: a Duda fica sabendo dos horários dela (pedido da Caroline, 26/11/2026)
--
-- "A IA não está passando pra Eduarda os agendamentos que ela tem feito... eu tenho que olhar conversa por conversa
-- pra estar comunicando ela." Quem marca é quase sempre a IA de atendimento (26/11: remarcou a Rebeca para segunda 30/11
-- às 13h com a Duda e ninguém contou a ela). A regra guardada "avisar a Eduarda" era só texto da assistente.
--
-- empresas.config.avisos_equipe = {"<profissional_id>": "<WhatsApp>"}: quem recebe aviso dos próprios horários.
-- Sem a chave (a Gleide), nada muda.
-- avisos_equipe: o que falta avisar. Um gatilho em agendamentos anota horário dela criado, mudado ou cancelado, por quem
--   for (IA, assistente, app). Várias mudanças seguidas no mesmo horário viram um aviso só; o texto é montado na hora de
--   mandar, com o horário como estiver (n8n_avisos_equipe_para_mandar). O gatilho nunca impede a gravação do horário.
-- n8n_agenda_amanha_profissional: a agenda de amanhã só dela, para mandar junto do resumo da noite.
-- Só soma: tabela nova, funções novas, gatilho novo e uma chave nova no config da Caroline e da Loja Teste.
-- =====================================================================

create table if not exists avisos_equipe (
  id              uuid primary key default gen_random_uuid(),
  empresa_id      uuid not null references empresas(id) on delete cascade,
  agendamento_id  uuid not null references agendamentos(id) on delete cascade,
  profissional_id uuid not null references profissionais(id) on delete cascade,
  telefone        text not null,
  tipo            text not null check (tipo in ('novo', 'mudou', 'saiu', 'cancelado')),
  de_inicio       timestamptz,
  criado_em       timestamptz not null default now(),
  atualizado_em   timestamptz not null default now(),
  tentativas      int not null default 0,
  enviado_em      timestamptz,
  resultado       text
);
create unique index if not exists avisos_equipe_pendente on avisos_equipe (agendamento_id, profissional_id) where enviado_em is null;
create index if not exists avisos_equipe_empresa on avisos_equipe (empresa_id, enviado_em);
alter table avisos_equipe enable row level security;
revoke all on avisos_equipe from anon, authenticated;
comment on table avisos_equipe is 'Horários da profissional criados, mudados ou cancelados que ela ainda não soube (082)';

-- "13h", "8h30"
create or replace function assistente_hora_curta(p timestamptz)
returns text language sql stable set search_path to 'public' as $$
  select to_char(p at time zone 'America/Cuiaba', 'FMHH24') || 'h' ||
    case when extract(minute from p at time zone 'America/Cuiaba') > 0 then to_char(p at time zone 'America/Cuiaba', 'MI') else '' end
$$;
-- "segunda 30/11 às 13h", "quarta 02/12 às 8h30"
create or replace function assistente_dia_hora(p timestamptz)
returns text language sql stable set search_path to 'public' as $$
  select (array['domingo','segunda','terça','quarta','quinta','sexta','sábado'])[extract(dow from p at time zone 'America/Cuiaba')::int + 1]
    || ' ' || to_char(p at time zone 'America/Cuiaba', 'DD/MM') || ' às ' || assistente_hora_curta(p)
$$;

-- junta com o aviso que ainda não saiu do mesmo horário (para a mesma profissional)
create or replace function avisos_equipe_guardar(p_empresa uuid, p_ag uuid, p_prof uuid, p_tel text, p_tipo text, p_de timestamptz)
returns void language plpgsql security definer set search_path to 'public' as $$
declare v avisos_equipe%rowtype; v_tipo text;
begin
  select * into v from avisos_equipe where agendamento_id = p_ag and profissional_id = p_prof and enviado_em is null for update;
  if not found then
    insert into avisos_equipe (empresa_id, agendamento_id, profissional_id, telefone, tipo, de_inicio) values (p_empresa, p_ag, p_prof, p_tel, p_tipo, p_de);
    return;
  end if;
  -- "novo" que ela nem soube e já saiu ou foi cancelado: não há nada a contar
  if v.tipo = 'novo' and p_tipo in ('saiu', 'cancelado') then delete from avisos_equipe where id = v.id; return; end if;
  v_tipo := case
    when v.tipo = 'novo' then 'novo'
    when v.tipo in ('saiu', 'cancelado') and p_tipo in ('novo', 'mudou') then 'mudou'
    when p_tipo in ('saiu', 'cancelado') then p_tipo
    else v.tipo end;
  update avisos_equipe set tipo = v_tipo, de_inicio = coalesce(v.de_inicio, p_de), telefone = p_tel, atualizado_em = now() where id = v.id;
end $$;

create or replace function avisos_equipe_anotar()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare v_mapa jsonb; v_novo text; v_velho text;
begin
  begin
    -- mudança que não interessa a ninguém (chegou, sinal, confirmação): sai antes de ler o config
    if tg_op = 'UPDATE' and new.profissional_id is not distinct from old.profissional_id and new.inicio = old.inicio
       and new.fim is not distinct from old.fim and new.status = old.status and new.servico_id is not distinct from old.servico_id then
      return new;
    end if;
    select config->'avisos_equipe' into v_mapa from empresas where id = new.empresa_id;
    if v_mapa is null or jsonb_typeof(v_mapa) <> 'object' then return new; end if;
    v_novo := case when new.profissional_id is not null then nullif(v_mapa->>new.profissional_id::text, '') end;
    if tg_op = 'INSERT' then
      if v_novo is not null and new.status = 'agendado' and new.inicio > now() then
        perform avisos_equipe_guardar(new.empresa_id, new.id, new.profissional_id, v_novo, 'novo', null);
      end if;
      return new;
    end if;
    v_velho := case when old.profissional_id is not null then nullif(v_mapa->>old.profissional_id::text, '') end;
    if new.profissional_id is distinct from old.profissional_id then
      -- passou para ela
      if v_novo is not null and new.status = 'agendado' and new.inicio > now() then
        perform avisos_equipe_guardar(new.empresa_id, new.id, new.profissional_id, v_novo, 'novo', null);
      end if;
      -- saiu dela
      if v_velho is not null and old.status = 'agendado' and old.inicio > now() then
        perform avisos_equipe_guardar(new.empresa_id, new.id, old.profissional_id, v_velho, 'saiu', old.inicio);
      end if;
    elsif v_novo is not null and old.status = 'agendado' and greatest(old.inicio, new.inicio) > now() then
      if new.status = 'cancelado' then
        perform avisos_equipe_guardar(new.empresa_id, new.id, new.profissional_id, v_novo, 'cancelado', old.inicio);
      elsif new.status = 'agendado' and (new.inicio <> old.inicio or new.fim is distinct from old.fim or new.servico_id is distinct from old.servico_id) then
        perform avisos_equipe_guardar(new.empresa_id, new.id, new.profissional_id, v_novo, 'mudou', old.inicio);
      end if;
    end if;
  exception when others then
    raise warning 'avisos_equipe_anotar: %', sqlerrm;  -- o horário grava mesmo assim
  end;
  return new;
end $$;

drop trigger if exists avisos_equipe_anotar on agendamentos;
create trigger avisos_equipe_anotar after insert or update on agendamentos for each row execute function avisos_equipe_anotar();

-- os avisos prontos para mandar (o último toque foi há mais de 1 min, para juntar as mudanças seguidas), com o texto
-- do horário como está agora; o que não tem mais nada a dizer sai da fila aqui
create or replace function n8n_avisos_equipe_para_mandar(p_empresa_id uuid)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare r record; v_txt text; v_lista jsonb := '[]'::jsonb; v_quem text; v_ate text;
begin
  for r in
    select v.*, a.inicio, a.fim, a.status, a.profissional_id as prof_agora, split_part(trim(coalesce(c.nome, 'cliente')), ' ', 1) as cliente,
           s.nome as servico, p.nome as dela, pa.nome as com_quem
      from avisos_equipe v
      join agendamentos a on a.id = v.agendamento_id
      left join clientes c on c.id = a.cliente_id
      left join servicos s on s.id = a.servico_id
      left join profissionais p on p.id = v.profissional_id
      left join profissionais pa on pa.id = a.profissional_id
     where v.empresa_id = p_empresa_id and v.enviado_em is null and v.atualizado_em < now() - interval '1 minute'
     order by v.criado_em
  loop
    v_ate := case when r.fim is not null then ' (até ' || assistente_hora_curta(r.fim) || ')' else '' end;
    v_quem := split_part(trim(coalesce(r.dela, '')), ' ', 1);
    v_txt := null;
    if r.tipo in ('novo', 'mudou') and r.prof_agora = r.profissional_id and r.status = 'agendado' and r.inicio > now() then
      if r.tipo = 'novo' then
        v_txt := v_quem || ', cliente nova pra você: *' || r.cliente || '*, ' || assistente_dia_hora(r.inicio) || coalesce(', ' || r.servico, '') || v_ate || '.';
      elsif r.de_inicio is not null and r.de_inicio <> r.inicio then
        v_txt := '*' || r.cliente || '* mudou de horário: era ' || assistente_dia_hora(r.de_inicio) || ', agora é ' || assistente_dia_hora(r.inicio) || v_ate || '.';
      else
        v_txt := '*' || r.cliente || '*, ' || assistente_dia_hora(r.inicio) || ': agora é ' || coalesce(r.servico, 'outro serviço') || v_ate || '.';
      end if;
    elsif r.tipo = 'saiu' and r.prof_agora is distinct from r.profissional_id then
      v_txt := '*' || r.cliente || '* não é mais com você: o horário de ' || assistente_dia_hora(coalesce(r.de_inicio, r.inicio)) ||
        case when r.status = 'cancelado' then ' foi cancelado.' else ' passou para ' || coalesce('a ' || split_part(trim(r.com_quem), ' ', 1), 'outra pessoa') || '.' end;
    elsif r.tipo = 'cancelado' and r.status = 'cancelado' then
      v_txt := 'O horário da *' || r.cliente || '* de ' || assistente_dia_hora(coalesce(r.de_inicio, r.inicio)) || ' foi cancelado.';
    end if;
    if v_txt is null then
      update avisos_equipe set enviado_em = now(), resultado = 'nada a dizer' where id = r.id;
    else
      v_lista := v_lista || jsonb_build_array(jsonb_build_object('id', r.id, 'tel', r.telefone, 'texto', v_txt));
    end if;
  end loop;
  return v_lista;
end $$;

create or replace function n8n_avisos_equipe_enviado(p_id uuid, p_ok boolean, p_resultado text default null)
returns void language sql security definer set search_path to 'public' as $$
  update avisos_equipe set
    tentativas = tentativas + case when p_ok then 0 else 1 end,
    enviado_em = case when p_ok or tentativas >= 2 then now() else null end,
    resultado = case when p_ok then 'enviado' else left(coalesce(p_resultado, 'falhou'), 300) end
   where id = p_id and enviado_em is null
$$;

-- agenda de amanhã só de uma profissional; null se ela não tem ninguém
create or replace function n8n_agenda_amanha_profissional(p_empresa_id uuid, p_profissional_id uuid)
returns text language sql stable security definer set search_path to 'public' as $$
  with dia as (select ((now() at time zone 'America/Cuiaba')::date + 1) as d)
  select case when count(*) = 0 then null else
    '📋 *Sua agenda de amanhã, ' || (select (array['domingo','segunda','terça','quarta','quinta','sexta','sábado'])[extract(dow from d)::int + 1] || ' ' || to_char(d, 'DD/MM') from dia) || '*' ||
    E'\n' || string_agg(x.linha, E'\n' order by x.inicio) end
    from (
      select a.inicio, '• ' || assistente_hora_curta(a.inicio) || ' *' || split_part(trim(coalesce(c.nome, 'cliente')), ' ', 1) || '*' ||
             coalesce(' — ' || s.nome, '') || case when a.fim is not null then ' (até ' || assistente_hora_curta(a.fim) || ')' else '' end as linha
        from agendamentos a
        left join clientes c on c.id = a.cliente_id
        left join servicos s on s.id = a.servico_id
       where a.empresa_id = p_empresa_id and a.profissional_id = p_profissional_id and a.status = 'agendado'
         and (a.inicio at time zone 'America/Cuiaba')::date = (select d from dia)
    ) x
$$;

-- a agenda de amanhã de cada pessoa da equipe que recebe aviso (config.avisos_equipe); quem não tem ninguém fica de fora
create or replace function n8n_agenda_amanha_equipe(p_empresa_id uuid)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(jsonb_build_object('tel', x.tel, 'texto', x.texto)), '[]'::jsonb)
    from (select e.value as tel, n8n_agenda_amanha_profissional(p_empresa_id, e.key::uuid) as texto
            from empresas, jsonb_each_text(case when jsonb_typeof(config->'avisos_equipe') = 'object' then config->'avisos_equipe' else '{}'::jsonb end) e
           where empresas.id = p_empresa_id) x
   where x.texto is not null
$$;

revoke all on function n8n_agenda_amanha_equipe(uuid) from public, anon, authenticated;
grant execute on function n8n_agenda_amanha_equipe(uuid) to service_role;
revoke all on function avisos_equipe_guardar(uuid, uuid, uuid, text, text, timestamptz) from public, anon, authenticated;
revoke all on function n8n_avisos_equipe_para_mandar(uuid) from public, anon, authenticated;
revoke all on function n8n_avisos_equipe_enviado(uuid, boolean, text) from public, anon, authenticated;
revoke all on function n8n_agenda_amanha_profissional(uuid, uuid) from public, anon, authenticated;
grant execute on function n8n_avisos_equipe_para_mandar(uuid) to service_role;
grant execute on function n8n_avisos_equipe_enviado(uuid, boolean, text) to service_role;
grant execute on function n8n_agenda_amanha_profissional(uuid, uuid) to service_role;

-- quem recebe: a Duda na Caroline; na Loja Teste, a Duda de teste no número do Victor (para testar)
update empresas set config = jsonb_set(coalesce(config, '{}'::jsonb), '{avisos_equipe}', '{"195862b8-efdc-4087-a653-083fdf7e0c35": "5566992617636"}'::jsonb)
 where id = '26a5d3eb-e8e4-4ed8-b206-095095292fdd' and not coalesce(config, '{}'::jsonb) ? 'avisos_equipe';
update empresas set config = jsonb_set(coalesce(config, '{}'::jsonb), '{avisos_equipe}', '{"7583f2c4-1977-427e-b383-4bc36cef8973": "5566999270860"}'::jsonb)
 where id = 'ff4b7937-1abb-4803-83c8-e0896d94fc9f' and not coalesce(config, '{}'::jsonb) ? 'avisos_equipe';

-- uma vez: os horários futuros que a Duda já tem entram como "novo" (ela não sabia da Rebeca 30/11 nem da Isa 12/12)
insert into avisos_equipe (empresa_id, agendamento_id, profissional_id, telefone, tipo, atualizado_em)
select a.empresa_id, a.id, a.profissional_id, '5566992617636', 'novo', now() - interval '2 minutes'
  from agendamentos a
 where a.empresa_id = '26a5d3eb-e8e4-4ed8-b206-095095292fdd' and a.profissional_id = '195862b8-efdc-4087-a653-083fdf7e0c35'
   and a.status = 'agendado' and a.inicio > now()
on conflict do nothing;
