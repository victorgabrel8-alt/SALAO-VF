// Avisos da equipe (loja.json "avisos_equipe": true, com "resumo_noite"; a Gleide não passa por aqui). Pedido da Caroline,
// 26/11/2026: "a IA não está passando pra Eduarda os agendamentos que ela tem feito... eu tenho que olhar conversa por
// conversa pra estar comunicando ela".
//
// O banco anota cada horário da profissional criado, mudado ou cancelado, por quem for (supabase/082: gatilho em
// agendamentos, fila avisos_equipe, quem recebe em empresas.config.avisos_equipe). Aqui, no fluxo "IA - Faltas e avisos":
//   1. a cada 2 min, os avisos prontos saem pelo número do studio para o WhatsApp dela, com texto pronto (sem Gemini),
//      entram na memória da assistente (se ela responder, a assistente sabe do que se trata) e saem da fila;
//   2. junto do resumo da noite da dona, cada uma recebe a agenda de amanhã só dela (sem ninguém marcado, nada sai).

module.exports = ({ faltasWorkflow: wf }) => {
  const achar = (nome) => { const n = wf.nodes.find((x) => x.name === nome); if (!n) throw new Error(`avisos-da-equipe: não achei "${nome}"`); return n; };
  const copia = (deNome, nome, id) => { const n = JSON.parse(JSON.stringify(achar(deNome))); n.name = nome; n.id = id; return n; };
  const supaH = { parameters: [{ name: 'apikey', value: '={{ $env.SUPABASE_SERVICE_KEY }}' }, { name: 'Authorization', value: '=Bearer {{ $env.SUPABASE_SERVICE_KEY }}' }] };
  const seguir = { onError: 'continueRegularOutput', alwaysOutputData: true };
  const rpc = (id, name, position, funcao, corpo, extra = {}) => ({ id, name, type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2, position, ...seguir, ...extra,
    parameters: { method: 'POST', url: `={{ $env.SUPABASE_URL }}/rest/v1/rpc/${funcao}`, sendHeaders: true, headerParameters: supaH,
      sendBody: true, specifyBody: 'json', jsonBody: `={{ JSON.stringify(${corpo}) }}`, options: { timeout: 15000 } } });
  const UM_POR_UM = "return $input.all().map((i) => i.json).filter((x) => x && x.tel && x.texto).map((json) => ({ json }));";
  // o envio e a memória copiam os do aviso de mudança, que já falam com a dona pelo número do studio
  const envio = achar('Avisar a mudança');
  if (!/number: \$json\.tel, text: \$json\.texto/.test(envio.parameters.jsonBody)) throw new Error('avisos-da-equipe: o envio do aviso de mudança mudou');
  const mem = achar('Guardar a mudança na memória');
  if (!String(mem.parameters.list).includes("$('Mensagem da mudança').item.json.tel")) throw new Error('avisos-da-equipe: a memória do aviso de mudança mudou');
  const memoriaDe = (no, nome, id, pos) => {
    const m = copia('Guardar a mudança na memória', nome, id);
    m.parameters.list = m.parameters.list.split("$('Mensagem da mudança').item.json.tel").join(`$('${no}').item.json.tel`);
    m.parameters.messageData = `={{ JSON.stringify({ type: 'ai', data: { content: $('${no}').item.json.texto, tool_calls: [], invalid_tool_calls: [], additional_kwargs: {}, response_metadata: {} } }) }}`;
    m.position = pos; return m;
  };
  const y = 3000;

  // ---------- 1. aviso na hora ----------
  const mandar = copia('Avisar a mudança', 'Equipe: mandar', 'e9a1b2c3-0000-4000-8000-000000000003');
  mandar.position = [720, y]; mandar.onError = 'continueRegularOutput'; mandar.alwaysOutputData = true;
  wf.nodes.push(
    { id: 'e9a1b2c3-0000-4000-8000-000000000001', name: 'Equipe: a cada 2 min', type: 'n8n-nodes-base.scheduleTrigger', typeVersion: 1.2, position: [0, y],
      parameters: { rule: { interval: [{ field: 'minutes', minutesInterval: 2 }] } } },
    rpc('e9a1b2c3-0000-4000-8000-000000000002', 'Equipe: avisos a mandar', [240, y], 'n8n_avisos_equipe_para_mandar', '{ p_empresa_id: $env.EMPRESA_ID }', { executeOnce: true }),
    { id: 'e9a1b2c3-0000-4000-8000-000000000004', name: 'Equipe: um por um', type: 'n8n-nodes-base.code', typeVersion: 2, position: [480, y], parameters: { jsCode: UM_POR_UM } },
    mandar,
    rpc('e9a1b2c3-0000-4000-8000-000000000005', 'Equipe: tirar da fila', [960, y], 'n8n_avisos_equipe_enviado',
      "{ p_id: $('Equipe: um por um').item.json.id, p_ok: !!($json.key && $json.key.id), p_resultado: $json.key && $json.key.id ? null : JSON.stringify($json.error || $json).slice(0, 300) }"),
    memoriaDe('Equipe: um por um', 'Equipe: memória da assistente', 'e9a1b2c3-0000-4000-8000-000000000006', [1200, y]),
  );
  // a ordem: o "Equipe: um por um" põe "id" em cada item; o envio olha $json.tel / $json.texto
  wf.connections['Equipe: a cada 2 min'] = { main: [[{ node: 'Equipe: avisos a mandar', type: 'main', index: 0 }]] };
  wf.connections['Equipe: avisos a mandar'] = { main: [[{ node: 'Equipe: um por um', type: 'main', index: 0 }]] };
  wf.connections['Equipe: um por um'] = { main: [[{ node: 'Equipe: mandar', type: 'main', index: 0 }]] };
  wf.connections['Equipe: mandar'] = { main: [[{ node: 'Equipe: tirar da fila', type: 'main', index: 0 }]] };
  wf.connections['Equipe: tirar da fila'] = { main: [[{ node: 'Equipe: memória da assistente', type: 'main', index: 0 }]] };

  // ---------- 2. agenda de amanhã de cada uma, junto do resumo da noite ----------
  const gatilho = 'Toda noite (resumo de amanhã)';
  achar(gatilho);
  const mandarAgenda = copia('Avisar a mudança', 'Equipe: mandar agenda', 'e9a1b2c3-0000-4000-8000-000000000009');
  mandarAgenda.position = [720, y + 200];
  wf.nodes.push(
    rpc('e9a1b2c3-0000-4000-8000-000000000007', 'Equipe: agenda de amanhã', [240, y + 200], 'n8n_agenda_amanha_equipe', '{ p_empresa_id: $env.EMPRESA_ID }', { executeOnce: true }),
    { id: 'e9a1b2c3-0000-4000-8000-000000000008', name: 'Equipe: agendas uma por uma', type: 'n8n-nodes-base.code', typeVersion: 2, position: [480, y + 200], parameters: { jsCode: UM_POR_UM } },
    mandarAgenda,
    memoriaDe('Equipe: agendas uma por uma', 'Equipe: agenda na memória', 'e9a1b2c3-0000-4000-8000-00000000000a', [960, y + 200]),
  );
  const saida = (wf.connections[gatilho] = wf.connections[gatilho] || { main: [[]] });
  saida.main[0].push({ node: 'Equipe: agenda de amanhã', type: 'main', index: 0 });
  wf.connections['Equipe: agenda de amanhã'] = { main: [[{ node: 'Equipe: agendas uma por uma', type: 'main', index: 0 }]] };
  wf.connections['Equipe: agendas uma por uma'] = { main: [[{ node: 'Equipe: mandar agenda', type: 'main', index: 0 }]] };
  wf.connections['Equipe: mandar agenda'] = { main: [[{ node: 'Equipe: agenda na memória', type: 'main', index: 0 }]] };
};
