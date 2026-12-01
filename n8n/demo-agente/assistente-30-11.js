// Consertos da assistente da dona, 30/11/2026 (conversa da Caroline de 30/11, 08h40 a 08h57; loja.json
// "assistente_30_11": true, depois de "assistente_29_11", que cria o campo "fala"; a Gleide não passa por aqui).
//
// 1. Pergunta com "amanhã" lida no dia seguinte: a pergunta de 29/11 21h24 dizia "amanhã 14h"; a Caroline leu em 30/11,
//    entendeu terça e respondeu "lotado"; a cliente (horário HOJE) recebeu três mensagens erradas. "hoje", "amanhã" e
//    "depois de amanhã" da pergunta ganham a data: "amanhã (seg 30/11)".
// 2. Não afirma o que não fez: "A IA já avisou a Fulana" (a assistente não vê isso) sai da resposta; "Mandei e deixei
//    claro" sem envio nesta resposta só passa quando a mensagem dela é curta (um "ok" depois de um envio de verdade).
// 3. As travas respeitam a ordem dela: se ELA mandou dizer que é a IA/assistente, o texto pode dizer; "só é confirmado
//    depois do comprovante" não conta como "está confirmado"; promessa de que ela vai falar com a cliente depois, que
//    ela não fez, não sai.
// 4. Marcar por cima de outro horário (Elane 13h-16h em cima da Juliana 15h): o "assim mesmo" só vale de primeira quando
//    ELA disse a hora; sem a hora dita, o banco recusa (NÃO MARQUEI), a assistente conta o choque e ela decide.
// 5. Valor que ela não disse não entra na baixa (Patricia: R$ 110 "dito pela dona" sem ela dizer): vale o da tabela.
// 6. Detalhes: 🫡 fora das respostas; emoji de enfeite fora do repasse da resposta dela à cliente.

