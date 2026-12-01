// Consertos a partir da conversa da assistente da Caroline de 30/11/2026 (assistente-30-11.js).
// Roda o código gerado para a Caroline (lojas/carol/*.json) com os casos reais do dia e os achados do testador.
// Rodar: node --test testes/
const test = require('node:test');
const assert = require('node:assert');

const A = require('../lojas/carol/workflow-assistente.json');
const F = require('../lojas/carol/workflow-assistente-ferramentas.json');
const IA = require('../lojas/carol/workflow-demo-salao.json');
const P = require('../lojas/carol/workflow-pergunta.json');
const achar = (wf, nome) => { const n = wf.nodes.find((x) => x.name === nome); if (!n) throw new Error('sem o nó ' + nome); return n; };
const itens = (lista) => ({ first: () => ({ json: lista[0] || {} }), all: () => lista.map((json) => ({ json })), item: { json: lista[0] || {} }, isExecuted: true });
let DateTime = null;
try { ({ DateTime } = require('luxon')); } catch (e) { /* sem o luxon */ }
const TZ = 'America/Cuiaba';

test('1. pergunta à dona: "amanhã" e "hoje" ganham a data; o resto da pergunta não muda', { skip: !DateTime }, () => {
  assert.strictEqual(P.nodes.find((n) => /executeWorkflowTrigger/.test(n.type)).name, 'Recebe pergunta (entrada)');
  assert.deepStrictEqual(P.connections['Recebe pergunta (entrada)'].main[0].map((x) => x.node), ['Recebe pergunta da IA']);
  assert.ok(P.connections['Recebe pergunta da IA'].main[0].length >= 1, 'o nó com o nome antigo segue para o resto');
  const datar = (e) => new Function('$input', 'DateTime', achar(P, 'Recebe pergunta da IA').parameters.jsCode)(itens([e]), DateTime)[0].json;
  const hoje = DateTime.now().setZone(TZ), d = (n) => hoje.plus({ days: n }).toFormat('dd/LL');
  const r = datar({ telefone: '5566999596740', nome: 'Gleide', tipo: 'pergunta', pergunta: 'Pode mudar o horário da Gleide amanhã 14h de Pedicure para Pé e Mão?', contexto: 'Gleide quer mudar Pedicure para Pé e Mão amanhã 14h' });
  assert.match(r.pergunta, new RegExp('^Pode mudar o horário da Gleide amanhã \\([a-zá]{3} ' + d(1) + '\\) 14h de Pedicure para Pé e Mão\\?$'));
  assert.match(r.contexto, new RegExp('amanhã \\([a-zá]{3} ' + d(1) + '\\) 14h$'));
  assert.strictEqual(r.telefone, '5566999596740');
  assert.strictEqual(r.nome, 'Gleide');
  assert.match(datar({ pergunta: 'Ela pode vir hoje às 18h ou depois de amanhã?' }).pergunta, new RegExp('hoje \\([a-zá]{3} ' + d(0) + '\\) às 18h ou depois de amanhã \\([a-zá]{3} ' + d(2) + '\\)\\?'));
  // já veio com a data, não fala de dia, ou "hoje" não é o dia: fica igual
  for (const t of ['Pode ser amanhã (30/11) às 14h?', 'Pode ser amanhã, dia 30/11?', 'Ela pode passar top coat em cima de esmalte comum?', 'Hoje em dia ela só faz gel?', 'Até hoje ela não pagou, cobro?', 'Pode ser hoje - 30/11?'])
    assert.strictEqual(datar({ pergunta: t }).pergunta, t);
  assert.strictEqual(datar({ pergunta: 'x' }).contexto, undefined);
});

