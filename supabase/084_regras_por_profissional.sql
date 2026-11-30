-- =====================================================================
-- 084 - A Duda manda na agenda dela como a Caroline manda na dela (pedido do Victor, 27/11/2026)
--
-- "A Duda precisa ter o mesmo nível de controle que a Caroline sobre a agenda dela e sobre a configuração da IA. Se ela
-- falar 'pode agendar às 8:00', a IA começa a agendar às 8:00."
-- As regras de quando a IA marca (config.ia_horas / ia_periodo, 071) valiam para o studio todo, e todas eram da Caroline
-- (segunda nada antes das 11h, dezembro nada às 9h, sábado nada depois das 16h, tarde primeiro): a IA oferecia a tarde
-- da Duda primeiro e nunca a segunda cedo, mesmo ela livre às 8h. Agora:
--   - regra de horário com dona: config.ia_horas[i].profissional_id (vazio = studio todo) e tipo:
--       "nao_comeca" (o de antes): a IA não começa horário na faixa;
--       "evita": a IA não OFERECE início na faixa, mas aceita se a cliente pedir exatamente esse horário (27/11, Duda:
--                "de manhã cedo marca às 8h, não 8h30, só se a pessoa só conseguir 8h30");
--       "abre": só de uma profissional; a faixa fica aberta para ela mesmo com regra do studio;
--   - período por profissional: config.ia_periodo_prof = { "<profissional_id>": { "seg": {primeiro, estrito} } }; o da
--     profissional ganha do studio (config.ia_periodo) no mesmo dia;
--   - quem pede (assistente_quem): a dona (primeiro número de assistente_numeros) mexe em tudo; a profissional
--     (config.avisos_equipe: {profissional_id: WhatsApp}) mexe só no que é dela, e a regra dela vale só para ela;
--   - regras da assistente e respostas aprendidas: a profissional grava como a dona; o que ela grava fica marcado com o
--     nome dela ("por") e ela só troca ou tira o que é dela.
-- Dados (ok do Victor, 27/11): as regras e os fechamentos de hora antigos da Caroline passam a ser só dela; o casamento
-- de 17/12 continua fechando o studio.
-- Só soma: chaves novas no config e funções novas (_v2/_v3). As de antes ficam como estão (a Gleide segue nelas).
-- =====================================================================

-- ---------- quem está pedindo ----------
-- {dona: true} para a dona (ou número autorizado sem profissional ligada); {dona: false, profissional_id, nome} para a
-- profissional que tem o WhatsApp em config.avisos_equipe
create or replace function assistente_quem(p_empresa_id uuid, p_pedido_por text)
returns jsonb language sql stable set search_path = public as $$
  select case
    when regexp_replace(coalesce(e.config->'assistente_numeros'->>0, ''), '\D', '', 'g') = regexp_replace(coalesce(p_pedido_por, ''), '\D', '', 'g')
      then jsonb_build_object('dona', true)
    else coalesce((
      select jsonb_build_object('dona', false, 'profissional_id', p.id, 'nome', split_part(btrim(p.nome), ' ', 1))
        from jsonb_each_text(case when jsonb_typeof(e.config->'avisos_equipe') = 'object' then e.config->'avisos_equipe' else '{}'::jsonb end) a(k, tel)
        join profissionais p on p.id::text = a.k and p.empresa_id = e.id and p.ativo
       where regexp_replace(a.tel, '\D', '', 'g') = regexp_replace(coalesce(p_pedido_por, ''), '\D', '', 'g')
       limit 1), jsonb_build_object('dona', true))
  end
  from empresas e where e.id = p_empresa_id
$$;

-- primeiro nome da profissional (para os textos)
create or replace function profissional_primeiro_nome(p_id uuid)
returns text language sql stable set search_path = public as $$
  select split_part(btrim(nome), ' ', 1) from profissionais where id = p_id
$$;