module.exports = ({ node, workflow: W, assistenteWorkflow: A, ferramentasWorkflow: F, perguntaWorkflow: P }) => {
  const achar = (wf, nome) => { const n = wf.nodes.find((x) => x.name === nome); if (!n) throw new Error('assistente-30-11: sem o nó ' + nome); return n; };
  const trocar = (wf, no, campo, de, para) => {
    const n = achar(wf, no);
    const atual = String(n.parameters[campo] || '');
    const vezes = atual.split(de).length - 1;
    if (vezes !== 1) throw new Error(`assistente-30-11: "${no}" mudou (esperava 1 vez, achei ${vezes}): ${de.slice(0, 60)}`);
    n.parameters[campo] = atual.split(de).join(para);
  };

  // ---------- 1. a pergunta à dona leva a data ----------
  const gatilho = P.nodes.find((n) => /executeWorkflowTrigger/.test(n.type));
  if (!gatilho || gatilho.name !== 'Recebe pergunta da IA') throw new Error('assistente-30-11: a entrada do "Perguntar" mudou');
  // todos os nós leem $('Recebe pergunta da IA'): a entrada troca de nome e um nó com o nome antigo entrega a pergunta datada
  gatilho.name = 'Recebe pergunta (entrada)';
  const [gx, gy] = gatilho.position;
  gatilho.position = [gx - 220, gy];
  P.nodes.push(node('Recebe pergunta da IA', 'n8n-nodes-base.code', 2, [gx, gy], { jsCode: [
    "const e = $input.first().json;",
    "const hoje = DateTime.now().setZone('America/Cuiaba');",
    "const rot = (d) => ' (' + d.setLocale('pt-BR').toFormat('ccc dd/LL').replace('.', '') + ')';",
    '// "amanhã" sem data vira "amanhã (seg 30/11)"; quem já vem com parêntese ou data logo depois fica como está',
    '// ("hoje em dia" e "até hoje" não são o dia; data escrita até 15 letras adiante também dispensa)',
    "const datar = (t) => String(t).replace(/(?<![a-zà-ú])(?<!at[ée] )(depois de amanh[ãa]|amanh[ãa]|hoje)(?![a-zà-ú])(?!\\s+em dia)(?!\\s*\\()(?![^\\n]{0,15}\\d{1,2}\\/\\d)/gi, (m) => m + rot(hoje.plus({ days: /depois/i.test(m) ? 2 : /amanh/i.test(m) ? 1 : 0 })));",
    "return [{ json: { ...e, pergunta: e.pergunta ? datar(e.pergunta) : e.pergunta, contexto: e.contexto ? datar(e.contexto) : e.contexto } }];",
  ].join('\n') }));
  P.connections['Recebe pergunta (entrada)'] = { main: [[{ node: 'Recebe pergunta da IA', type: 'main', index: 0 }]] };

  // ---------- 2. não afirma o que não fez ----------
  // "a IA já avisou a Fulana": a assistente só sabe disso se leu a conversa, e ela lê quando a dona pergunta. Então a
  // frase sai só quando a dona NÃO perguntou da IA nem da conversa; se a resposta inteira era isso, vira "ainda não mandei".
  trocar(A, 'Conferir resposta', 'jsCode', 'const promessa = (f) => ', [
    "const IA_JA = /\\ba IA (de atendimento )?j[áa] (avisou|confirmou|respondeu|mandou|falou|explicou|disse|informou)\\b/i;",
    "const perguntouDaIA = /\\?/.test(pedidoDela) || /\\b(a ia|conversa)\\b/i.test(pedidoDela);",
    "if (!corrigida && !enviou && !perguntouDaIA && IA_JA.test(texto) && !texto.split(/\\n|(?<=[.!?…])\\s+/).some((f) => /[a-zà-ú0-9]/i.test(f) && !IA_JA.test(f))) { texto = '⚠️ Ainda não mandei nada pra ela. Quer que eu mande agora?'; corrigida = true; }",
    "const promessa = (f) => (!perguntouDaIA && IA_JA.test(f)) || ",
  ].join('\n'));
  // "mandei e deixei bem claro" sem envio nesta resposta: a parte nova não foi (o envio de antes continua valendo)
  trocar(A, 'Conferir resposta', 'jsCode', 'else if (afirma && !enviou && !haPouco(ENVIO, 20) && !passado)',
    "else if (!enviou && /\\b(deixei (bem )?claro|reforcei|acrescentei|inclu[ií] na mensagem)\\b/i.test(semNegar) && !passado) { texto = '⚠️ Essa parte ainda não mandei pra ela. Quer que eu mande agora?'; corrigida = true; }\n" +
    'else if (afirma && !enviou && !haPouco(ENVIO, 20) && !passado)');
  trocar(A, 'Conferir resposta', 'jsCode', "if (!texto) {\n  const VERBO = ", "texto = texto.replace(/[ \\t]*\\u{1FAE1}/gu, '').trim();\nif (!texto) {\n  const VERBO = ");

  // ---------- 3. as ferramentas levam o que ela escreveu; as travas do envio respeitam a ordem dela ----------
  const modeloFala = achar(A, 'status_atendimento').parameters.workflowInputs;
  if (!modeloFala.value.fala) throw new Error('assistente-30-11: falta o campo "fala" (assistente-29-11.js)');
  for (const n of A.nodes) {
    const w = n.parameters && n.parameters.workflowInputs;
    // só as ferramentas do subfluxo da assistente (as que levam pode_forcar); a que consulta a Agenda fica como está
    if (!w || !w.value || !w.value.acao || !('pode_forcar' in w.value) || w.value.fala) continue;
    w.value.fala = modeloFala.value.fala;
    if (Array.isArray(w.schema) && !w.schema.some((x) => x.id === 'fala')) w.schema.push({ ...modeloFala.schema.find((x) => x.id === 'fala') });
  }
  trocar(F, 'Envio: conferir', 'jsCode', 'const enfeite = ', [
    "const falaDona = norm((() => { try { return $('Recebe pedido da assistente').first().json.fala || ''; } catch (e) { return ''; } })());",
    '// assistente-30-11.js: ela mesma mandou dizer que quem responde é a IA/assistente ("avise que você é uma IA", "que você é minha assistente")',
    '// ("ela ia vir", "minha assistente Duda vai atender" não são esse pedido)',
    "const donaPediuIA = /\\b(voce|vc) e (uma |a |minha )?(ia|assistente|robo)\\b|\\b(e|sou|sendo|como) (uma |a |minha )(ia|assistente virtual|inteligencia artificial)\\b|\\b(diz|fala|avisa|explica|conta)[a-z]* .{0,30}\\b(uma ia|inteligencia artificial|assistente virtual|robo)\\b/.test(falaDona);",
    "const soFalaDeIA = !/fase de teste|em teste|estamos testando|\\bsistema\\b(?! (de|do|da) (gel|alongamento|esmalta|unha|fibra|molde|blindagem))|confirmad[ií]ssim/i.test(txt);",
    'const enfeite = ',
  ].join('\n'));
  trocar(F, 'Envio: conferir', 'jsCode', 'if (!bloqueio && (robo || enfeite || pessoal)) {', 'if (!bloqueio && ((robo && !(donaPediuIA && soFalaDeIA)) || enfeite || pessoal)) {');
  // "o agendamento só é confirmado depois do comprovante" é condição, não diz que está confirmado
  trocar(F, 'Envio: conferir', 'jsCode', '.test(semVontade) && !/cancel|desmarc/.test(n);',
    ".test(semVontade.replace(/\\bso (e|esta|fica|sera|vale|estara|ficara)( [a-z]+)? (confirmad|marcad|reservad|agendad|garantid)[a-z]* (apos|depois d|mediante|quando|com o (sinal|pix|comprovante|pagamento))/g, ' ')) && !/cancel|desmarc/.test(n);");
  trocar(F, 'Envio: conferir', 'jsCode', 'return [{ json: { bloqueio, recado, telefone: tel,', [
    '// 8. assistente-30-11.js (Dr: Mayra): "ela mesma fala com você assim que puder" sem a dona ter dito isso',
    "const prometeDela = /\\b(ela|caroline|carol)( mesma)? (te |lhe )?(fala|chama|liga|responde|retorna|procura|vai (falar|chamar|ligar|responder|retornar)|entra em contato)\\b[^.!?]{0,30}\\b(assim que|depois|mais tarde|ja ja|em breve|quando (puder|desocupar|terminar|sair))\\b/.test(n);",
    '// só passa se ELA disse que fala depois ("eu falo com ela mais tarde", "depois eu chamo")',
    "if (!bloqueio && prometeDela && falaDona && !/\\beu (mesma )?(falo|chamo|ligo|respondo|retorno|procuro)\\b|\\bvou (falar|chamar|ligar|responder|retornar|procurar)\\b|\\bdepois eu\\b/.test(falaDona)) {",
    "  bloqueio = 'NÃO ENVIADO (nada chegou à cliente): o texto promete que a dona vai falar com a cliente depois, e ela não disse isso. Tire a promessa, diga só o que ela pediu e mande de novo.';",
    '}',
    'return [{ json: { bloqueio, recado, telefone: tel,',
  ].join('\n'));

  // ---------- 4. "assim mesmo" de primeira só com a hora dita por ela ----------
  trocar(F, 'Montar chamada', 'jsCode', "const forcar = () => sim('forcar');", [
    '// assistente-30-11.js: a hora do horário aparece no que ela escreveu ou falou? ("às 13", "13h", "13:00", "à uma", "meio-dia")',
    "const horaDitada = (() => {",
    "  const f = v('fala').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase(), m = /[T ](\\d\\d):\\d\\d/.exec(v('inicio'));",
    "  if (!f || !m) return false;",
    "  const h = +m[1], h12 = h > 12 ? h - 12 : h;",
    "  const N = '(' + [...new Set([String(h), '0' + h, String(h12)])].join('|') + ')';",
    "  const NOME = ['', 'uma', 'duas', 'tres', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez', 'onze', 'doze'][h12] || 'xx';",
    "  const NAO_HORA = '(?!\\\\s*(a\\\\b|vez|vezes|clientes?|pessoas?|dias?|feira|amigas?|unhas?))';",
    "  return [",
    "    '(?<![\\\\d/])' + N + '\\\\s?(h|hs|hrs?)(\\\\d\\\\d)?\\\\b',                          // 13h, 13h30, 13 hs",
    "    '(?<![\\\\d/])' + N + ':\\\\d\\\\d\\\\b',                                         // 13:00",
    "    '(?<!(gastar|levar|durar|demorar|demora|uns|umas|de) )(?<![\\\\d/])' + N + ' horas?\\\\b', // 13 horas (não \"vou gastar 2 horas\")",
    "    '\\\\b(as|pras|para as)\\\\s+' + N + '\\\\b' + NAO_HORA,                           // às 13, pras 3",
    "    '\\\\b(a|as|pra|para a)\\\\s+' + NOME + '\\\\b' + NAO_HORA,                        // à uma, às três",
    "    '(?<![\\\\d/])(' + N + '|' + NOME + ') (e meia|da tarde|da manha|da noite)\\\\b', // 3 da tarde, 1 e meia",
    "  ].some((r) => new RegExp(r).test(f)) || (h === 12 && /meio[ -]dia/.test(f));",
    "})();",
    "const forcar = () => sim('forcar') && (sim('pode_forcar') || horaDitada);",
  ].join('\n'));
  trocar(F, 'Montar chamada', 'jsCode', 'const forcarIgnorado = false;', "const forcarIgnorado = sim('forcar') && !(sim('pode_forcar') || horaDitada);");

  // ---------- 5. valor que ela não disse não entra na baixa ----------
  trocar(F, 'Montar chamada', 'jsCode', "p_extras: ou(v('extras')), p_valor: valor() };", [
    "p_extras: ou(v('extras')),",
    '      // assistente-30-11.js: o valor só vale se ela disse esse número como dinheiro ("pagou 110", "R$ 110", "110 reais")',
    '      // ou falou um valor por extenso ("cobrei noventa", "cento e dez reais"); senão vale o da tabela. "A das 10" não é valor.',
    "      p_valor: (() => { const n = valor(), f = v('fala').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase(); if (n === null || !f) return n;",
    "        const ditos = [...f.matchAll(/(\\b(?:pagou|paguei|cobrei|cobrou|valor|deu|ficou|pix|por)\\b\\s*(?:de |por |em )?(?:r\\$ ?)?|r\\$ ?)?(\\d+(?:\\.\\d{3})*(?:,\\d+)?)(\\s*(?:reais|contos?|pila)\\b)?/g)]",
    "          .filter((m) => m[1] || m[3]).map((m) => parseFloat(m[2].replace(/\\./g, '').replace(',', '.')));",
    "        const EXT = '(dez|vinte|trinta|quarenta|cinquent[a-z]*|sessenta|setenta|oitenta|noventa|cem|cento|duzent[a-z]*|trezent[a-z]*|quatrocent[a-z]*|quinhent[a-z]*)';",
    "        const porExtenso = new RegExp('\\\\b(pagou|paguei|cobrei|cobrou|valor|deu|ficou|pix)\\\\b[^.,;]{0,25}\\\\b' + EXT + '\\\\b|\\\\b' + EXT + '\\\\b[^.,;]{0,15}\\\\breais\\\\b').test(f);",
    "        return ditos.some((x) => Math.abs(x - n) < 1) || porExtenso ? n : null; })() };",
  ].join('\n'));

  // ---------- 7. a dona autoriza uma ação pela pergunta da IA: alguém executa, e o repasse não diz que já fez ----------
  // 30/11 (Andreia): IA perguntou "posso cancelar?", a dona respondeu "Pode sim", o repasse escreveu "já realizei o
  // cancelamento" e nada foi cancelado: esse caminho só escreve a mensagem. A resposta que autoriza mexer num horário
  // (cancelar, mudar, remarcar) segue para a assistente, que tem as ferramentas e as travas, como ordem da dona.
  trocar(W, 'Pedido: preparar', 'jsCode', 'Não invente nada além do que a Gleide disse, ',
    'Não invente nada além do que a Gleide disse, não diga que você já fez nada (cancelou, marcou, mudou): passe só a resposta dela, ');
  trocar(W, 'Pedido: texto', 'jsCode', 'return [{ json: { ...p, texto: t } }];', [
    '// assistente-30-11.js: o repasse só passa a resposta; texto que diz que já fez vira as palavras dela',
    "if (p.tipo !== 'orcamento_cabelo' && /\\b(realizei|cancelei|desmarquei|marquei|agendei|remarquei|reagendei|mudei|alterei|troquei)\\b|\\b(est[áa]|foi|ficou|j[áa]) (cancelad|desmarcad|marcad|agendad|remarcad|alterad)/i.test(t)) t = 'Oi' + (p.nome ? ' ' + p.nome : '') + ', falei com a Gleide e ela respondeu: ' + p.resposta;",
    'return [{ json: { ...p, texto: t } }];',
  ].join('\n'));
  const confirmarDona = W.nodes.find((n) => /^Pedido: confirmar à /.test(n.name));
  const repassar = achar(W, 'Repassar para a assistente');
  if (!confirmarDona || !W.connections[confirmarDona.name]?.main?.[0]) throw new Error('assistente-30-11: o fim do pedido mudou');
  if (!String(repassar.parameters.jsonBody).includes("$('Webhook Evolution')")) throw new Error('assistente-30-11: o "Repassar para a assistente" mudou');
  const [px, py] = confirmarDona.position;
  const E_ACAO = "={{ (() => { const p = $('Pedido: preparar').first().json; if (p.tipo === 'orcamento_cabelo') return false; " +
    "const n = (s) => String(s || '').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().trim(); const q = n(p.pergunta), r = n(p.resposta); " +
    // só mexer em horário que já existe: horário novo quem marca com a cliente é a IA de atendimento
    "return /\\b(cancel|desmarc|remarc|reagend|mudar|mude|mudo|trocar|troque|troco|alterar|altero|antecip|adiar)[a-z]*/.test(q) " +
    "&& /^(pode|sim|ss\\b|isso|claro|ok|autorizo|faz|faca|cancela|desmarca|muda|troca|confirmo|perfeito|com certeza)/.test(r) && !/^(pode nao|sim mas|pode mas)/.test(r) && !/\\bnao\\b/.test(r.slice(0, 25)); })() }}";
  const mandar = JSON.parse(JSON.stringify(repassar));
  mandar.name = 'Pedido: mandar a assistente fazer'; mandar.id = '30110000-0000-4000-8000-000000000002'; mandar.position = [px + 440, py + 220]; mandar.onError = 'continueRegularOutput';
  mandar.parameters.jsonBody = "={{ JSON.stringify((() => { const b = JSON.parse(JSON.stringify($('Webhook Evolution').first().json.body)); const p = $('Pedido: preparar').first().json; " +
    "b.data.key.id = String(b.data.key.id) + '-acao'; b.data.messageType = 'conversation'; " +
    "b.data.message = { conversation: 'A IA de atendimento me perguntou da cliente ' + (p.nome || '') + ' (telefone final ' + String(p.telefone || '').slice(-4) + '): «' + p.pergunta + '» Eu respondi: «' + p.resposta + '». Faz isso na agenda agora. Ela já recebeu a minha resposta: não manda outra mensagem pra ela.' }; return b; })()) }}";
  W.nodes.push({ id: '30110000-0000-4000-8000-000000000001', name: 'Pedido: é ação na agenda?', type: 'n8n-nodes-base.if', typeVersion: 2.2, position: [px + 220, py + 220],
    parameters: { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
      conditions: [{ id: 'acao', leftValue: E_ACAO, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' }, options: {} } }, mandar);
  W.connections[confirmarDona.name].main[0].push({ node: 'Pedido: é ação na agenda?', type: 'main', index: 0 });
  W.connections['Pedido: é ação na agenda?'] = { main: [[{ node: 'Pedido: mandar a assistente fazer', type: 'main', index: 0 }], []] };

  // ---------- 6. emoji de enfeite fora do repasse da resposta dela à cliente ----------
  trocar(W, 'Pedido: texto', 'jsCode', "if (p.tipo === 'orcamento_cabelo') {",
    "t = t.replace(/[\\u{1F338}\\u2728\\u{1F485}\\u{1F496}\\u{1F497}\\u{1F31F}\\u{1FAE1}]/gu, '').replace(/ {2,}/g, ' ').trim();\nif (p.tipo === 'orcamento_cabelo') {");
};
