// Consertos a partir da conversa da assistente da Caroline de 01/12 e 02/12/2026 (assistente-02-12.js).
// Roda o código gerado para a Caroline (lojas/carol/*.json) com os casos reais do dia.
// Rodar: node --test testes/
const test = require('node:test');
const assert = require('node:assert');

const F = require('../lojas/carol/workflow-assistente-ferramentas.json');
const IA = require('../lojas/carol/workflow-demo-salao.json');
const FALTAS = require('../lojas/carol/workflow-faltas.json');
const achar = (wf, nome) => { const n = wf.nodes.find((x) => x.name === nome); if (!n) throw new Error('sem o nó ' + nome); return n; };
const itens = (lista) => ({ first: () => ({ json: lista[0] || {} }), all: () => lista.map((json) => ({ json })), item: { json: lista[0] || {} }, isExecuted: true });
let DateTime = null;
try { ({ DateTime } = require('luxon')); } catch (e) { /* sem o luxon */ }
const TZ = 'America/Cuiaba';

test('1. resumo da noite: cliente passada para a dona e sem resposta aparece, mesmo sem agenda amanhã', { skip: !DateTime }, () => {
  const resumo = (passadas) => {
    const nos = { 'Resumo: agenda de amanhã': [], 'Resumo: config': [{ config: {} }], 'Resumo: ler Google': [{}], 'Resumo: sem baixa': [], 'Resumo: pedidos abertos': [{}], 'Resumo: passadas sem resposta': passadas };
    return new Function('$', '$input', '$env', 'DateTime', achar(FALTAS, 'Resumo: montar').parameters.jsCode)((n) => itens(nos[n] || [{}]), itens([]), {}, DateTime);
  };
  const quando = DateTime.fromISO('2026-11-29T10:50:00', { zone: TZ }).toISO();
  const r = resumo([{ nome: 'Patricia Grando Silva', tel_final: '7219', quando, motivo: 'reclamação: dor e inchaço depois da esmaltação' }]);
  assert.strictEqual(r[0].json.texto, ['🔔 *Passei pra você e a cliente segue sem resposta:*', 'dom 29/11 10:50  Patricia Grando — reclamação: dor e inchaço depois da esmaltação', 'Me fala o que eu respondo, ou fala com ela direto.'].join('\n'));
  // nada passado (a função devolve vazio, ou o banco falhou): o resumo fica como era
  assert.deepStrictEqual(resumo([]), []);
  assert.deepStrictEqual(resumo([{ error: 'x' }]), []);
  assert.deepStrictEqual(resumo([{ nome: 'Ana', quando: 'abc' }]), []);
  assert.deepStrictEqual(FALTAS.connections['Resumo: sem baixa'].main[0].map((x) => x.node), ['Resumo: passadas sem resposta']);
  assert.deepStrictEqual(FALTAS.connections['Resumo: passadas sem resposta'].main[0].map((x) => x.node), ['Resumo: config']);
  assert.match(achar(FALTAS, 'Resumo: passadas sem resposta').parameters.url, /rpc\/n8n_passadas_sem_resposta$/);
});

const montar = (e) => new Function('$input', '$', 'DateTime', achar(F, 'Montar chamada').parameters.jsCode)(itens([e]), () => itens([]), DateTime)[0].json;

test('2. pausar_ia só quando ela pediu a pausa nesta mensagem', () => {
  const p = (fala, mais = {}) => montar({ acao: 'pausar_ia', pedido_por: '5593991144926', cliente_id: '7a9dfe00-90ca-49e4-b933-69bfff346809', cliente_nome: 'Patricia Grando', sempre: 'sim', fala, ...mais });
  // 02/12: ela só disse o nome da cliente e a assistente pausou a IA por 30 dias
  assert.match(p('Patricia grando').pergunte, /NÃO foi pausada.*Quer que eu pause a IA pra Patricia Grando\?/);
  assert.match(p('Ela fez procedimento com a Eduarda e ficou muito mal feito e ela mandou mensagem reclamando pra você').pergunte, /NÃO foi pausada/);
  for (const fala of ['pausa a IA pra Patricia', 'para de responder a Patricia', 'não responde mais ela, eu assumo', 'deixa que eu falo com a Patricia', 'desliga a ia pra ela', 'sim', 'uhum', 'eu vou falar com ela', 'assumi a conversa da Patricia', 'deixa a Patricia comigo', 'n responde mais ela', 'desativa o robo pra ela', 'pauza a ia da patricia'])
    assert.strictEqual(p(fala).funcao, 'n8n_assistente_pausar_ia', fala);
  // reativar não precisa de pedido de pausa
  assert.strictEqual(p('volta a ia da Patricia', { desfazer: 'sim' }).funcao, 'n8n_assistente_pausar_ia');
});