-- ---------- as regras da agenda com dona ----------
-- os períodos numa lista só (P1, P2...): primeiro os do studio, depois os de cada profissional (ordem do cadastro)
create or replace function ia_periodos_lista(p_config jsonb, p_empresa_id uuid)
returns table (n bigint, profissional_id uuid, dia text, regra jsonb)
language sql stable set search_path = public as $$
  with nomes(chave, ordem) as (values ('seg', 1), ('ter', 2), ('qua', 3), ('qui', 4), ('sex', 5), ('sab', 6), ('dom', 7)),
  todos as (
    select null::uuid as prof, 0 as po, timestamptz '1970-01-01' as pc, nm.chave, nm.ordem, p_config->'ia_periodo'->nm.chave as r
      from nomes nm where jsonb_typeof(p_config->'ia_periodo') = 'object'
    union all
    select p.id, 1, p.criado_em, nm.chave, nm.ordem, p_config->'ia_periodo_prof'->(p.id::text)->nm.chave
      from profissionais p cross join nomes nm
     where p.empresa_id = p_empresa_id and jsonb_typeof(p_config->'ia_periodo_prof'->(p.id::text)) = 'object')
  select row_number() over (order by po, pc, prof, ordem), prof, chave, r
    from todos where jsonb_typeof(r) = 'object' and r->>'primeiro' in ('manha', 'tarde')
$$;

-- Texto das regras com o código para tirar e de quem é: "H1. só da Caroline: segunda: a IA não começa horário antes das 11:00"
create or replace function ia_regras_agenda_texto_v2(p_config jsonb, p_empresa_id uuid)
returns text language sql stable set search_path = public as $$
  with nomes(chave, nome, ordem) as (values ('seg', 'segunda', 1), ('ter', 'terça', 2), ('qua', 'quarta', 3),
         ('qui', 'quinta', 4), ('sex', 'sexta', 5), ('sab', 'sábado', 6), ('dom', 'domingo', 7)),
  horas as (
    select 'H' || n as cod, n as ordem,
      case when nullif(r->>'profissional_id', '') is null then 'studio todo' else 'só da ' || coalesce(profissional_primeiro_nome((r->>'profissional_id')::uuid), '?') end || ' — '
      || coalesce((select string_agg(nm.nome, ', ' order by nm.ordem) from jsonb_array_elements_text(r->'dias') d(k) join nomes nm on nm.chave = d.k), 'todos os dias')
      || case when r->>'de_dia' is not null or r->>'ate_dia' is not null
              then ' (de ' || coalesce(to_char((r->>'de_dia')::date, 'DD/MM/YYYY'), 'hoje') || ' até ' || coalesce(to_char((r->>'ate_dia')::date, 'DD/MM/YYYY'), 'sempre') || ')'
              else '' end
      || case when r->>'tipo' = 'abre' then ': a IA PODE começar horário dela '
              when r->>'tipo' = 'evita' then ': a IA não oferece começo de horário ' else ': a IA não começa horário ' end
      || case when coalesce(r->>'de', '00:00') = '00:00' then 'antes das ' || (r->>'ate')
              when coalesce(r->>'ate', '24:00') = '24:00' then 'a partir das ' || (r->>'de')
              else 'das ' || (r->>'de') || ' até antes das ' || (r->>'ate') end
      || case when r->>'tipo' = 'abre' then ', mesmo com regra do studio' when r->>'tipo' = 'evita' then ' (só se a cliente pedir esse horário)' else '' end
      || coalesce(' (desde ' || (r->>'em') || ')', '') as linha
      from jsonb_array_elements(case when jsonb_typeof(p_config->'ia_horas') = 'array' then p_config->'ia_horas' else '[]'::jsonb end) with ordinality t(r, n)),
  periodos as (
    select 'P' || l.n as cod, 1000 + l.n as ordem,
      case when l.profissional_id is null then 'studio todo' else 'só da ' || coalesce(profissional_primeiro_nome(l.profissional_id), '?') end || ' — '
      || nm.nome || ': a IA oferece primeiro a ' || case when l.regra->>'primeiro' = 'manha' then 'manhã' else 'tarde' end
      || case when (l.regra->>'estrito')::boolean then '; a ' || case when l.regra->>'primeiro' = 'manha' then 'tarde' else 'manhã' end || ' só abre quando a '
                  || case when l.regra->>'primeiro' = 'manha' then 'manhã' else 'tarde' end || ' lota'
              else '; a outra só se a cliente pedir ou não puder' end
      || coalesce(' (desde ' || (l.regra->>'em') || ')', '') as linha
      from ia_periodos_lista(p_config, p_empresa_id) l join nomes nm on nm.chave = l.dia)
  select string_agg(cod || '. ' || linha, E'\n' order by ordem) from (select * from horas union all select * from periodos) t
$$;