const conferir = (output, passos = [], lista = [], pedido = '') => {
  const dados = { 'Agente assistente': [{ output, intermediateSteps: passos }], Contexto: [{ lista }], 'Extrair dados': [{ numero: '5593991144926', texto: pedido }], 'Juntar mensagens': [{ texto: pedido }] };
  return new Function('$', 'DateTime', achar(A, 'Conferir resposta').parameters.jsCode)((n) => itens(dados[n] || [{}]), DateTime)[0].json.texto;
};
const enviou20s = [{ em: Date.now() - 20e3, t: 'chamar_cliente', a: 'cliente_nome=Mayra', r: 'OK: mensagem enviada para a cliente (tel. 5566992542773): Oi!' }];

test('2. "A IA já avisou a Fulana" sai da resposta quando ela não perguntou da IA; o resto fica', () => {
  const r = conferir('A IA já avisou a *Gleide* que amanhã (01/12) está lotado. ✅\n\nAmanhã você tem:\n09:30 *Rebeca*\n13:00 *Ingrid*', [], [], 'Lotad');
  assert.doesNotMatch(r, /A IA já avisou/);
  assert.match(r, /Amanhã você tem:\n09:30 \*Rebeca\*/);
  // a resposta inteira era isso: vira o aviso honesto, não um joinha
  assert.match(conferir('A IA já confirmou com a *Gleide* que o horário de hoje às 14h está garantido. ✅', [], [], 'avisa ela que esse horário já era'), /Ainda não mandei nada pra ela/);
  // frase que não é essa promessa continua
  assert.match(conferir('Passei seu recado pra IA usar na resposta ✅', [], [], 'ok'), /Passei seu recado/);
  // ela perguntou da IA: a assistente leu a conversa e a frase fica (achado do testador)
  assert.match(conferir('Sim, a IA já avisou a Gleide.', [], [], 'a IA já avisou a Gleide?'), /a IA já avisou a Gleide/);
  assert.match(conferir('A Gleide perguntou do horário e a IA já respondeu que amanhã está lotado. Quer que eu mude algo?', [], [], 'o que a Gleide falou na conversa'), /a IA já respondeu/);
});

test('2. "Mandei e deixei claro" sem envio nesta resposta: a parte nova não foi; confirmar um envio de verdade continua passando', () => {
  const longa = 'Porque ela tá achando que o horário dela ficou agendado, deixe isso claro na mensagem';
  assert.match(conferir('Mandei pra *Dr: Mayra* e deixei bem claro sobre o sinal ✅', [], enviou20s, longa), /Essa parte ainda não mandei pra ela/);
  assert.match(conferir('Mandei pra *Dr: Mayra* ✅', [], enviou20s, 'Ok'), /^Mandei pra \*Dr: Mayra\*/);
  // regressões achadas pelo testador: ela pergunta se mandou (e mandou há pouco), ou muda de assunto
  assert.match(conferir('Sim, mandei às 08:41 ✅', [], enviou20s, 'Você mandou a mensagem pra Mayra sobre o sinal?'), /^Sim, mandei às 08:41/);
  assert.match(conferir('Sua agenda de hoje:\n14:00 *Gleide*\n\nA Mayra ainda não respondeu o que mandei.', [], enviou20s, 'Me passa a agenda de hoje e me diz se a Mayra respondeu'), /14:00 \*Gleide\*/);
});

test('6. 🫡 não vai na resposta para a dona', () => {
  assert.strictEqual(conferir('Tudo certo. 🫡', [], [], 'qual minha agenda de hoje'), 'Tudo certo.');
});

test('3. as ferramentas do subfluxo da assistente levam o que ela escreveu; a que consulta a Agenda fica como está', () => {
  const todas = A.nodes.filter((n) => n.parameters && n.parameters.workflowInputs && n.parameters.workflowInputs.value && n.parameters.workflowInputs.value.acao);
  const doSubfluxo = todas.filter((n) => 'pode_forcar' in n.parameters.workflowInputs.value);
  assert.ok(doSubfluxo.length > 20);
  for (const n of doSubfluxo) assert.match(String(n.parameters.workflowInputs.value.fala || ''), /Juntar mensagens/, n.name);
  for (const n of todas.filter((x) => !doSubfluxo.includes(x))) assert.strictEqual(n.parameters.workflowInputs.value.fala, undefined, n.name);
  for (const nome of ['chamar_cliente', 'marcar_horario', 'concluir']) assert.ok(achar(A, nome).parameters.workflowInputs.schema.some((x) => x.id === 'fala'), nome);
  assert.ok(F.nodes.find((n) => /executeWorkflowTrigger/.test(n.type)).parameters.workflowInputs.values.some((x) => x.name === 'fala'));
});

