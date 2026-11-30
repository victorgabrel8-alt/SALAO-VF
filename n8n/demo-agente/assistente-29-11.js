// Consertos da assistente da dona, 29/11/2026 (análise das conversas de 27 a 29/11; loja.json "assistente_29_11": true,
// depende de "assistente_consertos" e "pedido_numerado"; a Gleide não passa por aqui). Banco: supabase/086.
//
// 1. Cancelar o horário certo (Poly, 28/11): "tira a poly da agenda" cancelou os dois horários dela. Cliente com mais de
//    um horário e fala sem o dia: o banco recusa (NÃO CANCELEI) e a assistente pergunta qual. Depois que a dona viu a
//    pergunta (30 min), o cancelamento passa. Mensagem para a cliente dizendo "como você pediu" sem ela ter escrito
//    nada em 48 h não sai.
// 2. Resposta de uma cliente não vira resposta geral (27/11: "pode deixar 18h fixo todo mês" era só da Giuliane):
//    pergunta que fala de horário, encaixe, vaga, dia ou "pra ela" não é guardada.
// 3. Confirmação da véspera presa (Edinanda, 28/11): aviso sem resposta há mais de 24 h não segura mais o lembrete.
// 4. Pendência resolvida para de ser cobrada: IA pausada de vez para a cliente, ou a dona disse "da Poly já resolvemos".
// 5. Só agradeceu ("Ok obrigada", "Nada obrigada"): a assistente não responde.
// 6. Reclamação de cliente atendida pela outra profissional (Patricia, 29/11): o aviso 🔔 vai também para ela.
// 7. A conversa da assistente fica guardada no banco (o n8n guarda 24 h e o texto dos áudios se perdia).