-- As regras da assistente (com quem pediu) e, embaixo, as da agenda (para o prompt da assistente)
create or replace function n8n_assistente_regras_texto_agenda_v2(p_empresa_id uuid)
returns text language sql stable set search_path = public as $$
  select coalesce((select string_agg(format('%s. %s%s (desde %s)', n, r->>'texto',
                                            case when nullif(r->>'por', '') is null then '' else ' [pedida pela ' || (r->>'por') || ']' end, r->>'em'), E'\n' order by n)
                     from empresas e, jsonb_array_elements(coalesce(e.config->'assistente_regras', '[]'::jsonb)) with ordinality as t(r, n)
                    where e.id = p_empresa_id), '(nenhuma)')
         || E'\n\nREGRAS DA AGENDA (a IA de atendimento segue; mude só com regra_da_agenda; "só da X" vale só para a agenda dela):\n'
         || coalesce((select ia_regras_agenda_texto_v2(e.config, e.id) from empresas e where e.id = p_empresa_id), '(nenhuma: a IA marca em todo o horário de funcionamento)')
$$;

-- A dona ou uma profissional manda uma regra de quando a IA marca.
-- p_tipo: nao_comeca | evita | abre (só de uma profissional) | primeiro | tirar (H1, P2) | ver
-- p_profissional_id: de quem é a regra (vazio = studio todo). Pedido de uma profissional é sempre só dela.
create or replace function n8n_assistente_regra_agenda_v2(p_empresa_id uuid, p_pedido_por text, p_tipo text,
    p_dias text default null, p_de text default null, p_ate text default null, p_de_dia date default null, p_ate_dia date default null,
    p_periodo text default null, p_estrito boolean default false, p_qual text default null, p_fala text default null,
    p_profissional_id uuid default null)
returns jsonb language plpgsql set search_path = public as $$
declare
  v_tipo text := translate(lower(btrim(coalesce(p_tipo, ''))), 'áàãâéêíóôõúç', 'aaaaeeiooouc');
  v_quem jsonb; v_dona boolean; v_dono uuid; v_dono_nome text;
  v_config jsonb; v_horas jsonb; v_per jsonb; v_per_prof jsonb; v_dias text[] := '{}'; v_ruins text[]; v_x text; v_k text;
  v_de text; v_ate text; v_per_k text; v_qual text := upper(btrim(coalesce(p_qual, ''))); v_n int; v_tirou text;
  v_marcados jsonb := '[]'::jsonb; v_nova jsonb; v_reg jsonb; v_lp record;