const envio = (mensagem, fala, ags = []) => {
  const dados = { 'Executar no banco': [{ data: JSON.stringify({ mensagem, telefone: '5566992542773' }) }], 'Envio: conversa da cliente': [], 'Envio: horários da cliente': ags, 'Recebe pedido da assistente': [{ fala }] };
  return String(new Function('$', 'DateTime', '$input', achar(F, 'Envio: conferir').parameters.jsCode)((n) => itens(dados[n] || []), DateTime, itens([{}]))[0].json.bloqueio || '');
};

test('3. ela mandou dizer que é a IA/assistente: o texto pode dizer; sem ela pedir, continua barrado', { skip: !DateTime }, () => {
  const msg = 'Oi! Passando para avisar que eu sou a assistente virtual da Caroline, não sou ela mesma.';
  assert.strictEqual(envio(msg, 'Avise pra doutora maíra que você é uma ia que você só faz o agendamento com o comprovante que você não sou eu'), '');
  assert.strictEqual(envio('Oi Elane! Eu sou a assistente da Caroline e ela me pediu para deixar seu horário certo.', '[áudio] E manda um lembrete pra ela, que você é minha assistente e que eu pedi pra que você fizesse dessa forma'), '');
  assert.match(envio(msg, 'manda um oi pra Mayra'), /fala de teste, sistema, IA\/assistente/);
  // "ia" verbo e "minha assistente Duda" não são o pedido (achado do testador)
  for (const fala of ['ela ia vir amanhã, avisa que mudou', 'minha assistente Duda vai atender ela', 'a IA respondeu errado, corrige', 'pergunta se ela ia querer gel'])
    assert.match(envio(msg, fala), /fala de teste, sistema, IA\/assistente/, fala);
  // "fase de teste" e "sistema" continuam barrados mesmo que ela peça para dizer que é a assistente
  assert.match(envio('Oi! Eu sou a assistente e o sistema está em fase de teste.', 'avisa que você é minha assistente'), /fala de teste, sistema/);
});

test('3. "só é confirmado depois do comprovante" não é dizer que está confirmado; "está confirmado" sem horário continua barrado', { skip: !DateTime }, () => {
  const fala = 'Avise que você é uma ia e que só faz o agendamento com o comprovante';
  assert.strictEqual(envio('Oi! Aqui é o atendimento automático: o agendamento só é confirmado após o envio do comprovante do sinal.', fala), '');
  assert.strictEqual(envio('Oi! O horário só fica garantido depois do comprovante do sinal.', fala), '');
  for (const t of ['Oi! Seu horário está confirmado para quarta às 13h.', 'Seu horário só está confirmado com a Caroline.', 'Só pra avisar: seu horário está confirmado com a Duda.', 'Só lembrando que seu horário está marcado, se precisar avise.'])
    assert.match(envio(t, fala), /NÃO tem nenhum horário futuro/, t);
});

test('3. promessa de que a Caroline fala depois, que ela não fez, não sai; se ela disse, sai', { skip: !DateTime }, () => {
  const msg = 'Oi! As mensagens por aqui são automáticas. Ela mesma fala com você assim que puder!';
  assert.match(envio(msg, 'Avise pra doutora maíra que você é uma ia que você não sou eu'), /promete que a dona vai falar/);
  assert.strictEqual(envio(msg, 'Avise que você é uma ia e que eu falo com ela mais tarde'), '');
  // "fala pra ela" é ordem, não promessa dela; "vai falar com você depois" também é promessa (achados do testador)
  assert.match(envio(msg, 'fala pra ela que você é uma ia'), /promete que a dona vai falar/);
  assert.match(envio('Oi! A Caroline vai falar com você depois.', 'avisa que você é uma ia'), /promete que a dona vai falar/);
  assert.strictEqual(envio('Oi! Ela responde suas dúvidas quando você vier.', 'avisa ela'), '');
});

