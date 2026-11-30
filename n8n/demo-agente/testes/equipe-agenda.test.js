// Testes da equipe na agenda (equipe-agenda.js, supabase/069). Rodar: node --test n8n/demo-agente/testes/
// Roda o "Preparar" e o "Calcular" gerados para a Caroline (lojas/carol/workflow-agenda-salao.json) com agendas de
// mentira, sem n8n e sem banco. Precisa do luxon (o n8n já tem; aqui: npm i luxon numa pasta e NODE_PATH para ela).
const test = require('node:test');
const assert = require('node:assert');
let DateTime;
try { ({ DateTime } = require('luxon')); } catch (e) { test('equipe na agenda (sem o luxon: npm i luxon numa pasta e NODE_PATH para ela)', { skip: 'sem o luxon' }, () => {}); return; }

const wf = require('../lojas/carol/workflow-agenda-salao.json');
const codigo = (nome) => wf.nodes.find((n) => n.name === nome).parameters.jsCode;
const TZ = 'America/Cuiaba';
const C = 'c0000000-0000-4000-8000-000000000001', D = 'd0000000-0000-4000-8000-000000000002', B = 'b0000000-0000-4000-8000-000000000003';
const CAROL = { id: C, nome: 'Caroline Ferreira', preferencia: 0, apelidos: ['carol', 'karol'] };
const DUDA = { id: D, nome: 'Duda', preferencia: 1, apelidos: ['eduarda', 'dud'] };
const BIA = { id: B, nome: 'Bia', preferencia: 0, apelidos: [] };
// um dia de semana daqui a 3 dias ou mais, das 8h às 18h, sem almoço
const DIA = (() => { let d = DateTime.now().setZone(TZ).startOf('day').plus({ days: 3 }); while (d.weekday > 5) d = d.plus({ days: 1 }); return d; })();
const hora = (h, m = 0) => DIA.set({ hour: h, minute: m });
const isoH = (h, m = 0) => hora(h, m).toFormat("yyyy-LL-dd'T'HH:mm");
const ag = (prof, h1, h2, extra = {}) => ({ inicio: hora(h1).toUTC().toISO(), fim: hora(h2).toUTC().toISO(), status: 'agendado', profissional_id: prof, ...extra });
const CONFIG = { config: { horario_funcionamento: { seg: '08:00-18:00', ter: '08:00-18:00', qua: '08:00-18:00', qui: '08:00-18:00', sex: '08:00-18:00', sab: '08:00-18:00', dom: '08:00-18:00' }, almoco: null } };

// roda Preparar + Calcular; "dados" = o que cada nó de leitura devolveu
const rodar = (pedido, { ocupados = [], daCliente = [], equipe = [CAROL, DUDA], dela = null, semEquipe = false, config = CONFIG } = {}) => {
  const no = (itens) => ({ first: () => ({ json: itens[0] || {} }), all: () => itens.map((json) => ({ json })) });
  const prep = new Function('$input', 'DateTime', codigo('Preparar'))({ first: () => ({ json: { telefone: '5566999990000', ...pedido } }) }, DateTime)[0].json;
  const dados = {
    Preparar: [prep],
    'Supabase: horários ocupados': ocupados,
    'Supabase: config do salão': [config],
    'Supabase: agendamentos da cliente': daCliente,
    'Supabase: equipe': [semEquipe ? { code: 'PGRST', message: 'erro' } : { profissionais: equipe, da_cliente: dela }],
    'Google: horários ocupados': [],
  };
  const $ = (nome) => { if (!dados[nome]) throw new Error('nó sem dado: ' + nome); return no(dados[nome]); };
  return new Function('$', 'DateTime', '$input', codigo('Calcular'))($, DateTime, no([]))[0].json;
};
const oferta = (r) => (/OFEREÇA À CLIENTE SÓ ESTES 2 HORÁRIOS: (.*?)\. Não mande/.exec(r.resposta) || [])[1] || '';
const consultar = (extra, dados) => rodar({ acao: 'consultar', data: DIA.toISODate(), duracao_minutos: 150, ...extra }, dados);
const criar = (h, extra, dados) => rodar({ acao: 'criar', data_hora_inicio: isoH(h), duracao_minutos: 150, nome: 'Ana', servico: 'Manicure', ...extra }, dados);

test('cliente nova: os 2 horários oferecidos são da preferida (Duda)', () => {
  const o = oferta(consultar());
  assert.match(o, /^8h com a Duda .* ou 12h com a Duda /);
  assert.doesNotMatch(o, /Caroline/);
});

test('cliente nova: a Duda sem horário de manhã, pediu manhã: vem a Caroline', () => {
  const o = oferta(consultar({ periodo: 'manhã' }, { ocupados: [ag(D, 8, 13)] }));
  assert.match(o, /com a Caroline/);
  assert.doesNotMatch(o, /Duda/);
});

