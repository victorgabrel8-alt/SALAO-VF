// Consertos da assistente da dona, 02/12/2026 (conversa da Caroline de 01/12 19h a 02/12 14h; loja.json
// "assistente_02_12": true, depois de "assistente_30_11"; a Gleide não passa por aqui).
//
// 1. Reclamação passada à dona e sem resposta (Patricia, 29/11): o aviso 🔔 saiu na hora e ninguém respondeu à cliente
//    por três dias. O resumo da noite passa a lembrar quem foi passada para ela e continua sem resposta (supabase/087).
// 2. A assistente pausou a IA de uma cliente por 30 dias sem a dona pedir: pausar_ia só quando ela pediu.
// 3. Ordem sobre UMA cliente virou regra geral ("clientes que reagendam muito..."): guardar_regra só quando ela pediu regra.
// 4. chamar_cliente com o pedido "verificar histórico de conversa" mandou mensagem à cliente: leitura não é recado.
// 5. A confirmação da véspera saía de um texto fixo, sem o serviço, sem o endereço e sem os recados que a Caroline ditou
//    (regra 9 dela): o texto agora leva o serviço, o endereço do cadastro com a referência e os recados (loja.json
//    "confirmacao_vespera").
// 6. Repasse da resposta dela à cliente saiu "2496 parcelado ou 2avista": o valor vai escrito por inteiro.

