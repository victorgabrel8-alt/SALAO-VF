// Consertos a partir das conversas da assistente da Caroline de 26-27/11/2026 (pedido do Victor: "faz todos").
// Roda o código gerado para a Caroline (lojas/carol/*.json). Rodar: node --test testes/
const test = require('node:test');
const assert = require('node:assert');

const A = require('../lojas/carol/workflow-assistente.json');
const F = require('../lojas/carol/workflow-assistente-ferramentas.json');
const IA = require('../lojas/carol/workflow-demo-salao.json');
const AG = require('../lojas/carol/workflow-agenda-salao.json');
const achar = (wf, nome) => { const n = wf.nodes.find((x) => x.name === nome); if (!n) throw new Error('sem o nó ' + nome); return n; };
const itens = (lista) => ({ first: () => ({ json: lista[0] || {} }), all: () => lista.map((json) => ({ json })), item: { json: lista[0] || {} } });
let DateTime = null;
try { ({ DateTime } = require('luxon')); } catch (e) { /* sem o luxon */ }

test('1. sinal sempre: horário oferecido pelo salão não sai sem sinal, e a IA não diz que não precisa', () => {
  assert.match(achar(AG, 'Montar agendamento').parameters.jsCode, /ofertaDaDona = false; \/\/ sinal_sempre/);
  const ctx = achar(IA, 'Sobre esta cliente').parameters.jsCode;
  assert.match(ctx, /nunca diga que não precisa de sinal porque o studio ofereceu/);
  assert.doesNotMatch(ctx, /nem peça sinal por ele/);
  const p = require('fs').readFileSync(require('path').join(__dirname, '..', 'lojas', 'carol', 'prompt-assistente.txt'), 'utf8');
  assert.match(p, /- Sinal: todo horário novo tem sinal, também o que ela mandar oferecer ou reservar/);
  assert.doesNotMatch(p, /quem ela mandou chamar, oferecer ou reservar marca sem sinal/);
});

const conferir = (output, passos = [], lista = [], pedido = '') => {
  const dados = { 'Agente assistente': [{ output, intermediateSteps: passos }], Contexto: [{ lista }], 'Extrair dados': [{ numero: '5593991144926', texto: pedido }], 'Juntar mensagens': [{ texto: pedido }] };
  return new Function('$', 'DateTime', achar(A, 'Conferir resposta').parameters.jsCode)((n) => itens(dados[n] || [{}]), DateTime)[0].json;
};
const texto = (r) => String(r.texto || r.resposta || r.output || JSON.stringify(r));

test('3. "não respondo mais" sem pausar a IA não sai; promessa de que a IA avisa depois some', () => {
  assert.match(texto(conferir('Certo, não respondo mais a *Antonia Matias*.', [], [], 'Não responda mais Antônia')), /Ainda não pausei a IA para ela/);
  // ela não pediu para parar: frase parecida não é trocada (falsos positivos do testador)
  for (const t of ['Não respondo mais perguntas de preço sem a tabela.', 'A IA não responde mais a Ana porque ela pediu.'])
    assert.doesNotMatch(texto(conferir(t, [], [], 'Como está a Ana?')), /Ainda não pausei/, t);
  const pausou = [{ action: { tool: 'pausar_ia', toolInput: { cliente_id: 'x', sempre: 'sim' } }, observation: JSON.stringify([{ resposta: 'OK: {"ia":"pausada"}' }]) }];
  assert.doesNotMatch(texto(conferir('Certo, não respondo mais a *Antonia Matias* ✅', pausou, [], 'Não responda mais Antônia')), /Ainda não pausei/);
  const r = texto(conferir('Mandei o endereço ✅ Se ela chegar, a IA de atendimento manda na hora o recado de que você está a caminho.',
    [{ action: { tool: 'chamar_cliente', toolInput: {} }, observation: JSON.stringify([{ resposta: 'OK: mensagem enviada' }]) }]));
  assert.match(r, /^Mandei/);
  assert.doesNotMatch(r, /a IA de atendimento manda na hora/);
});

test('3. pausar_ia "de vez" pausa 30 dias (o máximo do banco)', () => {
  const run = (e) => new Function('$input', '$', 'DateTime', achar(F, 'Montar chamada').parameters.jsCode)(itens([e]), () => itens([]), DateTime)[0].json;
  assert.strictEqual(run({ acao: 'pausar_ia', pedido_por: '5593991144926', cliente_id: 'c1', sempre: 'sim' }).args.p_horas, 720);
  assert.strictEqual(run({ acao: 'pausar_ia', pedido_por: '5593991144926', cliente_id: 'c1' }).args.p_horas, null);
  const t = achar(A, 'pausar_ia');
  assert.match(t.parameters.workflowInputs.value.sempre, /\$fromAI\('sempre'/);
  assert.match(t.parameters.description, /de vez \(30 dias\)/);
});

test('4. desabafo não vira mensagem para a cliente', () => {
  const p = require('fs').readFileSync(require('path').join(__dirname, '..', 'lojas', 'carol', 'prompt-assistente.txt'), 'utf8');
  assert.match(p, /- Ela desabafou ou comemorou: nada vai para a cliente sem ela pedir\./);
});

test('6. "sistema de gel" passa na trava de tom; "nosso sistema" não', () => {
  const n = F.nodes.find((x) => /const robo = /.test(String(x.parameters?.jsCode || '')));
  const linha = n.parameters.jsCode.split('\n').find((x) => /const robo = /.test(x));
  const re = eval(linha.match(/const robo = (\/.*\/i)\.test/)[1]);
  assert.ok(!re.test('O top coat só funciona no sistema de gel'));
  assert.ok(re.test('Nosso sistema marcou seu horário'));
});

test('7. nome só com emoji: a escrita não usa como cumprimento e o agendamento não apaga o nome que a Caroline deu', () => {
  assert.match(achar(F, 'Voz: preparar').parameters.jsCode, /find\(\(w\) => \/\[A-Za-zÀ-ÿ\]\{2\}\/\.test\(w\)\) \|\| ''/);
  const body = achar(AG, 'Supabase: nome da cliente').parameters.jsonBody;
  const corpo = body.slice(body.indexOf('{{') + 2, body.lastIndexOf('}}'));
  const nomeFinal = (novo, atual) => JSON.parse(new Function('$', 'return (' + corpo + ');')((n) => ({ item: { json: n === 'Preparar' ? { nome: novo } : { nome: atual } } }))).nome;
  assert.strictEqual(nomeFinal('🙌🏻', 'Motorista 🙌🏻'), 'Motorista 🙌🏻');
  assert.strictEqual(nomeFinal('Maria Souza', 'Mah 💕'), 'Maria Souza');
  assert.strictEqual(nomeFinal('🙌🏻', '🙌🏻'), '🙌🏻');
});

test('5, 8, 9, 10. texto: escrita só barra contradição da cliente; homônimas; Google com o tempo dela; oferta na agenda de quem pede', () => {
  assert.match(achar(F, 'Voz: preparar').parameters.jsCode, /Só quando ELA disse algo que contradiz o pedido/);
  const p = require('fs').readFileSync(require('path').join(__dirname, '..', 'lojas', 'carol', 'prompt-assistente.txt'), 'utf8');
  assert.match(p, /Voltou mais de uma com o nome: pergunte qual \(sobrenome e final do telefone\)/);
  assert.match(p, /no horário e no tempo do evento da Google; serviço só o que a Google, a ficha ou ela disserem, senão pergunte/);
  assert.match(p, /profissional = quem pede, a não ser que digam outra/);
});