module.exports = ({ node, ifNode, cond, workflow: W, assistenteWorkflow: A, ferramentasWorkflow: F, faltasWorkflow: FALTAS, pausaWorkflow: PAUSA, loja }) => {
  const achar = (wf, nome) => { const n = wf.nodes.find((x) => x.name === nome); if (!n) throw new Error('assistente-29-11: sem o nó ' + nome); return n; };
  const trocar = (wf, no, campo, de, para) => {
    const n = achar(wf, no);
    const atual = String(n.parameters[campo] || '');
    const vezes = atual.split(de).length - 1;
    if (vezes !== 1) throw new Error(`assistente-29-11: "${no}" mudou (esperava 1 vez, achei ${vezes}): ${de.slice(0, 60)}`);
    n.parameters[campo] = atual.split(de).join(para);
  };
  const SUPA_H = { parameters: [
    { name: 'apikey', value: '={{ $env.SUPABASE_SERVICE_KEY }}' },
    { name: 'Authorization', value: '=Bearer {{ $env.SUPABASE_SERVICE_KEY }}' },
  ] };
  const VERDADE = { type: 'boolean', operation: 'true', singleValue: true };

  // ---------- 1. cancelar o horário certo ----------
  const status = achar(A, 'status_atendimento');
  const ws = status.parameters.workflowInputs;
  // só o que ela escreveu agora (a memória tem os dias que a própria assistente falou e não serve de prova)
  ws.value.fala = "={{ (() => { try { return String($('Juntar mensagens').first().json.texto || '').slice(0, 1500); } catch (e) { return ''; } })() }}";
  if (!ws.schema.some((x) => x.id === 'fala')) ws.schema.push({ ...(ws.schema.find((x) => x.id === 'agendamento_id') || ws.schema[0]), id: 'fala', displayName: 'fala' });
  const entrada = F.nodes.find((n) => /executeWorkflowTrigger/.test(n.type));
  if (!entrada?.parameters?.workflowInputs?.values) throw new Error('assistente-29-11: a entrada das ferramentas mudou');
  if (!entrada.parameters.workflowInputs.values.some((x) => x.name === 'fala')) entrada.parameters.workflowInputs.values.push({ name: 'fala' });
  trocar(F, 'Montar chamada', 'jsCode',
    "funcao = 'n8n_assistente_status_agendamento';\n    args = { ...base, p_agendamento_id: ou(v('agendamento_id')), p_status: v('status'), p_valor: valor() };",
    "funcao = 'n8n_assistente_status_agendamento_v2';\n    args = { ...base, p_agendamento_id: ou(v('agendamento_id')), p_status: v('status'), p_valor: valor(), p_fala: v('fala'), p_visto: /cancel:ok/.test(v('pode_forcar')) };");
  // a dona já viu "NÃO CANCELEI" há menos de 30 min: o que ela responder agora vale
  trocar(A, 'Contexto', 'jsCode',
    "const podeForcarMes = (podeForcar + (mesVisto.length ? ' mes:' + mesVisto.join(',') : '')).trim();",
    "const cancelVisto = lista.some((f) => agora - f.em < 30 * 60e3 && /NÃO CANCELEI/.test(String(f.r || '')));\n" +
    "const podeForcarMes = (podeForcar + (mesVisto.length ? ' mes:' + mesVisto.join(',') : '') + (cancelVisto ? ' cancel:ok' : '')).trim();");
  // "como você pediu" para quem não pediu nada
  trocar(F, 'Envio: conferir', 'jsCode', 'return [{ json: { bloqueio, recado, telefone: tel,', [
    '// 7. assistente-29-11.js (Poly, 28/11): "foram cancelados como você pediu" para uma cliente que não tinha pedido nada.',
    '// (a conversa lida aqui vai até 30 h atrás: a conta usa 24 h)',
    "const dizQuePediu = /como (voce|vc|tu) (pediu|solicitou|queria)|conforme (voce |vc )?(pediu|solicitou)|a seu pedido/.test(n);",
    "if (!bloqueio && dizQuePediu && leuMsgs && !msgs.some((x) => x.direcao === 'entrada' && agora.diff(DateTime.fromISO(x.criado_em), 'hours').hours <= 24)) {",
    "  bloqueio = 'NÃO ENVIADO (nada chegou à cliente): o texto diz que a cliente pediu, mas ela não escreveu nada nas últimas 24 horas. Quem decidiu foi a dona. Tire essa parte, diga só o que mudou e mande de novo.';",
    '}',
    'return [{ json: { bloqueio, recado, telefone: tel,',
  ].join('\n'));

  // ---------- 2. resposta que era de uma cliente só não é guardada ----------
  trocar(W, 'Aprender: preparar', 'jsCode',
    'const guardar = o.guardar === true && !temPreco && pergunta.length >= 5 && resposta.length >= 2;',
    "// assistente-29-11.js: pergunta de agenda (horário, encaixe, vaga, dia) ou de uma cliente (\"pra ela\") é combinação daquela cliente\n" +
    "const perguntaDela = String($('Pedido: preparar').first().json.pergunta || '');\n" +
    "const soDela = /\\b(hor[aá]rios?|encaix\\w*|vaga|fixo|todo m[eê]s|toda semana|me atender|amanh[aã])\\b|\\b\\d{1,2} ?(h|hs|hrs?|horas)\\b|\\b\\d{1,2}:\\d{2}\\b|\\b\\d{1,2}\\/\\d{1,2}\\b|\\b(pra|para) ela\\b|\\bdela\\b/i.test(perguntaDela + ' ' + pergunta);\n" +
    'const guardar = o.guardar === true && !temPreco && !soDela && pergunta.length >= 5 && resposta.length >= 2;');

  // ---------- 3. confirmação da véspera: aviso velho sem resposta não segura ----------
  const lemb = achar(FALTAS, 'Lembretes para mandar');
  // só a loja com lembrete_duplo usa a função _c; as outras ficam como estão
  if (String(lemb.parameters.url).endsWith('rpc/n8n_lembretes_para_mandar_c')) lemb.parameters.url += '2';

  // ---------- 4. pendência resolvida sai da lista ----------
  trocar(A, 'Pedidos respondidos', 'jsCode', 'if (!tels.length && !mexidas.length) return [];', [
    '// assistente-29-11.js: IA pausada de vez para a cliente, ou a dona disse que já resolveu ("da Poly já resolvemos", "#27 resolvido")',
    "const SIM = (x) => /^(s|sim|true|1)/i.test(String(x || ''));",
    '// pausa de vez (não a de 12 h, nem o desfazer): a cliente é a do cliente_id, achada pelo final do telefone; sem o telefone,',
    '// só fecha se o primeiro nome dela bate com UM pedido aberto só (duas "Ana" abertas: não fecha nenhuma)',
    "const pausas = passos.filter((s) => s.action?.tool === 'pausar_ia' && ok(s) && SIM((s.action.toolInput || {}).sempre) && !SIM((s.action.toolInput || {}).desfazer)).map((s) => {",
    "  const e = s.action.toolInput || {}; const o = vistas.find((v) => e.cliente_id && v.cliente_id === e.cliente_id);",
    "  return { fim: o ? so(o.tel_final || o.telefone).slice(-4) : '', nome: nome1(e.cliente_nome) };",
    "}).filter((x) => x.fim.length === 4 || x.nome.length >= 3);",
    "const delaN = (() => { try { return String($('Juntar mensagens').first().json.texto || ''); } catch (e) { return ''; } })().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase();",
    '// "já resolvemos": vale por pedaço da frase (vírgula, ponto, "mas"), sem negação, e para o nome que vem depois de "a/da/com a/pra"',
    "const RESOLVE = /\\bja (resolv|acert|respondi|falei com ela)|\\bresolvid|\\bpode esquecer\\b|\\bdeixa (pra la|quieto)\\b|\\bnao precisa mais\\b/;",
    "const pedacos = delaN.split(/[,.;!?\\n]|\\bmas\\b|\\bporem\\b/).filter((x) => RESOLVE.test(x) && !/\\b(nao|nem|ainda nao)\\s+(foi |esta |ta |tinha |ficou |sido )*(resolv|acert)|\\bainda\\b/.test(x));",
    "const resolveu = pedacos.length > 0;",
    "const nomeNaFala = (nm) => nm.length >= 3 && pedacos.some((x) => new RegExp('\\\\b(a|da|com|pra|para)\\\\s+' + nm + '\\\\b').test(x));",
    "const numNaFala = (num) => !!num && pedacos.some((x) => new RegExp('#\\\\s?' + num + '\\\\b').test(x));",
    "let abertosNome = {}; try { for (const v of Object.values($('Ler pedidos abertos').first().json || {})) { try { const q = typeof v === 'string' ? JSON.parse(v) : v; if (q && q.pergunta && q.nome) abertosNome[nome1(q.nome)] = (abertosNome[nome1(q.nome)] || 0) + 1; } catch (e) {} } } catch (e) {}",
    "const fechaPorFala = (p) => { const nm = nome1(p.nome), t4 = so(p.telefone).slice(-4);",
    "  if (pausas.some((x) => (x.fim ? x.fim === t4 && (!x.nome || !nm || x.nome === nm) : x.nome === nm && abertosNome[nm] === 1))) return true;",
    "  return resolveu && (nomeNaFala(nm) || numNaFala(p.num)); };",
    'if (!tels.length && !mexidas.length && !pausas.length && !resolveu) return [];',
  ].join('\n'));
  trocar(A, 'Pedidos respondidos', 'jsCode', 'return tels.includes(t.slice(-8)) || ', 'return fechaPorFala(p) || tels.includes(t.slice(-8)) || ');

  // ---------- 5. só agradeceu: sem resposta ----------
  if (A.connections['Juntar mensagens']?.main?.[0]?.[0]?.node !== 'Marcar como lida') throw new Error('assistente-29-11: a saída de "Juntar mensagens" mudou');
  achar(A, 'Trava: liberar');
  const [jx, jy] = achar(A, 'Juntar mensagens').position;
  // só agradecimento puro: "sim/não/ok/certo" e número podem ser resposta a uma pergunta dela e continuam indo para a assistente
  const SO_AGRADECEU = "={{ (() => { const t = String($json.texto || ''); if (/^Ela mandou/i.test(t) || t.length > 60 || t.includes('?') || t.includes('[') || /\\d/.test(t)) return false; " +
    "const w = t.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().split(/[^a-z]+/).filter(Boolean); " +
    "const LEVES = new Set('nada muito por enquanto amem tchau ate mais de obrigada obrigado brigada brigado obg valeu vlw'.split(' ')); " +
    "return w.length > 0 && w.every((x) => LEVES.has(x)) && w.some((x) => /^(obrigad[ao]|brigad[ao]|obg|valeu|vlw)$/.test(x)); })() }}";
  A.nodes.push(ifNode('Só agradeceu?', [jx + 150, jy + 160], [cond('ag1', SO_AGRADECEU, VERDADE)]));
  A.connections['Juntar mensagens'] = { main: [[{ node: 'Só agradeceu?', type: 'main', index: 0 }]] };
  A.connections['Só agradeceu?'] = { main: [[{ node: 'Trava: liberar', type: 'main', index: 0 }], [{ node: 'Marcar como lida', type: 'main', index: 0 }]] };

  // ---------- 6. reclamação de cliente da outra profissional: o aviso vai também para ela ----------
  const sp = loja && loja.segunda_profissional;
  if (sp && sp.id && sp.telefone && PAUSA) {
    const aviso = PAUSA.nodes.find((x) => /^Avisar a .* \(WhatsApp\)$/.test(x.name));
    // o aviso tem dois jeitos: o antigo monta o texto no próprio envio (number: $json.alerta); o da main recebe { numero, texto } do "Montar aviso"
    const montarAviso = PAUSA.nodes.find((x) => /^Montar aviso à /.test(x.name));
    const corpoAviso = String((aviso && aviso.parameters.jsonBody) || '');
    const jeitoAntigo = corpoAviso.includes('number: $json.alerta,'), jeitoNovo = !!montarAviso && corpoAviso.includes('number: $json.numero, text: $json.texto');
    if (!aviso || (!jeitoAntigo && !jeitoNovo)) throw new Error('assistente-29-11: o aviso da pausa mudou');
    if (!PAUSA.connections[aviso.name]?.main?.[0]) throw new Error('assistente-29-11: o aviso da pausa não tem saída');
    const QUEM = 'Aviso: quem atendeu?', E_DELA = 'Aviso: foi a ' + sp.nome + '?', MANDAR = 'Aviso: mandar à ' + sp.nome;
    const [ax, ay] = aviso.position;
    // os nós ficam acima do aviso para rodarem antes da "Resposta" (o subworkflow devolve o último nó que rodou)
    const copia = JSON.parse(JSON.stringify(aviso));
    copia.name = MANDAR; copia.id = '29110000-0000-4000-8000-000000000003'; copia.position = [ax + 500, ay - 320];
    const telDela = String(sp.telefone).replace(/\D/g, '');
    copia.parameters.jsonBody = jeitoAntigo ? copia.parameters.jsonBody.split('number: $json.alerta,').join("number: '" + telDela + "',")
      : "={{ JSON.stringify({ number: '" + telDela + "', text: $('" + montarAviso.name + "').first().json.texto }) }}";
    copia.onError = 'continueRegularOutput';
    PAUSA.nodes.push(
      node(QUEM, 'n8n-nodes-base.httpRequest', 4.2, [ax, ay - 320], {
        method: 'GET',
        // o último horário dela nos últimos 14 dias (ou o de hoje): quem atendeu é quem precisa saber da reclamação
        url: "={{ $env.SUPABASE_URL }}/rest/v1/agendamentos?select=profissional_id&empresa_id=eq." + loja.empresa_id +
          "&cliente_id=eq.{{ $('Supabase: pausar IA').first().json.id }}&status=in.(agendado,realizado)" +
          "&inicio=gte.{{ $now.minus({ days: 14 }).toUTC().toISO() }}&inicio=lte.{{ $now.plus({ hours: 12 }).toUTC().toISO() }}&order=inicio.desc&limit=1",
        sendHeaders: true, headerParameters: SUPA_H, options: { timeout: 10000 },
      }, { alwaysOutputData: true, onError: 'continueRegularOutput', executeOnce: true }),
      ifNode(E_DELA, [ax + 250, ay - 320], [cond('pf1', "={{ $json.profissional_id === '" + sp.id + "' }}", VERDADE)]),
      copia,
    );
    PAUSA.connections[aviso.name].main[0].push({ node: QUEM, type: 'main', index: 0 });
    PAUSA.connections[QUEM] = { main: [[{ node: E_DELA, type: 'main', index: 0 }]] };
    PAUSA.connections[E_DELA] = { main: [[{ node: MANDAR, type: 'main', index: 0 }], []] };
  }

  // ---------- 7. a conversa fica guardada ----------
  achar(A, 'Conferir resposta');
  if (!A.connections['Conferir resposta']?.main?.[0]) throw new Error('assistente-29-11: "Conferir resposta" sem saída');
  const [cx, cy] = achar(A, 'Conferir resposta').position;
  A.nodes.push(node('Guardar a conversa', 'n8n-nodes-base.httpRequest', 4.2, [cx + 200, cy + 620], {
    method: 'POST', url: '={{ $env.SUPABASE_URL }}/rest/v1/rpc/n8n_assistente_guardar_conversa', sendHeaders: true, headerParameters: SUPA_H,
    sendBody: true, specifyBody: 'json',
    jsonBody: "={{ JSON.stringify({ p_empresa_id: '" + loja.empresa_id + "', p_numero: $('Extrair dados').first().json.numero, " +
      "p_ela: (() => { try { return String($('Juntar mensagens').first().json.texto || ''); } catch (e) { return ''; } })(), " +
      "p_resposta: String($('Conferir resposta').first().json.texto || ''), " +
      "p_ferramentas: (() => { try { return ($('Agente assistente').first().json.intermediateSteps || []).map((s) => ({ t: s.action?.tool, a: s.action?.toolInput, r: String(typeof s.observation === 'string' ? s.observation : JSON.stringify(s.observation || '')).slice(0, 600) })); } catch (e) { return []; } })() }) }}",
    options: { timeout: 10000 },
  }, { onError: 'continueRegularOutput', alwaysOutputData: true, executeOnce: true }));
  A.connections['Conferir resposta'].main[0].push({ node: 'Guardar a conversa', type: 'main', index: 0 });

  // ---------- 8. baixas que acumulavam no resumo da noite ----------
  // 29/11: a lista "Ainda sem baixa" crescia todo dia (5 horários há dois dias) e trazia as clientes da Duda para a
  // Caroline. Dar baixa sozinha não dá: "veio" gera o voucher do gel para a cliente. Então: a dona vê só as de hoje e
  // de ontem (as mais antigas viram uma linha com a quantidade), e as da outra profissional vão para ela, na mesma hora.
  const montarResumo = FALTAS.nodes.find((x) => x.name === 'Resumo: montar');
  if (montarResumo) {
    const DELA = sp && sp.id && sp.telefone ? String(sp.nome || '').trim().split(/\s+/)[0] : '';
    trocar(FALTAS, 'Resumo: montar', 'jsCode', 'if (!temAmanha && !semBaixa.length) return [];', [
      'const DELA = ' + JSON.stringify(DELA.toLowerCase()) + ';',
      "const minhas = semBaixa.filter((b) => !DELA || String(b.prof || '').trim().split(/\\s+/)[0].toLowerCase() !== DELA);",
      'const recentes = minhas.filter((b) => b.ini >= hoje.minus({ days: 1 })), antigas = minhas.length - recentes.length;',
      'if (!temAmanha && !recentes.length) return [];',
    ].join('\n'));
    trocar(FALTAS, 'Resumo: montar', 'jsCode', 'if (semBaixa.length) {', 'if (recentes.length || antigas) {');
    trocar(FALTAS, 'Resumo: montar', 'jsCode', 'for (const b of semBaixa) linhas.push(', 'for (const b of recentes) linhas.push(');
    trocar(FALTAS, 'Resumo: montar', 'jsCode', "linhas.push('Se alguma faltou, me fala que eu anoto.');",
      "if (antigas) linhas.push('+ ' + antigas + (antigas === 1 ? ' mais antiga' : ' mais antigas') + ' sem baixa (estão no app).');\n" +
      "  linhas.push('Me fala quem veio e quem faltou (ou \"todas vieram\") que eu dou baixa.');");

    const modeloEnvio = FALTAS.nodes.find((x) => x.name === 'Equipe: mandar agenda');
    const modeloMem = FALTAS.nodes.find((x) => x.name === 'Equipe: agenda na memória');
    if (DELA && modeloEnvio && modeloMem) {
      const gatilho = 'Toda noite (resumo de amanhã)';
      if (!FALTAS.connections[gatilho]?.main?.[0]) throw new Error('assistente-29-11: o gatilho do resumo da noite mudou');
      if (!JSON.stringify(modeloMem.parameters).includes('Equipe: agendas uma por uma')) throw new Error('assistente-29-11: a memória da agenda da equipe mudou');
      const LER = 'Baixas da ' + sp.nome + ': ler', MONTAR = 'Baixas da ' + sp.nome + ': montar', MANDAR = 'Baixas da ' + sp.nome + ': mandar', MEM = 'Baixas da ' + sp.nome + ': memória';
      const y = 3500;
      const envio = JSON.parse(JSON.stringify(modeloEnvio)); envio.name = MANDAR; envio.id = '29110000-0000-4000-8000-000000000013'; envio.position = [720, y];
      const mem = JSON.parse(JSON.stringify(modeloMem)); mem.name = MEM; mem.id = '29110000-0000-4000-8000-000000000014'; mem.position = [960, y];
      mem.parameters = JSON.parse(JSON.stringify(mem.parameters).split('Equipe: agendas uma por uma').join(MONTAR));
      FALTAS.nodes.push(
        node(LER, 'n8n-nodes-base.httpRequest', 4.2, [240, y], {
          method: 'GET',
          // os horários dela que já começaram (há 30 min ou mais, até anteontem) e continuam "agendado"
          url: "={{ $env.SUPABASE_URL }}/rest/v1/agendamentos?select=inicio,clientes(nome)&empresa_id=eq." + loja.empresa_id + '&profissional_id=eq.' + sp.id +
            "&status=eq.agendado&order=inicio&inicio=gte.{{ $now.setZone('America/Cuiaba').startOf('day').minus({ days: 2 }).toUTC().toISO() }}&inicio=lt.{{ $now.minus({ minutes: 30 }).toUTC().toISO() }}",
          sendHeaders: true, headerParameters: SUPA_H, options: { timeout: 15000 },
        }, { alwaysOutputData: true, onError: 'continueRegularOutput', executeOnce: true }),
        node(MONTAR, 'n8n-nodes-base.code', 2, [480, y], { jsCode: [
          "const TZ = 'America/Cuiaba', NL = String.fromCharCode(10);",
          "const hoje = DateTime.now().setZone(TZ).startOf('day');",
          "const lista = $input.all().map((i) => i.json).filter((a) => a && a.inicio).map((a) => ({ ini: DateTime.fromISO(a.inicio).setZone(TZ), nome: (a.clientes && a.clientes.nome) || 'sem nome' })).sort((x, y) => x.ini - y.ini);",
          'if (!lista.length) return [];',
          "const curto = (n) => { const p = String(n).trim().split(/\\s+/); return p.slice(0, /^(d[aeo]s?|e)$/i.test(p[1] || '') ? 3 : 2).join(' '); };",
          "const quando = (d) => (d >= hoje ? 'hoje' : d >= hoje.minus({ days: 1 }) ? 'ontem' : d.toFormat('dd/LL')) + ' ' + d.toFormat('HH:mm');",
          "const texto = ['🕒 *" + sp.nome + ", sem baixa:*', ...lista.map((b) => quando(b.ini) + '  ' + curto(b.nome)), 'Me fala quem veio e quem faltou (ou \"todas vieram\") que eu dou baixa.'].join(NL);",
          "return [{ json: { tel: '" + String(sp.telefone).replace(/\D/g, '') + "', texto } }];",
        ].join('\n') }),
        envio, mem,
      );
      FALTAS.connections[gatilho].main[0].push({ node: LER, type: 'main', index: 0 });
      FALTAS.connections[LER] = { main: [[{ node: MONTAR, type: 'main', index: 0 }]] };
      FALTAS.connections[MONTAR] = { main: [[{ node: MANDAR, type: 'main', index: 0 }]] };
      FALTAS.connections[MANDAR] = { main: [[{ node: MEM, type: 'main', index: 0 }]] };
    }
  }
};
