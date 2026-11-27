-- =====================================================================
-- 085 - Horário, grade e dezembro da Caroline (pedido dela à assistente, 27/11/2026; ok do Victor: "faz todos")
--
-- "Meu primeiro horário de atendimento é 8 horas, aí eu atendo outro 10 horas, finalizo esse das 10 meio-dia, aí eu
--  consigo começar outro 13 horas, daí outro 15, 17 horas, e os que eu pego de 17 horas eu finalizo 18:30, consigo pegar
--  outro 18:30. Agora dezembro eu quero que você bote pra pipocar... a gente vai até às 21 horas, 22 horas."
-- "Meu último horário de atendimento às 18h30 você tá passando pras clientes que a gente fecha 18 horas."
-- O mesmo dia, a Antonia pediu segunda às 18h e a IA disse que o studio fecha às 18h; ela desistiu.
--
-- Só dados do Studio Caroline Ferreira (o código está em n8n/demo-agente/grade-de-horarios.js):
--   horario_funcionamento: segunda a sexta 08:00-20:30 (sábado continua 08:00-18:00);
--   loja.almoco_flexivel: 12:00-13:00 (ela termina o das 10h ao meio-dia e começa às 13h);
--   ia_grade_prof (Caroline): começos 8h, 10h, 13h, 15h, 17h e 18h30; em dezembro também 20h;
--   horario_periodos: em dezembro, segunda a sexta até 22:00;
--   a regra de texto de dezembro (só a assistente lia) sai: agora é o sistema que faz;
--   a cliente "🙌🏻" volta a se chamar "Motorista 🙌🏻", como a Caroline deu em 26/11 (o agendamento da IA trocou).
-- =====================================================================

update empresas e set config = e.config
    || jsonb_build_object(
         'horario_funcionamento', coalesce(e.config->'horario_funcionamento', '{}'::jsonb)
             || '{"seg": "08:00-20:30", "ter": "08:00-20:30", "qua": "08:00-20:30", "qui": "08:00-20:30", "sex": "08:00-20:30"}'::jsonb,
         'loja', coalesce(e.config->'loja', '{}'::jsonb) || '{"almoco_flexivel": {"inicio": "12:00", "fim": "13:00"}}'::jsonb,
         'ia_grade_prof', coalesce(case when jsonb_typeof(e.config->'ia_grade_prof') = 'object' then e.config->'ia_grade_prof' end, '{}'::jsonb)
             || jsonb_build_object('bcc300c7-a83f-4c8c-81a7-0f50c65bf5dc', jsonb_build_array(
                  jsonb_build_object('de_dia', '2026-12-01', 'ate_dia', '2026-12-31', 'inicios', jsonb_build_array('08:00', '10:00', '13:00', '15:00', '17:00', '18:30', '20:00')),
                  jsonb_build_object('inicios', jsonb_build_array('08:00', '10:00', '13:00', '15:00', '17:00', '18:30')))),
         'horario_periodos', jsonb_build_array(
             jsonb_build_object('de_dia', '2026-12-01', 'ate_dia', '2026-12-31', 'dias', jsonb_build_array('seg', 'ter', 'qua', 'qui', 'sex'), 'fecha', '22:00')),
         'assistente_regras', coalesce((
             select jsonb_agg(r.x order by r.ord)
               from jsonb_array_elements(coalesce(e.config->'assistente_regras', '[]'::jsonb)) with ordinality as r(x, ord)
              where r.x->>'texto' not like 'Em dezembro, focar em lotar a agenda%'), '[]'::jsonb))
 where e.id = '26a5d3eb-e8e4-4ed8-b206-095095292fdd';

update clientes set nome = 'Motorista 🙌🏻'
 where id = 'bc92ea0d-0d35-4da0-a549-f5225ac5b9bb' and empresa_id = '26a5d3eb-e8e4-4ed8-b206-095095292fdd' and nome = '🙌🏻';