const montar = (e) => new Function('$input', '$', 'DateTime', achar(F, 'Montar chamada').parameters.jsCode)(itens([e]), () => itens([]), DateTime)[0].json;

test('4. "assim mesmo" de primeira só quando ela disse a hora; sem a hora, o banco é quem decide (recusa e ela vê o choque)', { skip: !DateTime }, () => {
  const dia = DateTime.now().setZone(TZ).plus({ days: 2 }).toFormat('yyyy-LL-dd');
  const base = { acao: 'marcar_horario', pedido_por: '5593991144926', nome: 'Elane Santos', telefone: '5566996717471', servico: 'Alongamento', inicio: dia + 'T13:00', forcar: 'sim', pode_forcar: '' };
  // 30/11: "consegue reservar o horário da Elani mesmo sem o sinal?" (sem hora) marcou 13h-16h em cima da Juliana das 15h
  assert.strictEqual(montar({ ...base, fala: '[áudio] Você consegue reservar o horário da Elani Santos mesmo sem ela ter mandado o sinal?' }).args.p_forcar, false);
  for (const fala of ['marca a Elane quarta às 13', 'encaixa a Elane 13h assim mesmo', 'põe a Elane quarta 13:00', '[áudio] marca a Elane à uma da tarde', 'marca ela 13 horas'])
    assert.strictEqual(montar({ ...base, fala }).args.p_forcar, true, fala);
  // os jeitos mais comuns de dizer a hora (achados do testador)
  for (const [ini, fala] of [['T13:30', 'marca a Elane 13h30'], ['T18:30', 'encaixa ela 18h30'], ['T15:00', 'marca ela 3 da tarde'], ['T13:30', 'marca ela 1 e meia'], ['T12:00', 'marca ela meio-dia']])
    assert.strictEqual(montar({ ...base, inicio: dia + ini, fala }).args.p_forcar, true, fala);
  // outra hora dita, ou número que não é hora, não libera
  for (const [ini, fala] of [['T13:00', 'tenho a Juliana às 15, marca a Elane'], ['T13:00', 'é a 1 vez dela, marca'], ['T15:00', 'marca ela, tenho espaço pra 3 clientes'], ['T14:00', 'vou gastar 2 horas com ela'], ['T13:00', 'marca a uma cliente nova'], ['T10:00', 'ela volta daqui a 10 dias']])
    assert.strictEqual(montar({ ...base, inicio: dia + ini, fala }).args.p_forcar, false, fala);
  // ela já viu a recusa há pouco: passa, como antes
  assert.strictEqual(montar({ ...base, fala: 'pode marcar assim mesmo', pode_forcar: 'sim' }).args.p_forcar, true);
  // sem forcar nada muda
  assert.strictEqual(montar({ ...base, forcar: '', fala: 'marca a Elane às 13' }).args.p_forcar, false);
});

test('5. valor que ela não disse não entra na baixa; valor dito entra', { skip: !DateTime }, () => {
  const base = { acao: 'concluir', pedido_por: '5593991144926', agendamento_id: 'ca0808d9-404e-4d36-bdb0-e66895a69cb6', cliente_nome: 'Patricia Grando', servico: 'Manicure e pedicure' };
  const casos = [
    ['110', 'Pode dar baixa em todas só não sei se a Andressa foi com a Duda', null], // o caso de 30/11
    ['110', 'a Patricia veio e pagou 110', 110],
    ['110', '[áudio] a Patricia pagou cento e dez reais', 110],
    ['', 'a Patricia veio', null],
    // achados do testador
    ['10', 'Patricia das 10 veio', null],
    ['80.5', 'pagou 80,50', 80.5],
    ['1200', 'cobrei 1.200', 1200],
    ['90', 'cobrei noventa', 90],
    ['110', 'R$110', 110],
    ['110', 'ela me mandou mil beijos', null],
    ['130', 'a cliente real veio', null],
  ];
  for (const [valor, fala, sai] of casos) assert.strictEqual(montar({ ...base, valor, fala }).args.p_valor, sai, fala);
});