begin
  if not assistente_autorizado(p_empresa_id, p_pedido_por) then raise exception 'número % não autorizado', p_pedido_por; end if;
  v_quem := assistente_quem(p_empresa_id, p_pedido_por);
  v_dona := coalesce((v_quem->>'dona')::boolean, true);
  -- de quem é: a profissional que pede, sempre a dela; a dona escolhe (vazio = studio todo)
  v_dono := case when v_dona then p_profissional_id else (v_quem->>'profissional_id')::uuid end;
  if v_dono is not null and not exists (select 1 from profissionais where id = v_dono and empresa_id = p_empresa_id) then
    raise exception 'profissional % não é deste studio', v_dono;
  end if;
  v_dono_nome := profissional_primeiro_nome(v_dono);

  select config into v_config from empresas where id = p_empresa_id for update;
  if v_config is null then raise exception 'empresa % não encontrada', p_empresa_id; end if;
  v_horas := case when jsonb_typeof(v_config->'ia_horas') = 'array' then v_config->'ia_horas' else '[]'::jsonb end;
  v_per := case when jsonb_typeof(v_config->'ia_periodo') = 'object' then v_config->'ia_periodo' else '{}'::jsonb end;
  v_per_prof := case when jsonb_typeof(v_config->'ia_periodo_prof') = 'object' then v_config->'ia_periodo_prof' else '{}'::jsonb end;

  if v_tipo = 'ver' then
    return jsonb_build_object('regras', coalesce(ia_regras_agenda_texto_v2(v_config, p_empresa_id), 'nenhuma: a IA marca em todo o horário de funcionamento'));
  end if;

  -- dias da semana
  if v_tipo in ('nao_comeca', 'evita', 'abre', 'primeiro') and translate(lower(btrim(coalesce(p_dias, ''))), 'áàãâéêíóôõúç', 'aaaaeeiooouc') not in ('', 'todos', 'todos os dias') then
    foreach v_x in array string_to_array(replace(replace(p_dias, ' e ', ','), ';', ','), ',') loop
      continue when btrim(v_x) = '';
      v_k := dia_semana_chave(v_x);
      if v_k is null then v_ruins := array_append(v_ruins, btrim(v_x)); elsif not v_k = any (v_dias) then v_dias := array_append(v_dias, v_k); end if;
    end loop;
    if v_ruins is not null then raise exception 'dia da semana não entendido: %. Use seg, ter, qua, qui, sex, sab, dom', array_to_string(v_ruins, ', '); end if;
  end if;

  if v_tipo in ('nao_comeca', 'evita', 'abre') then
    if v_tipo = 'abre' and v_dono is null then
      raise exception 'abre é para a agenda de uma profissional (diga de quem): para o studio todo, tire a regra que fecha';
    end if;
    v_de := coalesce(nullif(btrim(coalesce(p_de, '')), ''), '00:00');
    v_ate := coalesce(nullif(btrim(coalesce(p_ate, '')), ''), '24:00');
    if v_de !~ '^\d{1,2}:\d{2}$' or v_ate !~ '^\d{1,2}:\d{2}$' then raise exception 'hora não entendida (use HH:MM): de % até %', v_de, v_ate; end if;
    v_de := lpad(v_de, 5, '0'); v_ate := lpad(v_ate, 5, '0');
    if v_de >= v_ate then raise exception 'a faixa precisa ter começo antes do fim (de % até %)', v_de, v_ate; end if;
    if p_de_dia is not null and p_ate_dia is not null and p_de_dia > p_ate_dia then raise exception 'a data de começo vem depois da de fim'; end if;
    if v_tipo = 'nao_comeca' and v_de = '00:00' and v_ate = '24:00' and cardinality(v_dias) = 0 and p_de_dia is null then
      raise exception 'isso fecharia a agenda inteira para sempre: para fechar dias use bloquear_dias';
    end if;
    if jsonb_array_length(v_horas) >= 30 then raise exception 'já são 30 regras de horário: peça para tirar alguma antes'; end if;
    v_nova := jsonb_build_object('dias', to_jsonb(v_dias), 'de', v_de, 'ate', v_ate,
                                 'de_dia', p_de_dia, 'ate_dia', p_ate_dia,
                                 'em', to_char(now() at time zone 'America/Cuiaba', 'DD/MM/YYYY'))
              || case when v_tipo in ('abre', 'evita') then jsonb_build_object('tipo', v_tipo) else '{}'::jsonb end
              || case when v_dono is null then '{}'::jsonb else jsonb_build_object('profissional_id', v_dono, 'profissional', v_dono_nome) end
              || case when nullif(btrim(coalesce(p_fala, '')), '') is null then '{}'::jsonb else jsonb_build_object('fala', left(btrim(p_fala), 300)) end;
    v_horas := v_horas || jsonb_build_array(v_nova);
    -- o que já está marcado e bate com a regra que fecha (60 dias), na agenda de quem ela vale: a assistente só conta
    if v_tipo = 'nao_comeca' then
      select coalesce(jsonb_agg(jsonb_build_object('nome', nome, 'quando', quando) order by inicio), '[]'::jsonb) into v_marcados
        from (select a.inicio, c.nome, to_char(a.inicio at time zone 'America/Cuiaba', 'DD/MM "às" HH24:MI') as quando
                from agendamentos a join clientes c on c.id = a.cliente_id
               where a.empresa_id = p_empresa_id and a.status = 'agendado' and a.inicio > now() and a.inicio < now() + interval '60 days'
                 and (v_dono is null or a.profissional_id = v_dono)
                 and (cardinality(v_dias) = 0 or (array['dom','seg','ter','qua','qui','sex','sab'])[extract(dow from a.inicio at time zone 'America/Cuiaba')::int + 1] = any (v_dias))
                 and (p_de_dia is null or (a.inicio at time zone 'America/Cuiaba')::date >= p_de_dia)
                 and (p_ate_dia is null or (a.inicio at time zone 'America/Cuiaba')::date <= p_ate_dia)
                 and to_char(a.inicio at time zone 'America/Cuiaba', 'HH24:MI') >= v_de
                 and to_char(a.inicio at time zone 'America/Cuiaba', 'HH24:MI') < v_ate
               order by a.inicio limit 15) m;
    end if;

  elsif v_tipo = 'primeiro' then
    v_per_k := case when translate(lower(btrim(coalesce(p_periodo, ''))), 'ãâáà', 'aaaa') like 'manh%' then 'manha'
                    when lower(btrim(coalesce(p_periodo, ''))) like 'tard%' then 'tarde' end;
    if v_per_k is null then raise exception 'período não entendido: use manha ou tarde'; end if;
    if cardinality(v_dias) = 0 then v_dias := array['seg','ter','qua','qui','sex','sab','dom']; end if;
    foreach v_k in array v_dias loop
      v_reg := jsonb_build_object('primeiro', v_per_k, 'estrito', coalesce(p_estrito, false),
                 'em', to_char(now() at time zone 'America/Cuiaba', 'DD/MM/YYYY'))
               || case when nullif(btrim(coalesce(p_fala, '')), '') is null then '{}'::jsonb else jsonb_build_object('fala', left(btrim(p_fala), 300)) end;
      if v_dono is null then
        v_per := v_per || jsonb_build_object(v_k, v_reg);
      else
        v_per_prof := jsonb_set(v_per_prof, array[v_dono::text], coalesce(v_per_prof->(v_dono::text), '{}'::jsonb) || jsonb_build_object(v_k, v_reg));
      end if;
    end loop;

  elsif v_tipo = 'tirar' then
    if v_qual ~ '^H\d+$' then
      v_n := substr(v_qual, 2)::int;
      if v_n < 1 or v_n > jsonb_array_length(v_horas) then raise exception 'não achei a regra %', v_qual; end if;
      v_reg := v_horas->(v_n - 1);
      if not v_dona and nullif(v_reg->>'profissional_id', '') is distinct from v_dono::text then
        raise exception 'a regra % não é da %: só a dona tira', v_qual, v_quem->>'nome';
      end if;
      v_tirou := split_part(ia_regras_agenda_texto_v2(jsonb_build_object('ia_horas', jsonb_build_array(v_reg)), p_empresa_id), '. ', 2);
      v_horas := v_horas - (v_n - 1);
    elsif v_qual ~ '^P\d+$' then
      v_n := substr(v_qual, 2)::int;
      select * into v_lp from ia_periodos_lista(v_config, p_empresa_id) l where l.n = v_n;
      if v_lp.dia is null then raise exception 'não achei a regra %', v_qual; end if;
      if not v_dona and v_lp.profissional_id is distinct from v_dono then
        raise exception 'a regra % não é da %: só a dona tira', v_qual, v_quem->>'nome';
      end if;
      v_tirou := (select linha from (select split_part(t, '. ', 2) as linha
                    from unnest(string_to_array(ia_regras_agenda_texto_v2(v_config, p_empresa_id), E'\n')) t where t like v_qual || '. %') x limit 1);
      if v_lp.profissional_id is null then v_per := v_per - v_lp.dia;
      else v_per_prof := jsonb_set(v_per_prof, array[v_lp.profissional_id::text], (v_per_prof->(v_lp.profissional_id::text)) - v_lp.dia);
      end if;
    else
      raise exception 'diga qual regra tirar pelo código (H1, P2...): %', coalesce(ia_regras_agenda_texto_v2(v_config, p_empresa_id), 'não há regras');
    end if;
  else
    raise exception 'tipo "%" não entendido: use nao_comeca, evita, abre, primeiro, tirar ou ver', p_tipo;
  end if;

  v_config := jsonb_set(jsonb_set(jsonb_set(v_config, '{ia_horas}', v_horas), '{ia_periodo}', v_per), '{ia_periodo_prof}', v_per_prof);
  update empresas set config = v_config where id = p_empresa_id;
  insert into registros_ia (empresa_id, agente, acao, tabela, registro_id, dados, pedido_por)
  values (p_empresa_id, 'assistente', 'n8n_assistente_regra_agenda_v2', 'empresas', p_empresa_id,
          jsonb_build_object('tipo', v_tipo, 'dias', to_jsonb(v_dias), 'de', v_de, 'ate', v_ate, 'de_dia', p_de_dia, 'ate_dia', p_ate_dia,
                             'periodo', v_per_k, 'estrito', p_estrito, 'qual', v_qual, 'tirou', v_tirou, 'fala', p_fala,
                             'profissional_id', v_dono, 'profissional', v_dono_nome), p_pedido_por);
  return jsonb_build_object('ficou', case when v_tipo = 'tirar' then 'tirei: ' || v_tirou
                                         else 'gravado ' || case when v_dono is null then 'para o studio todo' else 'só para a agenda da ' || v_dono_nome end end,
    'valendo_agora', coalesce(ia_regras_agenda_texto_v2(v_config, p_empresa_id), 'nenhuma regra: a IA marca em todo o horário de funcionamento'),
    'horarios_ja_marcados_que_batem', v_marcados);