test('3. guardar_regra só quando ela pediu regra; ordem sobre uma cliente não vira regra', () => {
  const g = (fala) => montar({ acao: 'guardar_regra', pedido_por: '5593991144926', texto: 'Quando uma cliente reagendar mais de uma vez, nunca marcar na mesma semana.', fala });
  const gleide = '[áudio] Mande uma mensagem para Gleide para reagendar para a semana que vem, não reagende ela para esta semana. Que ela já bagunçou com a minha agenda duas vezes, não vou dar disponibilidade pra ela bagunçar a terceira vez.';
  assert.match(g(gleide).pergunte, /REGRA NÃO GUARDADA/);
  // "sim" seguido de outra coisa não é a resposta à pergunta da assistente
  assert.match(g('ok marca a Gleide as 8 amanha').pergunte, /REGRA NÃO GUARDADA/);
  for (const fala of ['a partir de agora só marca cliente nova depois das 10h, entendeu?', 'Sempre que a cliente reagendar duas vezes joga pra semana seguinte', 'guarda isso como regra: não ofereça sábado à tarde', 'nunca mais mande mensagem depois das 20h pra cliente', 'sim', 'de segunda eu não atendo antes das 10', 'cliente nova paga sinal de 50', 'toda cliente da Duda paga sinal', 'não oferece mais sábado', 'anota ai: manutencao so com 15 dias', 'em dezembro vou atender ate 22h'])
    assert.match(g(fala).funcao, /^n8n_assistente_guardar_regra/, fala);
});

test('4. leitura não é recado: "verificar histórico de conversa" não chega à cliente', { skip: !DateTime }, () => {
  const envio = (mensagem) => {
    const dados = { 'Executar no banco': [{ data: JSON.stringify({ mensagem, telefone: '5598970104687' }) }], 'Envio: conversa da cliente': [], 'Envio: horários da cliente': [], 'Recebe pedido da assistente': [{ fala: 'ela já reservou com você?' }] };
    return String(new Function('$', 'DateTime', '$input', achar(F, 'Envio: conferir').parameters.jsCode)((n) => itens(dados[n] || []), DateTime, itens([{}]))[0].json.bloqueio || '');
  };
  assert.match(envio('verificar histórico de conversa'), /isso é uma leitura, não um recado/);
  assert.match(envio('Ver a conversa dela e as mensagens anteriores'), /isso é uma leitura/);
  // pedido de verdade continua saindo
  assert.doesNotMatch(envio('Perguntar se ela quer marcar a manutenção de alongamento esta semana.'), /leitura/);
  assert.doesNotMatch(envio('Ver com ela se sábado às 8h dá certo?'), /leitura/);
  assert.doesNotMatch(envio('Ver se ela quer continuar a conversa sobre o alongamento'), /leitura/);
  for (const t of ['verificar histórico de conversa?', 'Preciso verificar o histórico de conversa', 'Buscar conversa da cliente', 'Histórico de conversa da Kauanny', 'analisar a conversa']) assert.match(envio(t), /leitura/, t);
});

test('5. confirmação da véspera: serviço, endereço do cadastro com a referência e os recados dela; o de 2 horas antes fica igual', () => {
  const amanha = new Date(Date.now() + 86400000);
  const mensagem = (momento, extra = {}) => {
    const l = { agendamento_id: 'a1', nome: 'Juliana Schaedler', inicio: amanha.toISOString(), servico: 'Esmaltação em gel', endereco: 'Rua dos Angicos, 690, Jardim Imperial, Sinop-MT', momento, ...extra };
    const dados = { 'Lembretes para mandar': [l], 'Lembretes: com quem': [], 'Lembrete: confere a Google': [{ segurar: [] }] };
    return new Function('$', '$input', achar(FALTAS, 'Mensagem do lembrete').parameters.jsCode)((n) => itens(dados[n] || []), itens([l]))[0].json.texto;
  };
  const linhas = mensagem('vespera').split('\n');
  assert.match(linhas[0], /^Oi, Juliana! Aqui é do Studio Caroline Ferreira\. Passando para confirmar o seu horário de Esmaltação em gel com a Caroline amanhã às \d\d:\d\d\.$/);
  assert.strictEqual(linhas[1], '📍 Rua dos Angicos, 690, Jardim Imperial, Sinop-MT (predinho com porta de grades douradas e o nº 690 acima da porta).');
  assert.strictEqual(linhas[2], 'Não temos tolerância para atrasos e pedimos que não traga acompanhante, pois o espaço é pequeno.');
  assert.strictEqual(linhas[3], 'Posso confirmar a sua presença?');
  // sem serviço ou sem endereço no cadastro: a frase não quebra
  assert.match(mensagem('vespera', { servico: null, endereco: null }), /o seu horário com a Caroline amanhã às \d\d:\d\d\.\nNão temos tolerância/);
  assert.match(mensagem('vespera', { servico: ' ', endereco: 'Rua A, 1. ' }), /o seu horário com a Caroline .*\n📍 Rua A, 1 \(predinho/);
  assert.doesNotMatch(mensagem('vespera', { online: true }), /📍/);
  assert.match(mensagem('horas_antes'), /^Oi, Juliana! Lembrando do seu horário com a Caroline .* Te esperamos!$/);
});

test('6. repasse da resposta dela: o valor vai escrito por inteiro', () => {
  const c = achar(IA, 'Pedido: preparar').parameters.jsCode;
  assert.match(c, /"2496 parcelado" vira "R\$ 2\.496 parcelado"/);
  assert.doesNotMatch(c, /passe esse valor exatamente como ela escreveu/);
});