test('cliente nova: a Duda só tem a tarde e ela não disse período: oferece a tarde da Duda', () => {
  const o = oferta(consultar({}, { ocupados: [ag(D, 8, 13)] }));
  assert.match(o, /^13h com a Duda/);
  assert.doesNotMatch(o, /Caroline/);
});

test('cliente nova: a Duda com o dia cheio: oferece a Caroline no mesmo dia', () => {
  const r = consultar({}, { ocupados: [ag(D, 8, 18)] });
  assert.match(oferta(r), /^8h com a Caroline/);
  assert.doesNotMatch(r.resposta, /Próximo dia com vaga/);
});

test('cliente da Caroline continua com a Caroline', () => {
  const o = oferta(consultar({}, { dela: C }));
  assert.match(o, /^8h com a Caroline/);
  assert.doesNotMatch(o, /Duda/);
  assert.equal(criar(9, {}, { dela: C }).profissional_id, C);
});

test('cliente da Caroline: a Caroline cheia, oferece a Duda e o próximo dia da Caroline', () => {
  assert.match(oferta(consultar({}, { dela: C, ocupados: [ag(C, 8, 18)] })), /^8h com a Duda .* ou, com a Caroline, /);
});

test('cliente pede a Caroline pelo nome: só ela, e avisa quando a Duda tem o horário', () => {
  assert.doesNotMatch(oferta(consultar({ profissional: 'Carol' })), /Duda/);
  const r = rodar({ acao: 'consultar', data: isoH(9), duracao_minutos: 150, profissional: 'a Caroline' }, { ocupados: [ag(C, 8, 11)] });
  assert.match(r.resposta, /^INDISPONÍVEL: .*a Caroline já tem cliente nesse horário, MAS a Duda está livre nele/);
  const c = criar(9, { profissional: 'Caroline' }, { ocupados: [ag(C, 8, 11)] });
  assert.equal(c.ok, false);
  assert.match(c.resposta, /^NÃO AGENDADO: a Caroline já tem cliente nesse horário, mas a Duda está livre nele/);
});

test('apelido do cadastro: "Eduarda" acha a Duda', () => {
  assert.equal(criar(9, { profissional: 'Eduarda' }, { dela: C }).profissional_id, D);
});

test('horário exato que só a Caroline tem: livre com a Caroline', () => {
  const r = rodar({ acao: 'consultar', data: isoH(9), duracao_minutos: 150 }, { ocupados: [ag(D, 8, 12)] });
  assert.match(r.resposta, /^LIVRE: .* com a Caroline está disponível/);
});

test('criar: cliente nova com as duas livres fica com a Duda; com a Duda ocupada, com a Caroline', () => {
  const a = criar(9);
  assert.equal(a.profissional_id, D);
  assert.match(a.quando, /com a Duda$/);
  assert.equal(criar(9, {}, { ocupados: [ag(D, 8, 12)] }).profissional_id, C);
  assert.equal(criar(9, {}, { ocupados: [ag(D, 8, 12), ag(C, 9, 10)] }).ok, false);
});

test('horário sem profissional é da dona (a primeira do cadastro)', () => {
  assert.equal(criar(9, { profissional: 'Caroline' }, { ocupados: [ag(null, 9, 10)] }).ok, false);
  assert.equal(criar(9, {}, { ocupados: [ag(null, 9, 10)] }).profissional_id, D);
});

test('falta libera o horário', () => {
  assert.equal(criar(9, {}, { ocupados: [ag(D, 8, 12, { status: 'faltou' })] }).profissional_id, D);
});

test('hora bloqueada no app fecha para todas', () => {
  const config = { config: { ...CONFIG.config, bloqueios_horario: [{ dia: DIA.toISODate(), inicio: '08:00', fim: '12:00' }] } };
  assert.equal(criar(9, {}, { config }).ok, false);
  assert.match(oferta(consultar({}, { config })), /^12h com a Duda/);
});

test('remarcar: fica com a profissional do horário atual, mesmo com outra preferida', () => {
  const dela = { id: 'a1', ...ag(C, 9, 11, { observacoes: '', servicos: { nome: 'Manicure' } }) };
  const r = rodar({ acao: 'remarcar', data_hora_nova: isoH(14) }, { ocupados: [ag(C, 9, 11)], daCliente: [dela], dela: C });
  assert.equal(r.ok, true);
  assert.equal(r.profissional_id, C);
  assert.match(r.quando, /com a Caroline$/);
});