end $$;

-- ---------- regras da assistente e respostas: a profissional grava o que é dela ----------
create or replace function n8n_assistente_guardar_regra_v3(p_empresa_id uuid, p_pedido_por text, p_texto text, p_trocar text default null)
returns jsonb language plpgsql set search_path = public as $$
declare v_texto text := nullif(btrim(p_texto), ''); v_lista jsonb; v_n int; v_igual int; v_igual_txt text; v_pal text[];
        v_quando text := to_char(now() at time zone 'America/Cuiaba', 'DD/MM/YYYY'); v_quem jsonb; v_por text; v_nova jsonb;
begin
  if not assistente_autorizado(p_empresa_id, p_pedido_por) then raise exception 'número % não autorizado', p_pedido_por; end if;
  v_quem := assistente_quem(p_empresa_id, p_pedido_por);
  v_por := case when coalesce((v_quem->>'dona')::boolean, true) then null else v_quem->>'nome' end;
  if v_texto is null then raise exception 'regra vazia'; end if;
  if assistente_normalizar(v_texto) ~ '\m(essa|esse|essas|esses|isso|dessa|desse|disso|daquela|daquele|aquilo)\M' and length(v_texto) < 160 then
    raise exception 'REGRA INCOMPLETA: "%" só se entende na conversa. Escreva a regra inteira, dizendo o que é (ex.: "Ao perguntar a disponibilidade da cliente, pergunte de forma aberta e gentil, sem impor horário"), e guarde de novo.', v_texto;
  end if;
  select coalesce(config->'assistente_regras', '[]'::jsonb) into v_lista from empresas where id = p_empresa_id;
  if v_lista is null then raise exception 'empresa % não encontrada', p_empresa_id; end if;
  v_n := case when btrim(coalesce(p_trocar, '')) ~ '^\d+$' then btrim(p_trocar)::int end;
  v_nova := jsonb_build_object('texto', left(v_texto, 400), 'em', v_quando) || case when v_por is null then '{}'::jsonb else jsonb_build_object('por', v_por) end;

  if v_n is not null then
    if v_n < 1 or v_n > jsonb_array_length(v_lista) then raise exception 'não existe a regra %', v_n; end if;
    if v_por is not null and coalesce(v_lista->(v_n - 1)->>'por', '') <> v_por then
      raise exception 'a regra % não é da %: só a dona troca. Guarde a da % como regra nova (sem trocar), dizendo que vale para ela.', v_n, v_por, v_por;
    end if;
    -- a dona trocando uma regra da profissional: a nova é da dona
    v_lista := jsonb_set(v_lista, array[(v_n - 1)::text], v_nova);
  else
    v_pal := assistente_palavras_regra(v_texto);
    select e.ord, e.x->>'texto' into v_igual, v_igual_txt
      from jsonb_array_elements(v_lista) with ordinality as e(x, ord)
     where cardinality(v_pal) > 0
       -- só compara com as regras da mesma pessoa: a da Duda parecida com uma da Caroline é dela, não repetida
       and coalesce(e.x->>'por', '') = coalesce(v_por, '')
       and 2.0 * (select count(*) from unnest(v_pal) w where w = any (assistente_palavras_regra(e.x->>'texto')))
           / (cardinality(v_pal) + cardinality(assistente_palavras_regra(e.x->>'texto'))) >= 0.6
     order by e.ord limit 1;
    if v_igual is not null then
      raise exception 'JÁ EXISTE A REGRA %: "%". Se é o mesmo assunto, guarde de novo com trocar = % (a nova fica no lugar dela); se é outra coisa, escreva de um jeito que não se confunda.', v_igual, v_igual_txt, v_igual;
    end if;
    if jsonb_array_length(v_lista) >= 30 then raise exception 'já são 30 regras: peça para tirar alguma antes'; end if;
    v_lista := v_lista || jsonb_build_array(v_nova);
  end if;

  update empresas set config = jsonb_set(config, '{assistente_regras}', v_lista) where id = p_empresa_id;
  insert into registros_ia (empresa_id, agente, acao, tabela, registro_id, dados, pedido_por)
  values (p_empresa_id, 'assistente', 'n8n_assistente_guardar_regra_v3', 'empresas', p_empresa_id,
          jsonb_build_object('texto', v_texto, 'trocou', v_n, 'por', v_por), p_pedido_por);
  return jsonb_build_object('regras', jsonb_array_length(v_lista)) || case when v_n is null then '{}'::jsonb else jsonb_build_object('trocou_a', v_n) end;
