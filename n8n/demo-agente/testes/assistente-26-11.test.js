// Consertos da assistente da Caroline a partir das conversas de 26/11/2026 (pedido do Victor: "faz todos") e, em 27/11, a
// Duda com o mesmo controle da Caroline sobre a agenda dela e a configuração da IA (supabase/084).
// Roda o código gerado para a Caroline (lojas/carol/*.json). Rodar: node --test testes/
const test = require('node:test');
const assert = require('node:assert');

const A = require('../lojas/carol/workflow-assistente.json');
const F = require('../lojas/carol/workflow-assistente-ferramentas.json');
const achar = (wf, nome) => { const n = wf.nodes.find((x) => x.name === nome); if (!n) throw new Error('sem o nó ' + nome); return n; };
const itens = (lista) => ({ first: () => ({ json: lista[0] || {} }), all: () => lista.map((json) => ({ json })) });
let DateTime = null;
try { ({ DateTime } = require('luxon')); } catch (e) { /* sem o luxon: só o que não usa data */ }
const montar = (entrada) => new Function('$input', '$', 'DateTime', achar(F, 'Montar chamada').parameters.jsCode)(itens([entrada]), () => itens([]), DateTime)[0].json;
const DUDA = '5566992617636', CAROL = '5593991144926';
const DUDA_ID = '195862b8-efdc-4087-a653-083fdf7e0c35', CAROL_ID = 'bcc300c7-a83f-4c8c-81a7-0f50c65bf5dc';

test('a Duda grava e tira regra e resposta como a Caroline (o banco marca o que é dela e confere quem tira)', () => {
  for (const [acao, funcao] of [['guardar_regra', 'n8n_assistente_guardar_regra_v3'], ['tirar_regra', 'n8n_assistente_tirar_regra_v2'],
    ['ensinar_resposta', 'n8n_assistente_ensinar_resposta'], ['tirar_resposta', 'n8n_assistente_tirar_resposta_v2']]) {
    for (const quem of [DUDA, CAROL]) {
      const r = montar({ acao, pedido_por: quem, texto: 'Sempre oferecer às 8h de manhã cedo', busca: 'x' });
      assert.strictEqual(r.funcao, funcao, acao + ' ' + quem);
      assert.ok(!r.erro);
      assert.strictEqual(r.args.p_pedido_por, quem);
    }
  }
});

test('regra da agenda: a Duda grava na dela; a Caroline diz de quem é (vazio = studio todo)', () => {
  const duda = montar({ acao: 'regra_da_agenda', pedido_por: DUDA, tipo: 'evita', hora_inicio: '08:30', hora_fim: '09:00', profissional: '' });
  assert.strictEqual(duda.funcao, 'n8n_assistente_regra_agenda_v2');
  assert.strictEqual(duda.args.p_tipo, 'evita');
  assert.strictEqual(duda.args.p_pedido_por, DUDA);
  assert.strictEqual(montar({ acao: 'regra_da_agenda', pedido_por: CAROL, tipo: 'nao_comeca', profissional: 'Caroline' }).args.p_profissional_id, CAROL_ID);
  assert.strictEqual(montar({ acao: 'regra_da_agenda', pedido_por: CAROL, tipo: 'abre', profissional: 'Duda' }).args.p_profissional_id, DUDA_ID);
  assert.strictEqual(montar({ acao: 'regra_da_agenda', pedido_por: CAROL, tipo: 'nao_comeca', profissional: '' }).args.p_profissional_id, null);
  const t = achar(A, 'regra_da_agenda');
  assert.match(t.parameters.description, /tipo "evita"/);
  assert.match(t.parameters.description, /tipo "abre"/);
  assert.match(t.parameters.workflowInputs.value.profissional, /\$fromAI\('profissional'/);
  assert.ok(t.parameters.workflowInputs.schema.some((s) => s.id === 'profissional'));
  assert.match(achar(A, 'Ler regras').parameters.url, /n8n_assistente_regras_texto_agenda_v2$/);
});

test('a assistente sabe, quando é a Duda, o que ela recebe sozinha e que ela manda na agenda dela', () => {
  const ctx = achar(A, 'Contexto').parameters.jsCode;
  assert.match(ctx, /O que ela marcar fica na agenda dela\. Ela já recebe sozinha, na hora, cada horário marcado, mudado ou cancelado com ela, e, na noite antes de cada dia em que tem cliente, a agenda desse dia\. Ela manda na agenda dela e na IA como a ' \+ "Caroline" \+ '/);
  assert.doesNotMatch(ctx, /só a ' \+ "Caroline" \+ ' muda/);
});

test('regra de texto não promete o que o sistema não faz e manda a regra de horário para regra_da_agenda', () => {
  const d = achar(A, 'guardar_regra').parameters.description;
  assert.match(d, /não muda a IA de atendimento das clientes nem a agenda \(quando a IA marca é regra_da_agenda; quem atende qual serviço você não muda\)/);
  assert.match(d, /nunca prometa fazer\.$/);
});

test('nome só com emoji: a conferência usa a função nova (supabase/083)', () => {
  assert.match(achar(F, 'Conferir cliente').parameters.url, /\/rpc\/n8n_assistente_conferir_nome_v2$/);
});

test('o prompt da assistente: regra da Duda é da agenda dela, com evita e abre (trocado no lugar, sem somar)', () => {
  const p = require('fs').readFileSync(require('path').join(__dirname, '..', 'lojas', 'carol', 'prompt-assistente.txt'), 'utf8');
  assert.match(p, /Da Duda é sempre da agenda dela/);
  assert.match(p, /= evita; "pode marcar às 8h" com regra do studio fechando = abre/);
  assert.doesNotMatch(p, /vale para as duas agendas/);
});