test('remarcar: a dela ocupada no horário novo passa para a outra; as duas ocupadas, não remarca', () => {
  const dela = { id: 'a1', ...ag(C, 9, 11, { observacoes: '', servicos: { nome: 'Manicure' } }) };
  const r = rodar({ acao: 'remarcar', data_hora_nova: isoH(14) }, { ocupados: [ag(C, 9, 11), ag(C, 14, 16)], daCliente: [dela], dela: C });
  assert.equal(r.profissional_id, D);
  const n = rodar({ acao: 'remarcar', data_hora_nova: isoH(14) }, { ocupados: [ag(C, 9, 11), ag(C, 14, 16), ag(D, 13, 15)], daCliente: [dela], dela: C });
  assert.equal(n.ok, false);
});

test('remarcar para cima do próprio horário: o horário dela não conta como ocupado', () => {
  const dela = { id: 'a1', ...ag(D, 9, 11, { observacoes: '', servicos: { nome: 'Manicure' } }) };
  const r = rodar({ acao: 'remarcar', data_hora_nova: isoH(10) }, { ocupados: [ag(D, 9, 11)], daCliente: [dela], dela: D });
  assert.equal(r.profissional_id, D);
});

test('listar: cada horário diz com quem é', () => {
  const itens = [{ id: 'a1', ...ag(D, 9, 11, { servicos: { nome: 'Manicure' } }) }, { id: 'a2', ...ag(null, 14, 16, { servicos: { nome: 'Pedicure' } }) }];
  const r = rodar({ acao: 'listar' }, { daCliente: itens });
  assert.match(r.resposta, /Manicure com a Duda/);
  assert.match(r.resposta, /Pedicure com a Caroline/);
});

test('sem preferência no cadastro (todas 0): diz as duas e grava com a primeira livre', () => {
  const equipe = [CAROL, { ...DUDA, preferencia: 0 }];
  assert.match(oferta(consultar({}, { equipe })), /^8h com a Caroline ou a Duda /);
  assert.equal(criar(9, {}, { equipe }).profissional_id, C);
  assert.equal(criar(9, {}, { equipe, ocupados: [ag(C, 9, 10)] }).profissional_id, D);
});

test('três profissionais: a ordem segue a preferência e o quadro só fecha com as três ocupadas', () => {
  const equipe = [CAROL, DUDA, { ...BIA, preferencia: 2 }];
  assert.match(oferta(consultar({}, { equipe })), /^8h com a Bia/);
  assert.equal(criar(9, {}, { equipe, ocupados: [ag(B, 8, 12)] }).profissional_id, D);
  assert.equal(criar(9, {}, { equipe, ocupados: [ag(B, 8, 12), ag(D, 8, 12)] }).profissional_id, C);
  const r = consultar({}, { equipe, ocupados: [ag(B, 8, 10), ag(D, 8, 10), ag(C, 8, 9)] });
  assert.match(r.resposta, /das 8h às 9h já tem cliente marcada/);
  assert.doesNotMatch(r.resposta, /das 8h às 10h já tem cliente marcada/);
});

test('loja de uma profissional só: tudo com ela', () => {
  const equipe = [CAROL];
  assert.match(oferta(consultar({}, { equipe })), /^8h com a Caroline/);
  assert.equal(criar(9, {}, { equipe }).profissional_id, C);
  assert.equal(criar(9, {}, { equipe, ocupados: [ag(null, 9, 10)] }).ok, false);
});

test('profissional que não está mais na equipe: o horário dela conta para a dona e a cliente não fica presa a ela', () => {
  assert.equal(criar(9, { profissional: 'Caroline' }, { ocupados: [ag(B, 9, 10)] }).ok, false);
  assert.equal(criar(9, {}, { dela: B }).profissional_id, D);
});

test('sem a equipe (banco fora): não oferece nem marca; listar continua', () => {
  assert.match(consultar({}, { semEquipe: true }).resposta, /fora do ar/);
  assert.equal(criar(9, {}, { semEquipe: true }).ok, false);
  const r = rodar({ acao: 'listar' }, { semEquipe: true, daCliente: [{ id: 'a1', ...ag(D, 9, 11, { servicos: { nome: 'Manicure' } }) }] });
  assert.equal(r.ok, true);
});

test('jeitos de chamar: Carolina, Carolzinha e Dudinha acham a profissional certa', () => {
  for (const nome of ['Carolina', 'a Carolzinha', 'CAROL']) assert.equal(criar(9, { profissional: nome }).profissional_id, C, nome);
  for (const nome of ['Dudinha', 'com a Duda', 'Eduarda']) assert.equal(criar(9, { profissional: nome }, { dela: C }).profissional_id, D, nome);
});