test('6. o repasse da resposta dela à cliente sai sem emoji de enfeite', () => {
  const texto = (t) => new Function('$', '$input', achar(IA, 'Pedido: texto').parameters.jsCode)(
    (n) => itens({ 'Pedido: preparar': [{ tipo: 'pergunta', pergunta: 'Pode?', resposta: 'Lotado', nome: 'Gleide' }] }[n] || [{}]),
    itens([{ candidates: [{ content: { parts: [{ text: t }] } }] }]))[0].json;
  const r = JSON.stringify(texto('Oi! Confirmei com a Caroline e ela informou que não tem disponibilidade. 🌸'));
  assert.doesNotMatch(r, /\u{1F338}/u);
  assert.match(r, /não tem disponibilidade\./);
});

test('prompts: sem sinal dito pela Caroline vai para a ficha; nome não achado vira pergunta; a IA não fala como a Caroline', () => {
  const fs = require('fs'), path = require('path');
  const pa = fs.readFileSync(path.join(__dirname, '..', 'lojas', 'carol', 'prompt-assistente.txt'), 'utf8');
  // 01/12 (Victor): o que a Caroline fala está falado; permuta fica anotada como permuta
  assert.ok(pa.includes('Ela disse sem sinal ou permuta: sem_sinal na ficha (escreva "permuta" quando for)')); assert.ok(!pa.includes('só desta vez: só marque'));
  assert.match(pa, /Não achou o nome: pergunte quem é, não troque por outra\./);
  const pi = fs.readFileSync(path.join(__dirname, '..', 'lojas', 'carol', 'prompt-agente.md'), 'utf8');
  assert.match(pi, /fale "com a Caroline tenho…", nunca "comigo" nem "eu fiz"/);
});

// ---------- 01/12: a dona autoriza uma ação pela pergunta da IA e ninguém executava ----------
// Caso real (30/11 16:38, Andreia): IA perguntou "Andreia diz que quarta 02/12 8h não é dela. Posso cancelar?", a Caroline
// respondeu "Pode sim", o repasse escreveu "já realizei o cancelamento" e nada foi cancelado.
const repasse = (escrito, pedido) => new Function('$', '$input', achar(IA, 'Pedido: texto').parameters.jsCode)(
  (n) => itens({ 'Pedido: preparar': [pedido] }[n] || [{}]), itens([{ candidates: [{ content: { parts: [{ text: escrito }] } }] }]))[0].json.texto;
const P36 = { tipo: 'pergunta', nome: 'Andreia', telefone: '556596818207', num: 36, pergunta: 'Andreia diz que quarta 02/12 8h não é dela. Posso cancelar?', resposta: 'Pode sim' };

test('7. o repasse da resposta da dona não diz que já fez: vira as palavras dela', () => {
  const t = repasse('Oi Andreia, confirmei com a Caroline e já realizei o cancelamento do horário de quarta-feira às 8h. 😊', P36);
  assert.doesNotMatch(t, /realizei|cancelad|cancelei/i);
  assert.match(t, /^Oi Andreia, falei com a Caroline e ela respondeu: Pode sim$/);
  for (const dito of ['Oi Andreia! Seu horário foi cancelado.', 'Oi Andreia, já mudei seu horário pra quinta.', 'Pronto, desmarquei pra você!'])
    assert.match(repasse(dito, P36), /^Oi Andreia, falei com a Caroline e ela respondeu: Pode sim$/, dito);
  // resposta de informação continua saindo como o modelo escreveu
  const info = 'Oi Fernanda, falei com a Carol e ela confirmou que foi ela mesma quem fez a sua unha.';
  assert.strictEqual(repasse(info, { tipo: 'pergunta', nome: 'Fernanda', pergunta: 'Foi você quem fez a unha dela?', resposta: 'Sim fui eu que fiz a unha dela' }), info);
  assert.match(achar(IA, 'Pedido: preparar').parameters.jsCode, /não diga que você já fez nada \(cancelou, marcou, mudou\)/);
});

