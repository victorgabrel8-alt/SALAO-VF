// Consertos a partir das conversas da assistente da Caroline de 27 a 29/11/2026 (assistente-29-11.js, supabase/086).
// Roda o código gerado para a Caroline (lojas/carol/*.json). Rodar: node --test testes/
const test = require('node:test');
const assert = require('node:assert');

const A = require('../lojas/carol/workflow-assistente.json');
const F = require('../lojas/carol/workflow-assistente-ferramentas.json');
const IA = require('../lojas/carol/workflow-demo-salao.json');
const FALTAS = require('../lojas/carol/workflow-faltas.json');
const PAUSA = require('../lojas/carol/workflow-pausa-salao.json');
const achar = (wf, nome) => { const n = wf.nodes.find((x) => x.name === nome); if (!n) throw new Error('sem o nó ' + nome); return n; };
const itens = (lista) => ({ first: () => ({ json: lista[0] || {} }), all: () => lista.map((json) => ({ json })), item: { json: lista[0] || {} }, isExecuted: true });
let DateTime = null;
try { ({ DateTime } = require('luxon')); } catch (e) { /* sem o luxon */ }
// expressão do n8n ("={{ ... }}") avaliada com os dados dados
const expr = (e, $json, dados = {}) => new Function('$json', '$', 'return (' + String(e).replace(/^=\{\{/, '').replace(/\}\}$/, '') + ');')($json, (n) => itens(dados[n] || [{}]));

test('1. cancelar: a ferramenta leva a fala dela e usa a função que confere o dia', () => {
  const st = achar(A, 'status_atendimento').parameters.workflowInputs;
  assert.strictEqual(expr(st.value.fala, {}, { 'Juntar mensagens': [{ texto: 'Marca pra mim tira a poly da agenda' }] }), 'Marca pra mim tira a poly da agenda');
  assert.ok(st.schema.some((x) => x.id === 'fala'));
  const entrada = F.nodes.find((n) => /executeWorkflowTrigger/.test(n.type));
  assert.ok(entrada.parameters.workflowInputs.values.some((x) => x.name === 'fala'));
  const run = (e) => new Function('$input', '$', 'DateTime', achar(F, 'Montar chamada').parameters.jsCode)(itens([e]), () => itens([]), DateTime)[0].json;
  const base = { acao: 'status_atendimento', pedido_por: '5593991144926', agendamento_id: '11111111-1111-4111-8111-111111111111', cliente_nome: 'Poly', status: 'cancelado', fala: 'tira a poly da agenda' };
  const r = run({ ...base, pode_forcar: '' });
  assert.strictEqual(r.funcao, 'n8n_assistente_status_agendamento_v2');
  assert.strictEqual(r.args.p_fala, 'tira a poly da agenda');
  assert.strictEqual(r.args.p_visto, false);
  assert.strictEqual(run({ ...base, pode_forcar: 'cancel:ok' }).args.p_visto, true);
  assert.strictEqual(run({ ...base, pode_forcar: 'sim mes:17/12 cancel:ok' }).args.p_visto, true);
});