test('veio mais de um nome ("Caroline ou a Duda"): ela não escolheu, vale a ordem de sempre', () => {
  assert.equal(criar(9, { profissional: 'Caroline ou a Duda' }).profissional_id, D);
  assert.equal(criar(9, { profissional: 'Caroline ou a Duda' }, { dela: C }).profissional_id, C);
  assert.equal(criar(9, { profissional: 'Caroline ou a Duda' }, { ocupados: [ag(C, 8, 12)] }).profissional_id, D);
});

test('a preferida com um horário só no dia: ele e mais um da outra', () => {
  const o = oferta(consultar({}, { ocupados: [ag(D, 8, 15), { ...ag(D, 15, 16), fim: hora(15, 30).toUTC().toISO() }] }));
  assert.match(o, /^8h com a Caroline .* ou 15h30 com a Duda /);
});

test('nome que é começo de outro: "Anabela" não é a Ana', () => {
  const A = { id: C, nome: 'Ana', preferencia: 0, apelidos: [] }, AB = { id: D, nome: 'Anabela Souza', preferencia: 0, apelidos: [] };
  assert.equal(criar(9, { profissional: 'a Anabela' }, { equipe: [A, AB] }).profissional_id, D);
  assert.equal(criar(9, { profissional: 'Ana' }, { equipe: [A, AB] }).profissional_id, C);
});

test('duas com o mesmo primeiro nome: saem com dois nomes e o pedido acha a certa', () => {
  const equipe = [{ id: C, nome: 'Érica Lima', preferencia: 0, apelidos: [] }, { id: D, nome: 'Ana Paula', preferencia: 1, apelidos: ['paulinha'] }, { id: B, nome: 'Ana Clara', preferencia: 0, apelidos: [] }];
  const c = criar(9, { profissional: 'Ana Clara' }, { equipe });
  assert.equal(c.profissional_id, B);
  assert.match(c.quando, /com a Ana Clara$/);
  assert.equal(criar(9, { profissional: 'a Clara' }, { equipe }).profissional_id, B);
  assert.equal(criar(9, { profissional: 'Paulinha' }, { equipe }).profissional_id, D);
  assert.match(oferta(consultar({}, { equipe })), /^8h com a Ana Paula /);
  // só "Ana": não dá para saber qual, vale a ordem
  assert.equal(criar(9, { profissional: 'Ana' }, { equipe }).profissional_id, D);
});

test('"Karol" e "Karoline" acham a Caroline pelo apelido', () => {
  for (const nome of ['Karol', 'Karoline']) assert.equal(criar(9, { profissional: nome }).profissional_id, C, nome);
});

test('remarcar para a hora de outro horário dela: não fica com dois na mesma hora', () => {
  const a1 = { id: 'a1', ...ag(D, 9, 11, { observacoes: '', servicos: { nome: 'Manicure' } }) }, a2 = { id: 'a2', ...ag(C, 14, 16, { observacoes: '', servicos: { nome: 'Pedicure' } }) };
  const r = rodar({ acao: 'remarcar', data_hora_inicio: isoH(9), data_hora_nova: isoH(14) }, { ocupados: [ag(D, 9, 11), ag(C, 14, 16)], daCliente: [a1, a2], dela: C });
  assert.equal(r.ok, false);
  assert.match(r.resposta, /^NÃO REMARCADO: nesse horário ela já tem outro horário dela .Pedicure/);
});

test('remarcar pedindo uma profissional ocupada: avisa que a outra está livre', () => {
  const a1 = { id: 'a1', ...ag(D, 9, 11, { observacoes: '', servicos: { nome: 'Manicure' } }) };
  const r = rodar({ acao: 'remarcar', data_hora_nova: isoH(14), profissional: 'Caroline' }, { ocupados: [ag(D, 9, 11), ag(C, 13, 16)], daCliente: [a1], dela: D });
  assert.equal(r.ok, false);
  assert.match(r.resposta, /^NÃO REMARCADO: a Caroline já tem cliente nesse horário, mas a Duda está livre nele/);
});

test('pediu a Duda e ela está cheia no dia: diz que a Caroline tem horário e mostra o próximo dia da Duda', () => {
  const r = consultar({ profissional: 'Duda' }, { ocupados: [ag(D, 8, 18)] });
  assert.match(r.resposta, /Isso vale para a Duda, que ela pediu. Nesse dia a Caroline tem horário .ex.: 8h,/);
  assert.match(r.resposta, /Próximo dia com vaga com a Duda: /);
  // sem pedido de nome, o texto é o de sempre
  assert.match(consultar({}, { ocupados: [ag(D, 8, 18), ag(C, 8, 18)] }).resposta, /Próximo dia com vaga: /);
});