end $$;

create or replace function n8n_assistente_tirar_regra_v2(p_empresa_id uuid, p_pedido_por text, p_qual text)
returns jsonb language plpgsql set search_path = public as $$
declare v_lista jsonb; v_nova jsonb := '[]'::jsonb; v_tirou text; i int := 0; r jsonb; v_qual text := btrim(coalesce(p_qual, ''));
        v_quem jsonb; v_por text; v_achou jsonb;
begin
  if not assistente_autorizado(p_empresa_id, p_pedido_por) then raise exception 'número % não autorizado', p_pedido_por; end if;
  v_quem := assistente_quem(p_empresa_id, p_pedido_por);
  v_por := case when coalesce((v_quem->>'dona')::boolean, true) then null else v_quem->>'nome' end;
  select coalesce(config->'assistente_regras', '[]'::jsonb) into v_lista from empresas where id = p_empresa_id;
  for r in select * from jsonb_array_elements(v_lista) loop
    i := i + 1;
    if v_achou is null and v_qual <> '' and (case when v_qual ~ '^\d+$' then v_qual = i::text
                                                  -- pelo texto, a profissional procura só entre as dela
                                                  else position(lower(v_qual) in lower(r->>'texto')) > 0 and (v_por is null or coalesce(r->>'por', '') = v_por) end) then
      v_achou := r;
    else
      v_nova := v_nova || jsonb_build_array(r);
    end if;
  end loop;
  if v_achou is null then raise exception 'não achei a regra "%"', v_qual; end if;
  if v_por is not null and coalesce(v_achou->>'por', '') <> v_por then
    raise exception 'a regra "%" não é da %: só a dona tira', v_achou->>'texto', v_por;
  end if;
  v_tirou := v_achou->>'texto';
  update empresas set config = jsonb_set(config, '{assistente_regras}', v_nova) where id = p_empresa_id;
  insert into registros_ia (empresa_id, agente, acao, tabela, registro_id, dados, pedido_por)
  values (p_empresa_id, 'assistente', 'n8n_assistente_tirar_regra_v2', 'empresas', p_empresa_id, jsonb_build_object('texto', v_tirou, 'por', v_por), p_pedido_por);
  return jsonb_build_object('tirou', v_tirou, 'restam', jsonb_array_length(v_nova));
