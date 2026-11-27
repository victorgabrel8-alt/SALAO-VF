// Grade de horários por profissional e horário especial por período (loja.json "grade_horarios": true, com "equipe";
// a Gleide não passa por aqui). Pedido da Caroline (27/11/2026, áudio à assistente):
//   "meu primeiro horário de atendimento é 8 horas, aí eu atendo outro 10 horas, finalizo esse das 10 meio-dia, aí eu
//    consigo começar outro 13 horas, daí outro 15, 17 horas, e os que eu pego de 17 horas eu finalizo 18:30, consigo pegar
//    outro 18:30. Agora dezembro eu quero que você bote pra pipocar... a gente vai até às 21 horas, 22 horas."
// No mesmo dia a IA disse à Antonia "a gente fecha às 18h, não consigo marcar 18h" e a cliente desistiu.
// Antes, cada cliente ocupava um bloco fixo de 2h30 (bloco_minutos) e a IA oferecia qualquer meia hora: 8h + 2h30 não
// deixava o 10h, e nenhum começo depois das 15h30 cabia antes das 18h.
//
// Config (empresas.config):
//   ia_grade_prof = { "<profissional_id>": [ { "dias": [], "de_dia": null, "ate_dia": null, "inicios": ["08:00", ...] } ] }
//     a primeira entrada que vale no dia manda. A IA OFERECE só esses começos para ela (como o "evita": a cliente que
//     pede outro horário exato consegue, se estiver livre), e o horário que começa num deles ocupa até o próximo começo
//     (ou o almoço, ou o fechamento), nunca menos que o tempo do serviço nem mais que o bloco da loja;
//   horario_periodos = [ { "de_dia": "2026-12-01", "ate_dia": "2026-12-31", "dias": ["seg", ...], "fecha": "22:00" } ]
//     nesses dias o expediente vai até "fecha" (só estica, nunca encurta).
// Sem as chaves, nada muda. Vem depois do equipe-agenda.js (ORDEM, podeDe) e dos módulos que trocam texto no Calcular.