test('cliente da Duda pede um horário que só a Caroline tem: a consulta avisa e traz os horários da Duda', () => {
  const r = rodar({ acao: 'consultar', data: isoH(9), duracao_minutos: 150 }, { dela: D, ocupados: [ag(D, 8, 12)] });
  assert.match(r.resposta, /^LIVRE: .* com a Caroline está disponível/);
  assert.match(r.resposta, /ATENÇÃO: esta cliente é atendida pela Duda, e a Duda não tem o horário acima/);
  assert.match(r.resposta, /com a Duda, .* às 12:00 \(data_hora_inicio: /);
});

test('cliente da Duda e a Duda cheia no dia: oferece a Caroline, avisa e mostra o próximo dia da Duda', () => {
  const r = consultar({}, { dela: D, ocupados: [ag(D, 8, 18)] });
  assert.match(oferta(r), /^8h com a Caroline .* ou, com a Duda, .*às 08:00 .*Esta cliente é atendida pela Duda, que não tem horário no que ela pediu/);
  // uma ordem só: o aviso não aparece de novo no fim da resposta
  assert.equal(r.resposta.split('atendida pela Duda').length - 1, 1);
});

test('sem aviso quando a profissional dela tem o horário, quando ela pediu outra pelo nome e para cliente nova', () => {
  assert.doesNotMatch(consultar({}, { dela: D }).resposta, /esta cliente é atendida/i);
  assert.doesNotMatch(rodar({ acao: 'consultar', data: isoH(9), duracao_minutos: 150 }, { dela: D }).resposta, /esta cliente é atendida/i);
  assert.doesNotMatch(consultar({ profissional: 'Caroline' }, { dela: D, ocupados: [ag(D, 8, 18)] }).resposta, /esta cliente é atendida/i);
  assert.doesNotMatch(consultar({}, { ocupados: [ag(D, 8, 18)] }).resposta, /esta cliente é atendida/i);
  // a profissional dela só tem a tarde e a cliente pediu a manhã: um da outra de manhã e o da dela à tarde
  assert.match(oferta(consultar({ periodo: 'manhã' }, { dela: D, ocupados: [ag(D, 8, 13)] })), /^8h com a Caroline .* ou, com a Duda, .*às 13:00/);
});

test('cliente da Caroline com a Caroline cheia: mesmo aviso, com o nome dela', () => {
  assert.match(consultar({}, { dela: C, ocupados: [ag(C, 8, 18)] }).resposta, /Esta cliente é atendida pela Caroline/);
});

// 26/11 (supabase/083): "alongamentos para mim, a Eduarda tem pouca experiência ainda em alongamentos"
const CAROL_AL = { ...CAROL, servicos_primeiro: ['alongamento'] };
const EQ_AL = { equipe: [CAROL_AL, DUDA] };

test('serviço da profissional: alongamento oferecido primeiro com a Caroline; gel continua com a Duda', () => {
  const al = oferta(consultar({ servico: 'Manutenção de alongamento' }, EQ_AL));
  assert.match(al, /com a Caroline/);
  assert.doesNotMatch(al, /Duda/);
  assert.match(oferta(consultar({ servico: 'Alongamento molde F1 – aplicação' }, EQ_AL)), /^8h com a Caroline/);
  const gel = oferta(consultar({ servico: 'Esmaltação em gel' }, EQ_AL));
  assert.match(gel, /com a Duda/);
  assert.doesNotMatch(gel, /Caroline/);
  // sem serviço na consulta: como antes (a preferida)
  assert.doesNotMatch(oferta(consultar({}, EQ_AL)), /Caroline/);
});

test('serviço da profissional: vale também para cliente da Duda, sem o aviso de "atendida pela Duda"', () => {
  const r = consultar({ servico: 'manutenção de alongamento' }, { ...EQ_AL, dela: D });
  assert.match(oferta(r), /com a Caroline/);
  assert.doesNotMatch(r.resposta, /atendida pela Duda/);
});

test('serviço da profissional: a Caroline cheia no dia, a Duda aparece', () => {
  assert.match(oferta(consultar({ servico: 'Manutenção de alongamento' }, { ...EQ_AL, ocupados: [ag(C, 8, 18)] })), /com a Duda/);
});

test('serviço da profissional: criar alongamento com as duas livres fica com a Caroline; pedida pelo nome manda', () => {
  assert.strictEqual(criar(9, { servico: 'Manutenção de alongamento' }, EQ_AL).profissional_id, C);
  assert.strictEqual(criar(9, { servico: 'Manicure' }, EQ_AL).profissional_id, D);
  assert.strictEqual(criar(9, { servico: 'Manutenção de alongamento', profissional: 'Duda' }, EQ_AL).profissional_id, D);
});

test('a consulta da IA leva o serviço', () => {
  const ia = require('../lojas/carol/workflow-demo-salao.json').nodes.find((n) => n.name === 'consultar_horarios_livres').parameters.workflowInputs;
  assert.match(ia.value.servico, /\$fromAI\('servico'/);
  assert.strictEqual(ia.schema.find((s) => s.id === 'servico').removed, false);
  assert.match(wf.nodes.find((n) => n.name === 'Supabase: equipe').parameters.url, /n8n_equipe_da_agenda_v2$/);
});

test('serviço da profissional: a Caroline cheia, a IA diz que alongamento é com ela e mostra o próximo dia dela', () => {
  for (const dela of [null, D, C]) {
    const r = consultar({ servico: 'Manutenção de alongamento' }, { ...EQ_AL, dela, ocupados: [ag(C, 8, 18)] });
    assert.match(oferta(r) || r.resposta, /com a Duda/);
    assert.match(r.resposta, /O serviço que esta cliente quer é feito pela Caroline/);
    assert.doesNotMatch(r.resposta, /atendida pela/);
  }
});

// 27/11 (supabase/084): "a Duda precisa ter o mesmo controle que a Caroline sobre a agenda dela"
const KDIA = ['', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab', 'dom'][DIA.weekday];
const comRegras = (extra) => ({ config: { ...CONFIG.config, ...extra } });
const DA_CAROL = { profissional_id: C, profissional: 'Caroline' }, DA_DUDA = { profissional_id: D, profissional: 'Duda' };

test('084: regra da Caroline (antes das 11h) não fecha a manhã da Duda; com a Caroline pedida, vale', () => {
  const config = comRegras({ ia_horas: [{ dias: [KDIA], de: '00:00', ate: '11:00', ...DA_CAROL }] });
  assert.match(oferta(consultar({}, { config })), /^8h com a Duda/);
  const carol = oferta(consultar({ profissional: 'Caroline' }, { config }));
  assert.doesNotMatch(carol, /^8h|^9h|^10h/);
  assert.match(consultar({ data: isoH(9), profissional: 'Caroline' }, { config }).resposta, /regra da dona \(só da Caroline/);
  assert.match(consultar({ data: isoH(9) }, { config }).resposta, /^LIVRE: .* com a Duda/);
});

test('084: "evita" da Duda (8h30): a IA não oferece 8h30 com ela, mas a cliente que pede 8h30 consegue', () => {
  const config = comRegras({ ia_horas: [{ dias: [], de: '08:30', ate: '09:00', tipo: 'evita', ...DA_DUDA }] });
  // a Duda com algo até 8h30: sem a regra a IA ofereceria 8h30 com ela
  const ocupados = [ag(D, 6, 8)];
  const sem = oferta(consultar({}, { ocupados: [{ ...ocupados[0], fim: hora(8, 30).toUTC().toISO() }] }));
  assert.match(sem, /^8h30 com a Duda/);
  const com = oferta(consultar({}, { config, ocupados: [{ ...ocupados[0], fim: hora(8, 30).toUTC().toISO() }] }));
  assert.doesNotMatch(com, /8h30 com a Duda/);
  // pedido exato de 8h30: livre com a Duda, e cria com ela
  assert.match(consultar({ data: isoH(8, 30) }, { config, ocupados: [{ ...ocupados[0], fim: hora(8, 30).toUTC().toISO() }] }).resposta, /^LIVRE: .* com a Duda/);
  assert.strictEqual(criar(8, { data_hora_inicio: isoH(8, 30), profissional: 'Duda' }, { config, ocupados: [{ ...ocupados[0], fim: hora(8, 30).toUTC().toISO() }] }).profissional_id, D);
});

test('084: regra do studio fecha as duas; o "abre" da Duda reabre só para ela', () => {
  const studio = { dias: [], de: '00:00', ate: '10:00' };
  const fecha = comRegras({ ia_horas: [studio] });
  assert.doesNotMatch(oferta(consultar({}, { config: fecha })), /^8h|^9h/);
  const abre = comRegras({ ia_horas: [studio, { dias: [], de: '08:00', ate: '10:00', tipo: 'abre', ...DA_DUDA }] });
  assert.match(oferta(consultar({}, { config: abre })), /^8h com a Duda/);
  assert.doesNotMatch(oferta(consultar({ profissional: 'Caroline' }, { config: abre })), /^8h|^9h/);
});

test('084: período por profissional: "tarde primeiro" da Caroline não muda a oferta da Duda', () => {
  const config = comRegras({ ia_periodo: {}, ia_periodo_prof: { [C]: { [KDIA]: { primeiro: 'tarde', estrito: false } } } });
  assert.match(oferta(consultar({}, { config })), /^8h com a Duda/);
  const carol = oferta(consultar({ profissional: 'Caroline' }, { config }));
  assert.match(carol, /^1[2-7]h/);
  // o da Duda ganha do studio
  const duda = comRegras({ ia_periodo: { [KDIA]: { primeiro: 'tarde', estrito: true } }, ia_periodo_prof: { [D]: { [KDIA]: { primeiro: 'manha', estrito: false } } } });
  assert.match(oferta(consultar({}, { config: duda })), /^8h com a Duda/);
});

test('084: as regras do dia para a IA dizem de quem são e o "evita" vale se a cliente pedir', () => {
  const config = comRegras({ ia_horas: [{ dias: [KDIA], de: '00:00', ate: '11:00', ...DA_CAROL }, { dias: [], de: '08:30', ate: '09:00', tipo: 'evita', ...DA_DUDA }] });
  const r = consultar({}, { config }).resposta;
  assert.match(r, /só da Caroline, .*não começa horário antes das 11:00/);
  assert.match(r, /só da Duda, todos os dias: não oferece começo de horário \(se a cliente pedir esse horário exato, confira e pode\)/);
  assert.doesNotMatch(r, /nem se a cliente insistir/);
});

test('084: remarcar respeita a regra de quem fica com o horário (a da Caroline não passa porque a Duda podia)', () => {
  const config = comRegras({ ia_horas: [{ dias: [KDIA], de: '00:00', ate: '11:00', ...DA_CAROL }] });
  const dela = { id: 'a1', ...ag(C, 14, 16, { observacoes: '', servicos: { nome: 'Manicure' } }) };
  const r = rodar({ acao: 'remarcar', data_hora_nova: isoH(9) }, { config, ocupados: [ag(C, 14, 16)], daCliente: [dela], dela: C });
  // a Caroline não pode às 9h: o horário passa para a Duda, que pode (ou diz a regra se a Caroline foi pedida)
  assert.equal(r.profissional_id, D);
  const pedida = rodar({ acao: 'remarcar', data_hora_nova: isoH(9), profissional: 'Caroline' }, { config, ocupados: [ag(C, 14, 16)], daCliente: [dela], dela: C });
  assert.match(pedida.resposta, /^NÃO REMARCADO: o novo horário é regra da dona \(só da Caroline/);
});

// 27/11 (grade-de-horarios.js): "meu primeiro horário é 8h, depois 10h, 13h, 15h, 17h e 18h30; em dezembro até 22h"
const ATE_2030 = { seg: '08:00-20:30', ter: '08:00-20:30', qua: '08:00-20:30', qui: '08:00-20:30', sex: '08:00-20:30', sab: '08:00-20:30', dom: '08:00-20:30' };
const GRADE_C = { [C]: [{ dias: [], inicios: ['08:00', '10:00', '13:00', '15:00', '17:00', '18:30'] }] };
const comGrade = (extra = {}) => ({ config: { config: { ...CONFIG.config, horario_funcionamento: ATE_2030, ia_grade_prof: GRADE_C, loja: { almoco_flexivel: { inicio: '12:00', fim: '13:00' } }, ...extra } } });

test('grade: a IA oferece à Caroline só os começos dela (8h, 10h, 13h...)', () => {
  const o = oferta(consultar({ profissional: 'Caroline' }, comGrade()));
  assert.match(o, /^8h com a Caroline .* ou 13h com a Caroline/);
  // com a Caroline das 8h às 10h, o próximo é 10h (antes, o bloco de 2h30 só deixava 10h30)
  const r = oferta(consultar({ profissional: 'Caroline', periodo: 'manhã', duracao_minutos: 90 }, { ...comGrade(), ocupados: [ag(C, 8, 10)] }));
  // serviço que não termina antes do almoço (12h) não cabe às 10h
  assert.doesNotMatch(oferta(consultar({ profissional: 'Caroline', periodo: 'manhã', duracao_minutos: 150 }, { ...comGrade(), ocupados: [ag(C, 8, 10)] })), /^10h/);
  assert.match(r, /^10h com a Caroline/);
  // a Duda não tem grade: segue como antes
  assert.match(oferta(consultar({}, comGrade())), /^8h com a Duda/);
});

test('grade: o horário que começa na grade ocupa até o próximo começo (ou o almoço), nunca menos que o serviço', () => {
  const fimDe = (h, m, dur) => { const r = criar(h, { data_hora_inicio: isoH(h, m), profissional: 'Caroline', duracao_minutos: dur }, comGrade()); return r.evento ? DateTime.fromISO(r.evento.end.dateTime).setZone(TZ).toFormat('HH:mm') : JSON.stringify(r).slice(0, 200); };
  assert.strictEqual(fimDe(8, 0, 60), '10:00');
  assert.strictEqual(fimDe(10, 0, 60), '12:00');
  assert.strictEqual(fimDe(17, 0, 60), '18:30');
  assert.strictEqual(fimDe(18, 30, 105), '20:30'); // o último vai até o fim do expediente
  // fora da grade (a cliente pediu): o bloco de sempre
  assert.strictEqual(fimDe(9, 0, 60), '11:30');
});

test('grade: a cliente que pede um horário fora da grade consegue; 18h no fim do dia cabe (caso Antonia)', () => {
  assert.match(consultar({ data: isoH(18), profissional: 'Caroline' }, comGrade()).resposta, /^LIVRE: .* com a Caroline/);
  assert.match(consultar({ data: isoH(18, 30), profissional: 'Caroline', duracao_minutos: 90 }, comGrade()).resposta, /^LIVRE: .* com a Caroline/);
});

test('horário por período: em dezembro o expediente vai até as 22h (só estica)', () => {
  const d = DIA.toISODate();
  const dez = comGrade({ horario_periodos: [{ de_dia: d, ate_dia: d, fecha: '22:00' }], ia_grade_prof: { [C]: [{ inicios: ['08:00', '10:00', '13:00', '15:00', '17:00', '18:30', '20:00'] }] } });
  assert.match(consultar({ data: isoH(20), profissional: 'Caroline', duracao_minutos: 90 }, dez).resposta, /^LIVRE: .* com a Caroline/);
  assert.doesNotMatch(consultar({ data: isoH(20), profissional: 'Caroline', duracao_minutos: 90 }, comGrade()).resposta, /^LIVRE/);
});

test('29/11: a regra "último horário 18h30" da Caroline com data não derruba o 20h de dezembro; sem data derrubava', () => {
  const d = DIA.toISODate();
  const base = { horario_periodos: [{ de_dia: d, ate_dia: d, fecha: '22:00' }], ia_grade_prof: { [C]: [{ inicios: ['08:00', '10:00', '13:00', '15:00', '17:00', '18:30', '20:00'] }] } };
  const regra = (datas) => ({ de: '19:00', ate: '24:00', dias: [], fala: 'O último horário de atendimento é às 18:30.', profissional: 'Caroline', profissional_id: C, ...datas });
  const as20 = (ia_horas) => consultar({ data: isoH(20), profissional: 'Caroline', duracao_minutos: 90 }, comGrade({ ...base, ia_horas })).resposta;
  // como ficou no banco: uma até a véspera de dezembro, outra a partir de janeiro
  assert.match(as20([regra({ de_dia: null, ate_dia: DIA.minus({ days: 1 }).toISODate() }), regra({ de_dia: DIA.plus({ days: 31 }).toISODate(), ate_dia: null })]), /^LIVRE: .* com a Caroline/);
  // como estava (sem data): o 20h não saía
  assert.doesNotMatch(as20([regra({ de_dia: null, ate_dia: null })]), /^LIVRE/);
});


test('grade: cliente nova com a Duda cheia vai para a Caroline com o tempo da grade dela (8h até 10h)', () => {
  const cheia = { ...comGrade(), ocupados: [ag(D, 8, 20)] };
  const fim = (h) => { const r = criar(h, { duracao_minutos: 60 }, cheia); return r.evento ? DateTime.fromISO(r.evento.end.dateTime).setZone(TZ).toFormat('HH:mm') + ' ' + (r.profissional_id === C ? 'C' : 'D') : JSON.stringify(r).slice(0, 120); };
  assert.strictEqual(fim(8), '10:00 C');
  assert.strictEqual(fim(10), '12:00 C');
  assert.match(oferta(consultar({ duracao_minutos: 60, periodo: 'manhã' }, { ...cheia, ocupados: [ag(D, 8, 20), ag(C, 8, 10)] })), /^10h com a Caroline/);
});

test('grade: lista de começos malformada é ignorada (a Caroline segue com oferta)', () => {
  const ruim = { config: { config: { ...comGrade().config.config, ia_grade_prof: { [C]: [{ inicios: ['xx'] }] } } } };
  assert.match(oferta(consultar({ profissional: 'Caroline' }, ruim)), /com a Caroline/);
});


test('grade: com o expediente até 20h30, a Duda (regra só dela a partir das 16h) segue até as 18h; a noite é da Caroline', () => {
  const cfg = comGrade({ ia_horas: [{ dias: [], de: '16:00', ate: '24:00', profissional_id: D, profissional: 'Duda' }] });
  assert.doesNotMatch(consultar({ data: isoH(16), profissional: 'Duda' }, cfg).resposta, /^LIVRE/);
  assert.match(consultar({ data: isoH(15, 30), profissional: 'Duda' }, cfg).resposta, /^LIVRE: .* com a Duda/);
  assert.match(consultar({ data: isoH(17), duracao_minutos: 60 }, cfg).resposta, /^LIVRE: .* com a Caroline/);
});