test('1. cancelar: depois que ela viu "NÃO CANCELEI" (30 min), o contexto libera', () => {
  const codigo = achar(A, 'Contexto').parameters.jsCode;
  assert.match(codigo, /const cancelVisto = lista\.some\(\(f\) => agora - f\.em < 30 \* 60e3 && \/NÃO CANCELEI\//);
  assert.match(codigo, /\(cancelVisto \? ' cancel:ok' : ''\)/);
});

test('1. "como você pediu" não sai para a cliente que não escreveu nada em 48 h', { skip: !DateTime }, () => {
  const envio = (mensagem, msgs) => {
    const dados = { 'Executar no banco': [{ data: JSON.stringify({ mensagem, telefone: '5554999246165' }) }], 'Envio: conversa da cliente': msgs, 'Envio: horários da cliente': [] };
    return new Function('$', 'DateTime', '$input', achar(F, 'Envio: conferir').parameters.jsCode)((n) => itens(dados[n] || []), DateTime, itens([{}]))[0].json;
  };
  const velha = [{ direcao: 'entrada', conteudo: 'oi', criado_em: DateTime.now().minus({ days: 4 }).toISO() }];
  const nova = [{ direcao: 'entrada', conteudo: 'pode cancelar o meu horário', criado_em: DateTime.now().minus({ hours: 3 }).toISO() }];
  const txt = 'Oi Poly boa noite. Os horários do dia 04/12 e 23/12 foram cancelados como você pediu.';
  assert.match(envio(txt, velha).bloqueio, /a cliente pediu, mas ela não escreveu nada nas últimas 24 horas/);
  assert.doesNotMatch(String(envio(txt, nova).bloqueio), /a cliente pediu, mas/);
  assert.doesNotMatch(String(envio('Oi Poly boa noite. O horário do dia 05/12 não ficou disponível.', velha).bloqueio), /a cliente pediu, mas/);
});

test('2. resposta de uma cliente só (horário, encaixe, "pra ela") não vira resposta guardada', () => {
  const aprender = (pergunta, resposta, o) => {
    const dados = { 'Pedido: preparar': [{ pergunta, resposta }] };
    const gemini = { candidates: [{ content: { parts: [{ text: JSON.stringify(o) }] } }] };
    return new Function('$', '$input', achar(IA, 'Aprender: preparar').parameters.jsCode)((n) => itens(dados[n] || [{}]), itens([gemini]))[0].json;
  };
  // 27/11, Giuliane: virou resposta para todas
  assert.strictEqual(aprender('Pode deixar o horário das 18h fixo todo mês pra ela?', 'Pode sim deixar os horários fixo todos os meses às 18',
    { guardar: true, tem_preco: false, pergunta: 'Pode deixar o horário das 18h fixo todo mês?', resposta: 'Pode deixar fixo às 18.' }).guardar, false);
  assert.strictEqual(aprender('Pode fazer encaixe às 18h para manutenção e remoção?', 'Pode',
    { guardar: true, tem_preco: false, pergunta: 'Pode fazer encaixe para manutenção?', resposta: 'Pode.' }).guardar, false);
  // informação do studio continua sendo guardada
  assert.strictEqual(aprender('A esmaltação em gel já inclui fazer a cutícula?', 'Sim, todos os procedimentos incluem',
    { guardar: true, tem_preco: false, pergunta: 'A esmaltação em gel já inclui a cutícula?', resposta: 'Sim, todos os procedimentos incluem a cutilagem.' }).guardar, true);
  assert.strictEqual(aprender('Pode fazer manutenção em cima da fibra de outra profissional sem remover?', 'Pode sim',
    { guardar: true, tem_preco: false, pergunta: 'Pode fazer manutenção em cima da fibra de outra profissional sem remover?', resposta: 'Pode sim.' }).guardar, true);
});

test('3. a confirmação da véspera usa a função em que aviso velho sem resposta não segura', () => {
  assert.match(achar(FALTAS, 'Lembretes para mandar').parameters.url, /rpc\/n8n_lembretes_para_mandar_c2$/);
});

test('4. pendência resolvida sai da lista: IA pausada de vez ou "já resolvemos"', () => {
  const abertos = {
    'carol:pedido:AAA': JSON.stringify({ empresa: 'x', telefone: '5554999246165', nome: 'Poly', pergunta: 'Marco com a Duda?', num: 27 }),
    'carol:pedido:BBB': JSON.stringify({ empresa: 'x', telefone: '5566999993514', nome: 'Antonia Matias', pergunta: 'Você faz?', num: 24 }),
    'carol:pedido:contador': '19',
  };
  const fechar = (fala, passos = []) => new Function('$', achar(A, 'Pedidos respondidos').parameters.jsCode)((n) => itens(
    { 'Agente assistente': [{ intermediateSteps: passos }], 'Ler pedidos abertos': [abertos], 'Juntar mensagens': [{ texto: fala }] }[n] || [{}])).map((i) => i.json.chave);
  assert.deepStrictEqual(fechar('Da Poly já resolvemos dia 5/12'), ['carol:pedido:AAA']);
  assert.deepStrictEqual(fechar('#24 já resolvi com ela'), ['carol:pedido:BBB']);
  // falar da cliente sem dizer que resolveu não fecha nada
  assert.deepStrictEqual(fechar('E a Poly, respondeu?'), []);
  assert.deepStrictEqual(fechar('já resolvi o problema da luz'), []);
  // achados do testador: negação, nome que é outra palavra, e a segunda cliente depois do "mas"
  assert.deepStrictEqual(fechar('A da Poly ainda não foi resolvido, me lembra amanhã'), []);
  assert.deepStrictEqual(fechar('Já resolvi com a Poly, mas a Antonia ainda quero responder'), ['carol:pedido:AAA']);
  assert.deepStrictEqual(fechar('Já resolvi o esmalte antonia da Poly'), ['carol:pedido:AAA']);
  const pausou = [{ action: { tool: 'pausar_ia', toolInput: { cliente_id: 'c1', cliente_nome: 'Antônia', sempre: 'sim' } }, observation: JSON.stringify([{ resposta: 'OK: {"ia":"pausada"}' }]) }];
  assert.deepStrictEqual(fechar('Não responda mais a Antônia', pausou), ['carol:pedido:BBB']);
  // pausa de 12 h não fecha a pergunta
  const pausa12 = [{ action: { tool: 'pausar_ia', toolInput: { cliente_id: 'c1', cliente_nome: 'Antônia' } }, observation: JSON.stringify([{ resposta: 'OK: {"ia":"pausada"}' }]) }];
  assert.deepStrictEqual(fechar('pausa a Antônia', pausa12), []);
  // reativar não fecha; e pelo telefone (cliente vista na conversa) fecha só a dela
  const reativa = [{ action: { tool: 'pausar_ia', toolInput: { cliente_id: 'c1', cliente_nome: 'Antônia', sempre: 'sim', desfazer: 'sim' } }, observation: JSON.stringify([{ resposta: 'OK: {"ia":"atendendo"}' }]) }];
  assert.deepStrictEqual(fechar('volta a responder a Antônia', reativa), []);
  const viu = { action: { tool: 'buscar_cliente', toolInput: { busca: 'Antonia' } }, observation: JSON.stringify([{ resposta: 'OK: ' + JSON.stringify([{ cliente_id: 'c1', nome: 'Antonia Matias', telefone: '5566999993514' }]) }]) };
  assert.deepStrictEqual(fechar('Não responda mais a Antônia', [viu, pausou[0]]), ['carol:pedido:BBB']);
  const outra = { action: { tool: 'buscar_cliente', toolInput: { busca: 'Antonia' } }, observation: JSON.stringify([{ resposta: 'OK: ' + JSON.stringify([{ cliente_id: 'c1', nome: 'Antonia Souza', telefone: '5566999990000' }]) }]) };
  assert.deepStrictEqual(fechar('Não responda mais a Antônia', [outra, pausou[0]]), []);
});

test('5. só agradeceu: a assistente não responde; resposta de verdade passa', () => {
  const no = achar(A, 'Só agradeceu?');
  const e = no.parameters.conditions.conditions[0].leftValue;
  for (const t of ['Nada obrigada', 'Obrigada!', 'Muito obrigada', 'valeu', 'Obg 🙏']) assert.strictEqual(expr(e, { texto: t }), true, t);
  for (const t of ['Ss', 'Sim', 'N', 'Ok', 'Ok obrigada', 'Sim, obrigada!', 'Não, obrigada', 'Certo obrigada', '2 obrigada', 'Obrigada, e a Poly?', 'obrigada marca a Ana amanhã', '[áudio] obrigada', 'Ela mandou 2 mensagens seguidas (leia como um pedido só):\n[1] ok\n[2] obrigada'])
    assert.strictEqual(expr(e, { texto: t }), false, t);
  assert.deepStrictEqual(A.connections['Juntar mensagens'].main[0].map((x) => x.node), ['Só agradeceu?']);
  assert.deepStrictEqual(A.connections['Só agradeceu?'].main.map((r) => r.map((x) => x.node)), [['Trava: liberar'], ['Marcar como lida']]);
});

test('6. reclamação de cliente atendida pela Duda: o aviso vai também para a Duda', () => {
  const aviso = PAUSA.nodes.find((x) => /^Avisar a .* \(WhatsApp\)$/.test(x.name));
  assert.ok(PAUSA.connections[aviso.name].main[0].some((x) => x.node === 'Aviso: quem atendeu?'));
  assert.match(achar(PAUSA, 'Aviso: quem atendeu?').parameters.url, /status=in\.\(agendado,realizado\).*order=inicio\.desc&limit=1$/);
  const e = achar(PAUSA, 'Aviso: foi a Duda?').parameters.conditions.conditions[0].leftValue;
  assert.strictEqual(expr(e, { profissional_id: '195862b8-efdc-4087-a653-083fdf7e0c35' }), true);
  assert.strictEqual(expr(e, { profissional_id: 'bcc300c7-a83f-4c8c-81a7-0f50c65bf5dc' }), false);
  assert.strictEqual(expr(e, {}), false);
  assert.match(achar(PAUSA, 'Aviso: mandar à Duda').parameters.jsonBody, /number: '5566992617636', text: '🔔 '/);
  // roda antes da "Resposta": fica acima dela
  assert.ok(achar(PAUSA, 'Aviso: quem atendeu?').position[1] < achar(PAUSA, 'Resposta').position[1]);
});

test('7. a conversa da assistente é guardada no banco, sem segurar a resposta', () => {
  const g = achar(A, 'Guardar a conversa');
  assert.match(g.parameters.url, /rpc\/n8n_assistente_guardar_conversa$/);
  assert.strictEqual(g.onError, 'continueRegularOutput');
  assert.ok(A.connections['Conferir resposta'].main[0].some((x) => x.node === 'Guardar a conversa'));
  const corpo = JSON.parse(expr(g.parameters.jsonBody, {}, {
    'Extrair dados': [{ numero: '5593991144926' }], 'Juntar mensagens': [{ texto: '[áudio] marca a Ana amanhã às 8' }], 'Conferir resposta': [{ texto: '*Ana* marcada ✅' }],
    'Agente assistente': [{ intermediateSteps: [{ action: { tool: 'marcar_horario', toolInput: { nome: 'Ana' } }, observation: 'OK: feito' }] }] }));
  assert.strictEqual(corpo.p_ela, '[áudio] marca a Ana amanhã às 8');
  assert.strictEqual(corpo.p_resposta, '*Ana* marcada ✅');
  assert.strictEqual(corpo.p_ferramentas[0].t, 'marcar_horario');
});

// ---------- 8. baixas que acumulavam ----------
const resumoNoite = (semBaixa, amanha = []) => {
  const nos = { 'Resumo: agenda de amanhã': amanha, 'Resumo: config': [{ config: {} }], 'Resumo: ler Google': [{}], 'Resumo: sem baixa': semBaixa, 'Resumo: pedidos abertos': [{}] };
  const $ = (n) => itens(nos[n] || [{}]);
  return new Function('$', '$input', '$env', 'DateTime', achar(FALTAS, 'Resumo: montar').parameters.jsCode)($, itens([]), { ASSISTENTE_NUMEROS: '5593991144926' }, DateTime);
};

test('8. resumo da noite: a Caroline vê só as dela de hoje e de ontem; antigas viram uma linha; as da Duda não aparecem', { skip: !DateTime }, () => {
  const agora = DateTime.now().setZone('America/Cuiaba');
  const de = (dias, h, nome, prof) => ({ inicio: agora.startOf('day').minus({ days: dias }).set({ hour: h }).toISO(), clientes: { nome }, profissionais: { nome: prof } });
  const amanha = [{ inicio: agora.plus({ days: 1 }).set({ hour: 14, minute: 0 }).toISO(), fim: agora.plus({ days: 1 }).set({ hour: 16, minute: 0 }).toISO(), clientes: { nome: 'Gleide' }, servicos: { nome: 'Pedicure' } }];
  const t = resumoNoite([de(1, 7, 'Edinanda Instagran', 'Caroline'), de(1, 8, 'Patricia Grando', 'Duda'), de(2, 18, 'Juliana Stanghilin', 'Caroline'), de(5, 9, 'Fernanda Kelly', 'Caroline')], amanha)[0].json.texto;
  assert.match(t, /ontem 07:00 {2}Edinanda Instagran/);
  assert.doesNotMatch(t, /Patricia|Duda/);
  assert.doesNotMatch(t, /Juliana|Fernanda/);
  assert.match(t, /\+ 2 mais antigas sem baixa \(estão no app\)\./);
  assert.match(t, /Me fala quem veio e quem faltou \(ou "todas vieram"\) que eu dou baixa\./);
  assert.doesNotMatch(t, /Se alguma faltou/);
  // só baixa antiga ou só da Duda, sem cliente amanhã: nada sai para a Caroline
  assert.deepStrictEqual(resumoNoite([de(5, 9, 'Fernanda Kelly', 'Caroline'), de(0, 0, 'Andressa', 'Duda')]), []);
});

test('8. as baixas da Duda vão para a Duda, na hora do resumo; sem nada parado, nada sai', { skip: !DateTime }, () => {
  const agora = DateTime.now().setZone('America/Cuiaba');
  const montar = (lista) => new Function('$input', 'DateTime', achar(FALTAS, 'Baixas da Duda: montar').parameters.jsCode)(itens(lista), DateTime);
  assert.deepStrictEqual(montar([{}]), []);
  const r = montar([{ inicio: agora.startOf('day').minus({ days: 1 }).set({ hour: 13, minute: 30 }).toISO(), clientes: { nome: 'Andressa' } },
    { inicio: agora.startOf('day').set({ hour: 0, minute: 30 }).toISO(), clientes: { nome: 'Patricia Grando Silva' } }]);
  assert.strictEqual(r[0].json.tel, '5566992617636');
  assert.strictEqual(r[0].json.texto, ['🕒 *Duda, sem baixa:*', 'ontem 13:30  Andressa', 'hoje 00:30  Patricia Grando', 'Me fala quem veio e quem faltou (ou "todas vieram") que eu dou baixa.'].join('\n'));
  assert.ok(FALTAS.connections['Toda noite (resumo de amanhã)'].main[0].some((x) => x.node === 'Baixas da Duda: ler'));
  assert.match(achar(FALTAS, 'Baixas da Duda: ler').parameters.url, /profissional_id=eq\.195862b8-efdc-4087-a653-083fdf7e0c35&status=eq\.agendado/);
  assert.deepStrictEqual(FALTAS.connections['Baixas da Duda: mandar'].main[0].map((x) => x.node), ['Baixas da Duda: memória']);
});
