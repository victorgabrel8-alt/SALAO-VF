// Avisos da equipe (avisos-da-equipe.js, supabase/082, 26/11/2026): o que o fluxo da Caroline faz com a fila do banco.
const test = require('node:test');
const assert = require('node:assert');

const W = require('../lojas/carol/workflow-faltas.json');
const no = (nome) => { const n = W.nodes.find((x) => x.name === nome); if (!n) throw new Error('sem o nó ' + nome); return n; };
const liga = (de) => (W.connections[de]?.main || []).map((s) => (s || []).map((l) => l.node));
const itens = (lista) => ({ all: () => lista.map((json) => ({ json })), first: () => ({ json: lista[0] || {} }) });

test('a cada 2 min: fila do banco > um por um > mandar > tirar da fila > memória da assistente', () => {
  assert.deepStrictEqual(no('Equipe: a cada 2 min').parameters.rule.interval[0], { field: 'minutes', minutesInterval: 2 });
  assert.match(no('Equipe: avisos a mandar').parameters.url, /rpc\/n8n_avisos_equipe_para_mandar$/);
  assert.deepStrictEqual(liga('Equipe: a cada 2 min'), [['Equipe: avisos a mandar']]);
  assert.deepStrictEqual(liga('Equipe: avisos a mandar'), [['Equipe: um por um']]);
  assert.deepStrictEqual(liga('Equipe: um por um'), [['Equipe: mandar']]);
  assert.deepStrictEqual(liga('Equipe: mandar'), [['Equipe: tirar da fila']]);
  assert.deepStrictEqual(liga('Equipe: tirar da fila'), [['Equipe: memória da assistente']]);
  assert.match(no('Equipe: tirar da fila').parameters.url, /rpc\/n8n_avisos_equipe_enviado$/);
});

test('um por um: só os avisos com telefone e texto (fila vazia não manda nada)', () => {
  const rodar = (l) => new Function('$input', no('Equipe: um por um').parameters.jsCode)(itens(l));
  assert.deepStrictEqual(rodar([{}]), []);
  const r = rodar([{ id: 'a', tel: '5566992617636', texto: 'Duda, cliente nova pra você: *Rebeca*, segunda 30/11 às 13h.' }, { id: 'b', tel: '', texto: 'x' }]);
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].json.tel, '5566992617636');
});

test('envio pelo número do studio, memória na conversa da assistente com a Duda (chave da loja)', () => {
  assert.match(no('Equipe: mandar').parameters.url, /message\/sendText\/\{\{ 'karol-manicure' \}\}$/);
  assert.match(no('Equipe: mandar').parameters.jsonBody, /number: \$json\.tel, text: \$json\.texto/);
  assert.strictEqual(no('Equipe: memória da assistente').parameters.list, "=carol:assistente:{{ $('Equipe: um por um').item.json.tel }}");
});

test('agenda de amanhã de cada uma sai junto do resumo da noite, sem depender do da dona', () => {
  assert.deepStrictEqual(liga('Toda noite (resumo de amanhã)'), [['Resumo: agenda de amanhã', 'Equipe: agenda de amanhã', 'Baixas da Duda: ler']]);
  assert.match(no('Equipe: agenda de amanhã').parameters.url, /rpc\/n8n_agenda_amanha_equipe$/);
  assert.deepStrictEqual(liga('Equipe: mandar agenda'), [['Equipe: agenda na memória']]);
});