test('7. resposta que autoriza mexer num horário (cancelar, mudar, remarcar) vai para a assistente executar', () => {
  const se = achar(IA, 'Pedido: é ação na agenda?').parameters.conditions.conditions[0].leftValue;
  const ehAcao = (pergunta, resposta, tipo = 'pergunta') => new Function('$', 'return (' + se.replace(/^=\{\{/, '').replace(/\}\}$/, '') + ');')((n) => itens([{ tipo, pergunta, resposta }]));
  assert.strictEqual(ehAcao(P36.pergunta, 'Pode sim'), true);
  assert.strictEqual(ehAcao('Pode mudar o horário da Gleide amanhã 14h de Pedicure para Pé e Mão?', 'Pode sim deixei reservado pra fazer os dois'), true);
  assert.strictEqual(ehAcao('Ela pede pra remarcar de quinta pra sexta 15h. Pode?', 'sim'), true);
  // ela negou, ou respondeu outra coisa: nada a executar
  for (const r of ['Não', 'Não pode', 'Pode não', 'Lotado', 'Que dia em janeiro', 'Sim mas só de manhã']) assert.strictEqual(ehAcao(P36.pergunta, r), false, r);
  // pergunta de informação ou de horário novo (quem marca com a cliente é a IA): não vai
  assert.strictEqual(ehAcao('Pode fazer manutenção em cima da fibra de outra profissional sem remover?', 'Pode sim'), false);
  assert.strictEqual(ehAcao('Pode fazer encaixe às 18h para manutenção e remoção?', 'Pode sim'), false);
  assert.strictEqual(ehAcao('A Andreia Carvalho tem horário dia 10/12 às 13h? Não aparece aqui.', 'Sim'), false);
  assert.strictEqual(ehAcao('Posso cancelar?', 'Pode sim', 'orcamento_cabelo'), false);
  // sai depois de avisar a dona, e leva a pergunta e a resposta para a assistente como ordem dela
  const confirmar = IA.nodes.find((n) => /^Pedido: confirmar à /.test(n.name)).name;
  assert.ok(IA.connections[confirmar].main[0].some((x) => x.node === 'Pedido: é ação na agenda?'));
  assert.deepStrictEqual(IA.connections['Pedido: é ação na agenda?'].main[0].map((x) => x.node), ['Pedido: mandar a assistente fazer']);
  const corpo = achar(IA, 'Pedido: mandar a assistente fazer').parameters.jsonBody;
  const b = new Function('$', 'return (' + corpo.replace(/^=\{\{/, '').replace(/\}\}$/, '') + ');')((n) => itens(n === 'Webhook Evolution'
    ? [{ body: { event: 'messages.upsert', data: { key: { id: 'ABC', remoteJid: '559391144926@s.whatsapp.net', fromMe: false }, messageType: 'extendedTextMessage', message: { extendedTextMessage: { text: 'Pode sim' } } } } }] : [P36]));
  const env = JSON.parse(b);
  assert.strictEqual(env.data.key.id, 'ABC-acao');
  assert.strictEqual(env.data.key.remoteJid, '559391144926@s.whatsapp.net');
  assert.match(env.data.message.conversation, /cliente Andreia \(telefone final 8207\): «Andreia diz que quarta 02\/12 8h não é dela\. Posso cancelar\?» Eu respondi: «Pode sim»\. Faz isso na agenda agora/);
  assert.match(env.data.message.conversation, /não manda outra mensagem pra ela/);
});