end $$;

-- a profissional tira só a resposta que ela ensinou (quem ensinou está em registros_ia)
create or replace function n8n_assistente_tirar_resposta_v2(p_empresa_id uuid, p_pedido_por text, p_qual text)
returns jsonb language plpgsql set search_path = public as $$
declare v_qual text := btrim(coalesce(p_qual, '')); v record; v_restam int; v_quem jsonb;
begin
  if not assistente_autorizado(p_empresa_id, p_pedido_por) then raise exception 'número % não autorizado', p_pedido_por; end if;
  if v_qual = '' then raise exception 'diga qual resposta tirar (número ou um pedaço do texto)'; end if;
  v_quem := assistente_quem(p_empresa_id, p_pedido_por);
  select * into v from (select row_number() over (order by criado_em) n, * from ia_respostas where empresa_id = p_empresa_id and ativa) t
   where case when v_qual ~ '^\d+$' then n = v_qual::int
              else position(ia_resposta_chave(v_qual) in ia_resposta_chave(pergunta || ' ' || resposta)) > 0 end
   order by n limit 1;
  if v.id is null then raise exception 'não achei a resposta "%"', v_qual; end if;
  if not coalesce((v_quem->>'dona')::boolean, true) and not exists (
      select 1 from registros_ia r where r.empresa_id = p_empresa_id and r.registro_id = v.id
         and r.acao = 'n8n_assistente_ensinar_resposta'
         and regexp_replace(coalesce(r.pedido_por, ''), '\D', '', 'g') = regexp_replace(p_pedido_por, '\D', '', 'g')) then
    raise exception 'a resposta "%" não foi a % que ensinou: só a dona tira', v.pergunta, v_quem->>'nome';
  end if;
  update ia_respostas set ativa = false, atualizado_em = now() where id = v.id;
  insert into registros_ia (empresa_id, agente, acao, tabela, registro_id, dados, pedido_por)
  values (p_empresa_id, 'assistente', 'n8n_assistente_tirar_resposta_v2', 'ia_respostas', v.id,
    jsonb_build_object('pergunta', v.pergunta, 'resposta', v.resposta), p_pedido_por);
  select count(*) into v_restam from ia_respostas where empresa_id = p_empresa_id and ativa;
  return jsonb_build_object('tirou', v.pergunta, 'restam', v_restam);
end $$;