module.exports = ({ agendaWorkflow: AG }) => {
  const achar = (nome) => { const n = AG.nodes.find((x) => x.name === nome); if (!n) throw new Error('grade-de-horarios: sem o nó ' + nome); return n; };
  const trocar = (no, de, para) => {
    const n = achar(no); const t = String(n.parameters.jsCode);
    if (t.split(de).length !== 2) throw new Error(`grade-de-horarios: "${no}" mudou (${de.slice(0, 70)})`);
    n.parameters.jsCode = t.replace(de, () => para);
  };
  const calc = achar('Calcular');
  if (!String(calc.parameters.jsCode).includes('const podeDe = (x, t, oferta) => !regraDe(x, t, oferta);')) throw new Error('grade-de-horarios: precisa do equipe-agenda.js (084) antes');

  // o tempo do serviço que a IA mandou, antes do bloco da loja
  trocar('Preparar', '  acao, dur, erro,', '  acao, dur, durReal: Math.max(1, Number(e.duracao_minutos) || 60), erro,');

  // horário especial por período (dezembro até as 22h)
  trocar('Calcular', 'const intervalos = (dia) => (bloqueado(dia) ? [] : EXPEDIENTE[dia.weekday] || []).map(',
    [
      '// grade-de-horarios.js: config.horario_periodos estica o fechamento nos dias do período',
      "const HORARIO_PERIODOS = (() => { try { const h = $('Supabase: config do salão').first().json.config.horario_periodos; return Array.isArray(h) ? h : []; } catch (e) { return []; } })();",
      "const expedienteDo = (dia) => { const base = EXPEDIENTE[dia.weekday] || []; if (!base.length) return base; const d = dia.toISODate(), k = ({ 1: 'seg', 2: 'ter', 3: 'qua', 4: 'qui', 5: 'sex', 6: 'sab', 7: 'dom' })[dia.weekday];",
      "  const per = HORARIO_PERIODOS.find((r) => r && /^\\d{2}:\\d{2}$/.test(r.fecha || '') && (!Array.isArray(r.dias) || !r.dias.length || r.dias.includes(k)) && (!r.de_dia || d >= r.de_dia) && (!r.ate_dia || d <= r.ate_dia));",
      '  if (!per) return base; const out = base.map((x) => [...x]); const u = out[out.length - 1]; if (per.fecha > u[1]) u[1] = per.fecha; return out; };',
      'const intervalos = (dia) => (bloqueado(dia) ? [] : expedienteDo(dia)).map(',
    ].join('\n'));

  // a grade: a IA oferece só os começos dela; o começo da grade ocupa até o próximo
  trocar('Calcular', 'const podeDe = (x, t, oferta) => !regraDe(x, t, oferta);', [
    "// grade-de-horarios.js: config.ia_grade_prof = { profissional_id: [{ dias, de_dia, ate_dia, inicios: ['08:00', ...] }] }",
    "const GRADE = (() => { try { const g = $('Supabase: config do salão').first().json.config.ia_grade_prof; return g && typeof g === 'object' ? g : {}; } catch (e) { return {}; } })();",
    'const minDe = (t) => t.hour * 60 + t.minute;',
    "const hmMin = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + (m || 0); };",
    "const gradeDe = (x, t) => { if (!x || !Array.isArray(GRADE[x.id])) return null; const d = t.toISODate(), k = SEMANA_REGRA[t.weekday];",
    "  const ok = (r) => r && Array.isArray(r.inicios) && r.inicios.some((s) => /^\\d{2}:\\d{2}$/.test(String(s)));",
    "  const g = GRADE[x.id].find((r) => ok(r) && (!Array.isArray(r.dias) || !r.dias.length || r.dias.includes(k)) && (!r.de_dia || d >= r.de_dia) && (!r.ate_dia || d <= r.ate_dia));",
    "  return g ? g.inicios.filter((s) => /^\\d{2}:\\d{2}$/.test(String(s))).map(hmMin).sort((a, b) => a - b) : null; };",
    '// oferta: com grade, só os começos dela (o horário exato que a cliente pede não passa por aqui)',
    'const podeDe = (x, t, oferta) => !regraDe(x, t, oferta) && !(oferta && gradeDe(x, t) && !gradeDe(x, t).includes(minDe(t)));',
    '// quanto o horário ocupa para uma profissional: no começo da grade dela, até o próximo começo (ou o almoço, ou o fim',
    '// do expediente), nunca menos que o serviço nem mais que o bloco da loja; fora da grade, o bloco de sempre',
    'const durPara = (x, t) => { const g = gradeDe(x, t), m = minDe(t); if (!g || !g.includes(m)) return p.dur;',
    "  const iv = intervalos(t.startOf('day')).find(([a, b]) => t >= a && t < b); const fimIv = iv ? minDe(iv[1]) + (iv[1].hasSame(t, 'day') ? 0 : 1440) : m + p.dur;",
    "  const alm = typeof ALMOCO_FLEX !== 'undefined' && ALMOCO_FLEX && hmMin(ALMOCO_FLEX[0]) > m ? hmMin(ALMOCO_FLEX[0]) : Infinity;",
    '  const prox = Math.min(g.find((v) => v > m) ?? Infinity, fimIv, alm);',
    '  return Math.max(p.durReal || 60, Math.min(p.dur, prox - m)); };',
    '// e no horário: o da primeira da ordem que está livre nele com o tempo dela (a cliente nova vai para a Caroline quando a',
    '// Duda está cheia: o 8h dela vai até as 10h, não até as 10h30)',
    'const durEm = (t) => { for (const x of ORDEM) { const d = durPara(x, t); if (livreDe(x.ocupados, t, t.plus({ minutes: d }))) return d; } return durPara(ORDEM[0], t); };',
  ].join('\n'));

  // cada "começo + tempo do serviço" usa o tempo daquele começo
  const c0 = String(achar('Calcular').parameters.jsCode);
  const re = /([A-Za-z_][\w]*(?:\[0\])?)\.plus\(\{ minutes: p\.dur \}\)/g;
  const quantos = (c0.match(re) || []).length;
  if (quantos < 10) throw new Error('grade-de-horarios: esperava os começos com p.dur no Calcular, achei ' + quantos);
  let c1 = c0.replace(re, (_, v) => v + '.plus({ minutes: durEm(' + v + ') })');
  // os laços de começos paravam no primeiro que não cabia; com tempo por começo, um mais tarde da grade pode caber
  // (18h30 com 1h30 depois de um 18h que não cabe com o bloco): o laço segue até o fim e pula o que não cabe
  const laco = /for \(let (\w+) = a; \1\.plus\(\{ minutes: durEm\(\1\) \}\) <= b; \1 = \1\.plus\(\{ minutes: PASSO_MIN \}\)\) \{/g;
  const lacos = (c1.match(laco) || []).length;
  if (lacos < 3) throw new Error('grade-de-horarios: esperava os laços de começos no Calcular, achei ' + lacos);
  c1 = c1.replace(laco, (_, v) => `for (let ${v} = a; ${v} < b; ${v} = ${v}.plus({ minutes: PASSO_MIN })) { if (${v}.plus({ minutes: durEm(${v}) }) > b) continue;`);
  achar('Calcular').parameters.jsCode = c1;
  // a preferida (equipe-agenda.js) confere com o tempo de cada começo
  trocar('Calcular', 'TOPO.some((k) => livreDe(k.ocupados, x, x.plus({ minutes: dur }), true))', 'TOPO.some((k) => livreDe(k.ocupados, x, x.plus({ minutes: durEm(x) }), true))');
  // o criar grava o fim do horário com o tempo daquele começo
  trocar('Calcular', 'const fim = ini.plus({ minutes: durEm(ini) });', 'const fim = ini.plus({ minutes: durEm(ini) }); // grade-de-horarios.js');
  // o quadro do dia mede o trecho livre com o tempo daquele começo (o das 17h cabe em 1h30)
  trocar('Calcular', 'const cabe = y.diff(x, \'minutes\').minutes >= p.dur;', 'const cabe = y.diff(x, \'minutes\').minutes >= durEm(x);');
};
