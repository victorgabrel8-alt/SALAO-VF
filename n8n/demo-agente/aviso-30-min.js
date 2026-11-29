// Aviso de 30 min à Gleide (pedido do Victor, 28/11/2026): 30 minutos antes de cada horário da agenda a IA manda uma
// mensagem para a dona com a cliente, a hora e o que ela quer. Se depois de alguns minutos ela ainda NÃO leu, vai uma
// segunda mensagem curta de reforço. Se leu, não vai nada. (A ligação pelo WhatsApp ficou de fora: a Evolution 2.3.7
// responde ao /call/offer mas não liga, e versão antiga põe o número do salão em risco. Victor, 29/11/2026.)
//
// A cada 1 min: lê os horários "agendado" que começam nos próximos 33 min e, para cada um (e cada número avisado):
//   - ainda sem aviso                          -> manda a mensagem e guarda o id dela no Redis (aviso30:<agendamento>:<número>)
//   - aviso mandado há espera_min ou mais      -> pergunta à Evolution o status da mensagem: lida = fim; não lida = reforço, fim
// Horário marcado em cima da hora (menos de 30 min) recebe o aviso na hora.
// Precisa de DATABASE_SAVE_MESSAGE_UPDATE "true" na Evolution (é o que guarda entregue/lida). Se a dona desligar a
// confirmação de leitura no WhatsApp dela, nunca aparece "lida" e o reforço vai sempre.
//
// Liga e desliga no banco, sem publicar de novo:
//   empresas.config.aviso_30min = { "ligado": true, "numeros": ["5566…"], "espera_min": 5 }
//   numeros vazio = os números da assistente (a dona). Para testar, pôr só o número do Victor.
//
// Uso (em n8n/demo-agente):  node aviso-30-min.js            -> gera workflow-aviso-30-min.json
//                            node aviso-30-min.js --enviar   -> cria/atualiza no n8n e ativa (id em .workflow-aviso-30-min-id)
const fs = require('fs');
const path = require('path');
const dir = __dirname;
const env = Object.fromEntries(fs.readFileSync(path.join(dir, '.env'), 'utf8').split(/\r?\n/).filter((l) => /^[A-Z0-9_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));

let n = 0;
const node = (name, type, typeVersion, position, parameters, extra = {}) => ({ id: `0a0d3000-0000-4000-8000-${String(++n).padStart(12, '0')}`, name, type, typeVersion, position, parameters, ...extra });
const main = (...nomes) => ({ main: [nomes.map((nome) => ({ node: nome, type: 'main', index: 0 }))] });
const ramos = (sim, nao) => ({ main: [sim ? [{ node: sim, type: 'main', index: 0 }] : [], nao ? [{ node: nao, type: 'main', index: 0 }] : []] });
const se = (name, position, expr) => node(name, 'n8n-nodes-base.if', 2.2, position, {
  conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
    conditions: [{ id: name, leftValue: expr, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' },
  options: {},
});
const supaHeaders = { parameters: [{ name: 'apikey', value: '={{ $env.SUPABASE_SERVICE_KEY }}' }, { name: 'Authorization', value: '=Bearer {{ $env.SUPABASE_SERVICE_KEY }}' }] };
const evoHeaders = { parameters: [{ name: 'apikey', value: '={{ $env.EVOLUTION_API_KEY }}' }] };
const REDIS = { redis: { id: env.N8N_REDIS_CRED_ID || '', name: 'Redis local' } };
const PREFIXO = 'aviso30';

// horários -> um item por (horário, número avisado), com o texto pronto
const MONTAR = String.raw`
const TZ = 'America/Cuiaba';
const cfg = ($('Config').first().json || {}).aviso || {};
if (cfg.ligado !== true) return [];
let numeros = [].concat(cfg.numeros || []).map((s) => String(s).replace(/\D/g, '')).filter(Boolean);
if (!numeros.length) numeros = ($env.ASSISTENTE_NUMEROS || '5566999596740').split(',').map((s) => s.trim()).filter(Boolean);
const agora = Date.now();
const saida = [];
for (const a of $('Agendamentos').all().map((i) => i.json).filter((x) => x && x.id && x.inicio)) {
  const minutos = Math.round((Date.parse(a.inicio) - agora) / 60000);
  if (minutos < 1 || minutos > 33) continue;
  const hora = new Date(a.inicio).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: TZ }).replace(':', 'h');
  const cli = a.clientes || {};
  // nome de contato do WhatsApp às vezes vem enfeitado: só letras, espaços e acentos
  const nome = String(cli.nome || '').normalize('NFKC').replace(/[^\p{L}\s'.-]/gu, ' ').replace(/\s+/g, ' ').trim() || 'cliente sem nome';
  const servico = String((a.servicos || {}).nome || 'horário').trim();
  const online = /online/i.test(servico);
  const tel = String(cli.telefone || '').replace(/\D/g, '');
  const obs = String(a.observacoes || '').split('\n')[0].trim();
  const linhas = [
    'Daqui a ' + minutos + ' min, às ' + hora + ': ' + nome + ' (' + servico + ').',
    obs ? obs.charAt(0).toUpperCase() + obs.slice(1) + (/[.!?]$/.test(obs) ? '' : '.') : '',
    online ? 'É por ligação: é você quem liga para ela.' : '',
    tel ? 'Falar com ela: https://wa.me/' + tel : '',
  ].filter(Boolean);
  const reforco = 'Você ainda não viu o aviso: ' + nome + ' (' + servico + ') às ' + hora + ', daqui a ' + minutos + ' min.';
  for (const numero of numeros) saida.push({ json: { chave: '${PREFIXO}:' + a.id + ':' + numero, numero, minutos, texto: linhas.join('\n'), reforco,
    espera_min: Number(cfg.espera_min) > 0 ? Number(cfg.espera_min) : 5 } });
}
return saida;
`;

// o que fazer com cada um: mandar a mensagem, conferir se leu, ou nada
const DECIDIR = String.raw`
const itens = $('Montar avisos').all();
const estados = $input.all();
const agora = Date.now();
const saida = [];
itens.forEach((it, i) => {
  const c = it.json;
  let e = null;
  try { const bruto = (estados[i] || {}).json?.estado; e = bruto ? JSON.parse(bruto) : null; } catch (x) { e = null; }
  if (!e) saida.push({ json: { ...c, acao: 'mandar' } });
  else if (e.msgId && !e.fim && agora - Number(e.em || 0) >= c.espera_min * 60000) saida.push({ json: { ...c, acao: 'conferir', msgId: e.msgId, em: e.em } });
});
return saida;
`;

const C = "$('O que fazer').item.json";
const workflow = {
  name: 'IA - Aviso de 30 min para a dona',
  nodes: [
    node('A cada 1 min', 'n8n-nodes-base.scheduleTrigger', 1.2, [0, 0], { rule: { interval: [{ field: 'minutes', minutesInterval: 1 }] } }),
    node('Config', 'n8n-nodes-base.httpRequest', 4.2, [220, 0], {
      method: 'GET', url: '={{ $env.SUPABASE_URL }}/rest/v1/empresas?id=eq.{{ $env.EMPRESA_ID }}&select=aviso:config->aviso_30min',
      sendHeaders: true, headerParameters: supaHeaders, options: { timeout: 15000 },
    }, { onError: 'continueRegularOutput', alwaysOutputData: true }),
    se('Ligado?', [440, 0], "={{ ($json.aviso || {}).ligado === true }}"),
    node('Agendamentos', 'n8n-nodes-base.httpRequest', 4.2, [660, 0], {
      method: 'GET',
      url: "={{ $env.SUPABASE_URL }}/rest/v1/agendamentos?select=id,inicio,observacoes,clientes(nome,telefone),servicos(nome)&empresa_id=eq.{{ $env.EMPRESA_ID }}&status=eq.agendado&inicio=gte.{{ encodeURIComponent($now.toUTC().toISO()) }}&inicio=lte.{{ encodeURIComponent($now.plus({ minutes: 34 }).toUTC().toISO()) }}&order=inicio.asc",
      sendHeaders: true, headerParameters: supaHeaders, options: { timeout: 15000 },
    }, { onError: 'continueRegularOutput', alwaysOutputData: true }),
    node('Montar avisos', 'n8n-nodes-base.code', 2, [880, 0], { jsCode: MONTAR.trim() }),
    node('Estado do aviso', 'n8n-nodes-base.redis', 1, [1100, 0], {
      operation: 'get', key: '={{ $json.chave }}', propertyName: 'estado', keyType: 'string', options: {},
    }, { credentials: REDIS }),
    node('O que fazer', 'n8n-nodes-base.code', 2, [1320, 0], { jsCode: DECIDIR.trim() }),
    se('É para mandar?', [1540, 0], "={{ $json.acao === 'mandar' }}"),
    // ---- 1. a mensagem ----
    // guarda ANTES de mandar: se o envio falhar, não fica mandando a cada minuto (o aviso se perde, não se repete)
    node('Guardar: vai mandar', 'n8n-nodes-base.redis', 1, [1760, -160], {
      operation: 'set', key: `={{ ${C}.chave }}`, value: "={{ JSON.stringify({ em: Date.now() }) }}", keyType: 'string', expire: true, ttl: 10800,
    }, { credentials: REDIS }),
    node('Mandar mensagem', 'n8n-nodes-base.httpRequest', 4.2, [1980, -160], {
      method: 'POST', url: '={{ $env.EVOLUTION_URL }}/message/sendText/{{ $env.EVOLUTION_INSTANCE }}',
      sendHeaders: true, headerParameters: evoHeaders, sendBody: true, specifyBody: 'json',
      jsonBody: `={{ JSON.stringify({ number: ${C}.numero, text: ${C}.texto }) }}`, options: { timeout: 30000 },
    }, { onError: 'continueRegularOutput', alwaysOutputData: true, retryOnFail: true, maxTries: 2, waitBetweenTries: 2000 }),
    se('Mandou?', [2200, -160], '={{ !!$json.key?.id }}'),
    node('Guardar: mandou', 'n8n-nodes-base.redis', 1, [2420, -160], {
      operation: 'set', key: `={{ ${C}.chave }}`, value: "={{ JSON.stringify({ msgId: $json.key.id, em: Date.now() }) }}", keyType: 'string', expire: true, ttl: 10800,
    }, { credentials: REDIS }),
    // ---- 2. leu? se não, reforço ----
    node('Status da mensagem', 'n8n-nodes-base.httpRequest', 4.2, [1760, 160], {
      method: 'POST', url: '={{ $env.EVOLUTION_URL }}/chat/findMessages/{{ $env.EVOLUTION_INSTANCE }}',
      sendHeaders: true, headerParameters: evoHeaders, sendBody: true, specifyBody: 'json',
      jsonBody: `={{ JSON.stringify({ where: { key: { id: ${C}.msgId } }, limit: 1 }) }}`, options: { timeout: 30000 },
    }, { onError: 'continueRegularOutput', alwaysOutputData: true }),
    // lida (ou áudio ouvido). Sem resposta da Evolution não dá para saber: reforça (melhor repetir do que ela perder o horário)
    se('Leu?', [1980, 160], "={{ [].concat($json.messages?.records?.[0]?.MessageUpdate || []).some((u) => ['READ', 'PLAYED'].includes(String(u.status))) }}"),
    node('Guardar: leu', 'n8n-nodes-base.redis', 1, [2200, 60], {
      operation: 'set', key: `={{ ${C}.chave }}`, value: `={{ JSON.stringify({ msgId: ${C}.msgId, em: ${C}.em, fim: 'leu' }) }}`, keyType: 'string', expire: true, ttl: 10800,
    }, { credentials: REDIS }),
    node('Guardar: reforçou', 'n8n-nodes-base.redis', 1, [2200, 260], {
      operation: 'set', key: `={{ ${C}.chave }}`, value: `={{ JSON.stringify({ msgId: ${C}.msgId, em: ${C}.em, fim: 'reforcou' }) }}`, keyType: 'string', expire: true, ttl: 10800,
    }, { credentials: REDIS }),
    node('Mandar reforço', 'n8n-nodes-base.httpRequest', 4.2, [2420, 260], {
      method: 'POST', url: '={{ $env.EVOLUTION_URL }}/message/sendText/{{ $env.EVOLUTION_INSTANCE }}',
      sendHeaders: true, headerParameters: evoHeaders, sendBody: true, specifyBody: 'json',
      jsonBody: `={{ JSON.stringify({ number: ${C}.numero, text: ${C}.reforco }) }}`, options: { timeout: 30000 },
    }, { onError: 'continueRegularOutput', alwaysOutputData: true }),
  ],
  connections: {
    'A cada 1 min': main('Config'),
    Config: main('Ligado?'),
    'Ligado?': ramos('Agendamentos', null),
    Agendamentos: main('Montar avisos'),
    'Montar avisos': main('Estado do aviso'),
    'Estado do aviso': main('O que fazer'),
    'O que fazer': main('É para mandar?'),
    'É para mandar?': ramos('Guardar: vai mandar', 'Status da mensagem'),
    'Guardar: vai mandar': main('Mandar mensagem'),
    'Mandar mensagem': main('Mandou?'),
    'Mandou?': ramos('Guardar: mandou', null),
    'Status da mensagem': main('Leu?'),
    'Leu?': ramos('Guardar: leu', 'Guardar: reforçou'),
    'Guardar: reforçou': main('Mandar reforço'),
  },
  settings: { executionOrder: 'v1', timezone: 'America/Cuiaba', saveDataSuccessExecution: 'none' },
};
const alertaId = path.join(dir, '.workflow-alerta-id');
if (fs.existsSync(alertaId)) workflow.settings.errorWorkflow = fs.readFileSync(alertaId, 'utf8').trim();

module.exports = { workflow, MONTAR, DECIDIR, PREFIXO };

if (require.main === module) {
  fs.writeFileSync(path.join(dir, 'workflow-aviso-30-min.json'), JSON.stringify(workflow, null, 2));
  console.log('workflow-aviso-30-min.json gerado');
  if (process.argv.includes('--enviar')) {
    (async () => {
      const base = env.N8N_URL + '/api/v1/workflows';
      const headers = { 'X-N8N-API-KEY': env.N8N_API_KEY, 'Content-Type': 'application/json' };
      const idFile = path.join(dir, '.workflow-aviso-30-min-id');
      const id = fs.existsSync(idFile) ? fs.readFileSync(idFile, 'utf8').trim() : '';
      const res = await fetch(id ? `${base}/${id}` : base, { method: id ? 'PUT' : 'POST', headers, body: JSON.stringify(workflow) });
      const body = await res.json();
      if (!res.ok) { console.error('Erro', res.status, JSON.stringify(body).slice(0, 500)); process.exit(1); }
      fs.writeFileSync(idFile, body.id);
      console.log(`${id ? 'Atualizado' : 'Criado'}: ${workflow.name} (id=${body.id})`);
      const a = await fetch(`${base}/${body.id}/activate`, { method: 'POST', headers });
      console.log('  ativo:', a.ok);
    })();
  }
}