-- só o n8n chama
revoke all on function assistente_quem(uuid, text) from public, anon, authenticated;
revoke all on function profissional_primeiro_nome(uuid) from public, anon, authenticated;
revoke all on function ia_periodos_lista(jsonb, uuid) from public, anon, authenticated;
revoke all on function ia_regras_agenda_texto_v2(jsonb, uuid) from public, anon, authenticated;
revoke all on function n8n_assistente_regras_texto_agenda_v2(uuid) from public, anon, authenticated;
revoke all on function n8n_assistente_regra_agenda_v2(uuid, text, text, text, text, text, date, date, text, boolean, text, text, uuid) from public, anon, authenticated;
revoke all on function n8n_assistente_guardar_regra_v3(uuid, text, text, text) from public, anon, authenticated;
revoke all on function n8n_assistente_tirar_regra_v2(uuid, text, text) from public, anon, authenticated;
revoke all on function n8n_assistente_tirar_resposta_v2(uuid, text, text) from public, anon, authenticated;
grant execute on function assistente_quem(uuid, text) to service_role;
grant execute on function profissional_primeiro_nome(uuid) to service_role;
grant execute on function ia_periodos_lista(jsonb, uuid) to service_role;
grant execute on function ia_regras_agenda_texto_v2(jsonb, uuid) to service_role;
grant execute on function n8n_assistente_regras_texto_agenda_v2(uuid) to service_role;
grant execute on function n8n_assistente_regra_agenda_v2(uuid, text, text, text, text, text, date, date, text, boolean, text, text, uuid) to service_role;
grant execute on function n8n_assistente_guardar_regra_v3(uuid, text, text, text) to service_role;
grant execute on function n8n_assistente_tirar_regra_v2(uuid, text, text) to service_role;
grant execute on function n8n_assistente_tirar_resposta_v2(uuid, text, text) to service_role;

-- ---------- dados do Studio Caroline Ferreira (ok do Victor, 27/11) ----------
-- os fechamentos de hora da Caroline gravados antes de 24/11 (sem profissional) que ainda vão acontecer: só dela
update empresas e set config = jsonb_set(e.config, '{bloqueios_horario}', (
    select jsonb_agg(case when nullif(b->>'profissional_id', '') is null and (b->>'dia') >= to_char(now() at time zone 'America/Cuiaba', 'YYYY-MM-DD')
                          then b || jsonb_build_object('profissional_id', 'bcc300c7-a83f-4c8c-81a7-0f50c65bf5dc', 'profissional', 'Caroline')
                          else b end order by n)
      from jsonb_array_elements(e.config->'bloqueios_horario') with ordinality t(b, n)))
 where e.id = '26a5d3eb-e8e4-4ed8-b206-095095292fdd' and jsonb_typeof(e.config->'bloqueios_horario') = 'array'
   and jsonb_array_length(e.config->'bloqueios_horario') > 0
   and not (e.config ? 'ia_periodo_prof'); -- só na primeira vez (o update de baixo cria a chave)

-- as regras de horário e de período antigas eram todas da Caroline: passam a valer só para a agenda dela
update empresas e set config = jsonb_set(jsonb_set(jsonb_set(e.config,
    '{ia_horas}', coalesce((select jsonb_agg(case when nullif(r->>'profissional_id', '') is null
                                                  then r || jsonb_build_object('profissional_id', 'bcc300c7-a83f-4c8c-81a7-0f50c65bf5dc', 'profissional', 'Caroline')
                                                  else r end order by n)
                              from jsonb_array_elements(case when jsonb_typeof(e.config->'ia_horas') = 'array' then e.config->'ia_horas' else '[]'::jsonb end) with ordinality t(r, n)), '[]'::jsonb)),
    '{ia_periodo_prof}', coalesce(case when jsonb_typeof(e.config->'ia_periodo_prof') = 'object' then e.config->'ia_periodo_prof' end, '{}'::jsonb)
                         || jsonb_build_object('bcc300c7-a83f-4c8c-81a7-0f50c65bf5dc',
                              coalesce(e.config->'ia_periodo_prof'->'bcc300c7-a83f-4c8c-81a7-0f50c65bf5dc', '{}'::jsonb)
                              || case when jsonb_typeof(e.config->'ia_periodo') = 'object' then e.config->'ia_periodo' else '{}'::jsonb end)),
    '{ia_periodo}', '{}'::jsonb)
 where e.id = '26a5d3eb-e8e4-4ed8-b206-095095292fdd' and not (e.config ? 'ia_periodo_prof');
