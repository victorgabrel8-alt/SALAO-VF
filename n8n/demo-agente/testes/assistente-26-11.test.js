// Consertos da assistente da Caroline a partir das conversas de 26/11/2026 (pedido do Victor: "faz todos").
// Roda o código gerado para a Caroline (lojas/carol/*.json). Rodar: node --test testes/
const test = require('node:test');
const assert = require('node:assert');

const A = require('../lojas/carol/workflow-assistente.json');
const F = require('../lojas/carol/workflow-assistente-ferramentas.json');
const achar = (wf, nome) => { const n = wf.nodes.find((x) => x.name === nome); if (!n) throw new Error('sem o nó ' + nome); return n; };
const itens = (lista) => ({ first: () => ({ json: lista[0] || {} }), all: () => lista.map((json) => ({ json })) });
let DateTime = null;
try { ({ DateTime } = require('luxon')); } catch (e) { /* sem o luxon: o caso de marcar fica de fora */ }
const montar = (entrada) => new Function('$input', '$', 'DateTime', achar(F, 'Montar chamada').parameters.jsCode)(itens([entrada]), () => itens([]), DateTime)[0].json;
const DUDA = '5566992617636', CAROL = '5566996990777';

test('a Duda não muda regra nem resposta da loja; ouve o que já recebe sozinha', () => {
  for (const acao of ['guardar_regra', 'tirar_regra', 'ensinar_resposta', 'tirar_resposta']) {
    const r = montar({ acao, pedido_por: DUDA, texto: 'Sempre avisar a Duda de dezembro', busca: 'x' });
    assert.match(r.erro, /^NÃO GUARDADO: regra e resposta da loja só a Caroline muda/, acao);
    assert.match(r.erro, /já recebe sozinha, na hora, cada horário marcado, mudado ou cancelado com ela/);
    assert.ok(!r.funcao);
  }
  const c = montar({ acao: 'guardar_regra', pedido_por: CAROL, texto: 'Nunca citar outra cliente', trocar: '' });
  assert.strictEqual(c.funcao, 'n8n_assistente_guardar_regra_v2');
  assert.ok(!c.erro);
  // o resto do que a Duda pede segue como antes
  assert.strictEqual(montar({ acao: 'agenda_do_dia', pedido_por: DUDA, data: '2026-12-30' }).funcao, 'n8n_assistente_agenda_do_dia_prof');
});

test('a assistente sabe, quando é a Duda, o que ela já recebe e que regra é da Caroline', () => {
  const ctx = achar(A, 'Contexto').parameters.jsCode;
  assert.match(ctx, /O que ela marcar fica na agenda dela\. Ela já recebe sozinha, na hora, cada horário marcado, mudado ou cancelado com ela, e, na noite antes de cada dia em que tem cliente, a agenda desse dia\. Regra e resposta da loja só a ' \+ "Caroline" \+ ' muda\.\)/);
});

test('regra de texto não promete o que o sistema não faz (troca a frase, não soma)', () => {
  const d = achar(A, 'guardar_regra').parameters.description;
  assert.match(d, /não muda a IA de atendimento das clientes nem a agenda \(quem atende qual serviço\) e não faz nada sozinha \(não manda aviso\)/);
  assert.match(d, /nunca prometa fazer\.$/);
  assert.doesNotMatch(d, /regra para a IA de atendimento das clientes você não consegue mudar/);
});

test('nome só com emoji: a conferência usa a função nova (supabase/083)', () => {
  assert.match(achar(F, 'Conferir cliente').parameters.url, /\/rpc\/n8n_assistente_conferir_nome_v2$/);
});