module.exports = ({ node, workflow: W, ferramentasWorkflow: F, faltasWorkflow: FALTAS, loja }) => {
  const achar = (wf, nome) => { const n = wf.nodes.find((x) => x.name === nome); if (!n) throw new Error('assistente-02-12: sem o nó ' + nome); return n; };
  const trocar = (wf, no, campo, de, para) => {
    const n = achar(wf, no);
    const atual = String(n.parameters[campo] || '');
    const vezes = atual.split(de).length - 1;
    if (vezes !== 1) throw new Error(`assistente-02-12: "${no}" mudou (esperava 1 vez, achei ${vezes}): ${de.slice(0, 60)}`);
    n.parameters[campo] = atual.split(de).join(para);
  };

  // ---------- 1. passada para a dona e sem resposta: entra no resumo da noite ----------
  if (FALTAS.nodes.some((x) => x.name === 'Resumo: montar')) {
    const LER = 'Resumo: passadas sem resposta';
    if (FALTAS.connections['Resumo: sem baixa']?.main?.[0]?.[0]?.node !== 'Resumo: config') throw new Error('assistente-02-12: a ordem do resumo da noite mudou');
    const [sx, sy] = achar(FALTAS, 'Resumo: sem baixa').position;
    FALTAS.nodes.push(node(LER, 'n8n-nodes-base.httpRequest', 4.2, [sx + 240, sy], {
      method: 'POST', url: '={{ $env.SUPABASE_URL }}/rest/v1/rpc/n8n_passadas_sem_resposta', sendHeaders: true,
      headerParameters: { parameters: [{ name: 'apikey', value: '={{ $env.SUPABASE_SERVICE_KEY }}' }, { name: 'Authorization', value: '=Bearer {{ $env.SUPABASE_SERVICE_KEY }}' }] },
      sendBody: true, specifyBody: 'json', jsonBody: "={{ JSON.stringify({ p_empresa_id: '" + loja.empresa_id + "' }) }}", options: { timeout: 15000 },
    }, { alwaysOutputData: true, onError: 'continueRegularOutput', executeOnce: true }));
    FALTAS.connections['Resumo: sem baixa'] = { main: [[{ node: LER, type: 'main', index: 0 }]] };
    FALTAS.connections[LER] = { main: [[{ node: 'Resumo: config', type: 'main', index: 0 }]] };
    trocar(FALTAS, 'Resumo: montar', 'jsCode', 'if (!temAmanha && !recentes.length) return [];', [
      '// assistente-02-12.js: clientes que a IA passou para a dona (reclamação, pediu para falar com ela) e ninguém respondeu',
      "const passadas = (() => { try { return $('" + LER + "').all().map((i) => i.json).filter((x) => x && x.nome && x.quando && DateTime.fromISO(String(x.quando)).isValid); } catch (e) { return []; } })();",
      'if (!temAmanha && !recentes.length && !passadas.length) return [];',
    ].join('\n'));
    trocar(FALTAS, 'Resumo: montar', 'jsCode', 'const faltas = [];', [
      'if (passadas.length) {',
      "  if (linhas.length) linhas.push('');",
      "  linhas.push('🔔 *Passei pra você e a cliente segue sem resposta:*');",
      "  for (const x of passadas) linhas.push(DateTime.fromISO(x.quando).setZone(TZ).setLocale('pt-BR').toFormat('ccc dd/LL HH:mm').replace('.', '') + '  ' + curto(x.nome) + (x.motivo ? ' — ' + String(x.motivo).slice(0, 90) : ''));",
      "  linhas.push('Me fala o que eu respondo, ou fala com ela direto.');",
      '}',
      'const faltas = [];',
    ].join('\n'));
    // com cliente esperando resposta, o resumo não termina em "Está tudo completo"
    trocar(FALTAS, 'Resumo: montar', 'jsCode', 'else if (temAmanha) linhas.push(', 'else if (temAmanha && !passadas.length) linhas.push(');
  }

  // ---------- 2 e 3. pausa e regra só quando ELA pediu ----------
  trocar(F, 'Montar chamada', 'jsCode', '// Antes de gravar ou enviar: o id é mesmo da cliente', [
    '// assistente-02-12.js: pausar a IA de uma cliente e guardar regra são decisões dela, ditas nesta mensagem',
    "{ const f = v('fala').normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().trim();",
    '  // só "sim", "pode", "uhum": é a resposta dela a uma pergunta da assistente ("Quer que eu pause?", "Guardo como regra?")',
    "  const disseSim = /^(sim|ss?|pode|pode sim|isso|isso mesmo|ok|claro|quero|uhum|aham|faz isso|por favor|pode (pausar|guardar))[ .!]*$/.test(f);",
    '  // a trava é larga de propósito: na dúvida não grava e a assistente PERGUNTA (um "sim" dela resolve); nunca some calada',
    "  const PAUSA = /\\bpau[sz]|\\bpar[ae]m? (de|com)\\b|\\b(nao|n) (e pra |precisa |vai )?(voce )?(respond|fal|mand|atend|cham)|\\beu (mesma |que |vou |ja )*(assum|respond|fal|atend|cuid|resolv|convers)|\\b(assumi|vou assumir)\\b|\\bdeixa\\b.{0,20}\\b(comigo|que eu)\\b|\\be comigo\\b|\\b(deslig|desativ|tir|bloque|silenci|ignor)[a-z]*\\b|\\bsem a ia\\b/;",
    "  if (f && !disseSim && v('acao') === 'pausar_ia' && !sim('desfazer') && !PAUSA.test(f))",
    "    return [{ json: { pergunte: 'a IA NÃO foi pausada: ela não pediu pausa nesta mensagem. Não diga que pausou. Se o assunto é uma cliente com problema que ela vai resolver, termine a resposta com \"Quer que eu pause a IA pra ' + (v('cliente_nome') || 'ela') + '?\"; senão, não fale de pausa.' } }];",
    "  const REGRA = /\\bsempre\\b|\\bnunca\\b|\\bjamais\\b|\\ba partir de\\b|\\bem diante\\b|\\bdaqui (pra|para) (a )?frente|\\btod[ao]s? (vez|as vezes|mundo|clientes?|dia|semana|mes|segunda|terca|quarta|quinta|sexta|sabado|domingo|as |os )|\\b(qualquer|nenhuma?|ninguem)\\b|\\bclientes? (nova|que)\\b|\\bas clientes\\b|\\b(de|na|toda) (segunda|terca|quarta|quinta|sexta)\\b|\\b(sabado|domingo)s?\\b|\\bem (janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)\\b|\\bregras?\\b|\\bpadrao\\b|\\bnao .{0,20}\\bmais\\b|\\b(quando|se) (uma|a|alguma|as|qualquer|alguem)\\b|\\b(guarda|grava|aprend|anota|lembra|memoriza|salva|nao esquec|fica combinado)/;",
    "  if (f && !disseSim && v('acao') === 'guardar_regra' && !REGRA.test(f))",
    "    return [{ json: { pergunte: 'REGRA NÃO GUARDADA: nesta mensagem ela deu uma ordem sobre um caso, não pediu regra. Ordem sobre uma cliente só: não guarde e não fale de regra. Só se a frase dela vale para todas as clientes, termine a resposta com \"Guardo isso como regra?\".' } }];",
    '}',
    '// Antes de gravar ou enviar: o id é mesmo da cliente',
  ].join('\n'));

  // ---------- 4. leitura não é recado ----------
  trocar(F, 'Envio: conferir', 'jsCode', 'return [{ json: { bloqueio, recado, telefone: tel,', [
    '// 9. assistente-02-12.js (Kauanny): o pedido "verificar histórico de conversa" virou mensagem para a cliente',
    '// (pedido de verdade que cair aqui volta como NÃO ENVIADO e a assistente reescreve: não some calado)',
    "if (!bloqueio && !/\\b(com|se|pra|para) ela\\b/.test(n) && /^(preciso |vou |para )?(verific|chec|confer|confir|ver\\b|veja|consult|ler\\b|leia|olhar|busc|pux|analis|revis)[a-z]*\\b.{0,45}\\b(historico|conversas?)\\b|^historico\\b/.test(n.trim())) {",
    "  bloqueio = 'NÃO ENVIADO (nada chegou à cliente): isso é uma leitura, não um recado. A conversa dela está em buscar_cliente (conversa_recente). Se era um recado, escreva o que é para dizer à cliente e mande de novo.';",
    '}',
    'return [{ json: { bloqueio, recado, telefone: tel,',
  ].join('\n'));

  // ---------- 5. confirmação da véspera com o serviço, o endereço e os recados dela ----------
  const cv = loja.confirmacao_vespera;
  if (cv) {
    trocar(FALTAS, 'Mensagem do lembrete', 'jsCode',
      "'. Passando para confirmar o seu horário com a ' + comQuem + ' ' + quando(l.inicio) + '. Posso confirmar a sua presença?';", [
        "'. Passando para confirmar o seu horário' + (SERV(l) ? ' de ' + SERV(l) : '') + ' com a ' + comQuem + ' ' + quando(l.inicio) + '.'",
        "      + (END(l) ? NL + '📍 ' + END(l) + (REFERENCIA ? ' (' + REFERENCIA + ')' : '') + '.' : '') + (RECADOS ? NL + RECADOS : '') + NL + 'Posso confirmar a sua presença?';",
      ].join('\n'));
    trocar(FALTAS, 'Mensagem do lembrete', 'jsCode', 'const COM = new Map(', [
      'const NL = String.fromCharCode(10), REFERENCIA = ' + JSON.stringify(String(cv.referencia || '').trim()) + ', RECADOS = ' + JSON.stringify(String(cv.recados || '').trim()) + ';',
      '// atendimento online não leva endereço',
      "const SERV = (l) => String(l.servico || '').trim(), END = (l) => (l.online ? '' : String(l.endereco || '').trim().replace(/\\.$/, ''));",
      'const COM = new Map(',
    ].join('\n'));
  }

  // ---------- 6. valor repassado escrito por inteiro ----------
  trocar(W, 'Pedido: preparar', 'jsCode', 'Se ela escreveu um valor, passe esse valor exatamente como ela escreveu, sem calcular, arredondar nem acrescentar desconto ou parcela.',
    'Se ela escreveu um valor, passe o mesmo valor escrito por inteiro e com R$ ("2496 parcelado" vira "R$ 2.496 parcelado"; número abreviado ao lado de um valor em milhares, como "2 à vista", é em mil: "R$ 2.000 à vista"), sem calcular, arredondar nem acrescentar desconto ou parcela.');
};
