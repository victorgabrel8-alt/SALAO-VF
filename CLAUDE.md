# Instruções para o Claude neste projeto

## Lojas no ar: nada pode quebrar
Duas lojas atendem clientes reais pelo WhatsApp:
- **Gleide**, Salão Toda Bonita (mega hair), empresa `00000000-0000-0000-0000-000000000001`. É o conjunto padrão do n8n (sem `--loja`).
- **Caroline**, Studio Caroline Ferreira (unhas, com a profissional Duda), empresa `26a5d3eb-e8e4-4ed8-b206-095095292fdd`, `--loja carol`.
  A Caroline às vezes roda uma branch própria, fora da main: antes de publicar nela, conferir de qual branch ela está rodando.

Regras:
- Deploy no n8n (`--enviar`) só quando o Victor pedir uma mudança na IA daquela loja.
- Banco: só mudança que soma (coluna nova com valor padrão, tabela nova, função nova). Migrações em `supabase/NNN_*.sql`.
- Nos testes, nenhuma mensagem pode chegar ao WhatsApp da Gleide nem da Caroline. Teste pelo número do Victor com a IA no ar
  pode disparar `perguntar_para_gleide`, transferência ou aviso de agenda: usar a cópia do agente sem essas ferramentas.

## Onde fica cada coisa
- `crm/`: app das lojas (Next 16, React 19, Tailwind 4, Supabase), em app.oistudio.com.br. Publicação: merge na main e o
  Victor clica em Easypanel → oistudio-app → Implantar. A branch `deploy-cloudflare` está parada e não é o que está no ar.
- `painel-crm/`: painel da agência (lojas, cadastros, clientes, serviços).
- `n8n/demo-agente/`: a IA. Os fluxos são gerados por código (`montar-workflow.js` e os `*-workflows.js`); nunca editar
  pela tela do n8n. Cada loja tem `lojas/<slug>/` (`loja.json`, `prompt-agente.md`, `prompt-assistente.txt`);
  `motor-megahair` e `motor-unhas` são os modelos para loja nova.
- `crm` e `painel-crm` usam Next 16, que muda APIs: ler o guia em `node_modules/next/dist/docs/` antes de escrever código
  (ver `crm/AGENTS.md`).

## Comandos (na pasta n8n/demo-agente)
- `node montar-workflow.js [--loja carol|teste]` só gera os JSON. `--enviar` publica no n8n e `--ativar` liga. O `--enviar`
  recusa cópia atrás da main; `--forcar` pula essa trava, só com motivo.
- Antes de pedir merge de mudança em arquivo compartilhado do n8n: rodar `--loja carol` e `--loja teste` sem `--enviar`
  (módulos das lojas trocam texto exato do código da Gleide) e depois `git checkout -- lojas/`.
- Testes sem custo: `node --test "testes/**/*.test.js"`.
- Banco de testes da conversa: `node testes/banco/rodar.js <rótulo> --casos a,b`. Gasta Gemini: usa a chave de teste
  (`N8N_GEMINI_TESTE_CRED_ID`), poucos casos; `--seco` não gasta. Nunca `--chave-das-clientes` sem o ok do Victor.

## Loja Teste
Empresa só para testes: **Loja Teste (não apagar)**, id `ff4b7937-1abb-4803-83c8-e0896d94fc9f`, nicho manicure,
`config.teste = true`, `--loja teste`.
- Usa o chip do Oi Studio (instância `oi-studio-ngcx`); a dona cadastrada é o número do Victor.
- A automação da Gleide não enxerga esta loja: todos os workflows filtram pelo `EMPRESA_ID` dela.
- Login de teste: um usuário criado pelo Victor no Supabase (Authentication), ligado **só** a esta loja em
  `usuarios_empresa`. Nunca ligar esse login à Gleide nem à Caroline.
- Dados criados em teste podem ser apagados; a loja em si fica.

## Construir e testar
Trabalhar parte por parte. Depois de cada parte pronta:
- Chamar **uma vez** um subagente testador, enxuto (teste custa Claude e Gemini). Ele não edita código do app, do n8n nem
  do banco; só testa e devolve o que quebrou e como reproduzir. Quem corrige é o agente principal.
- O testador usa a Loja Teste: app local (`.claude/launch.json`, "crm" na porta 3000) com o login de teste, consultas de
  leitura no banco e mudanças de teste dentro de transação desfeita no fim.
- O testador nunca manda WhatsApp, nunca faz deploy no n8n e nunca mexe em dados das lojas reais.
- Rodar também o `/code-review` antes de mostrar ao Victor.
- Só seguir (e só fazer deploy) com o teste passando. O que não deu para testar é dito ao Victor com todas as letras.

## Prompts das IAs
- Toda mexida em system prompt passa pela skill `venda-consultiva` (`.claude/skills/venda-consultiva`), pelos originais
  dela e por repositórios do GitHub do assunto.
- Regra errada se troca no lugar: apagar a antiga em todos os lugares e pôr a certa. Nunca empilhar regra nova em cima.
- Preços: a fonte é a tabela `servicos` do app; o prompt nunca pode ter valor diferente do app.

## Jeito de trabalhar
- `n8n/demo-agente/.env` tem as chaves: nunca mostrar nem commitar.
- Mensagens de commit e PR em português simples. Merge na main é autorizado pelo Victor.
- Plano de várias lojas: `docs/PLANO-VARIAS-LOJAS.md`. Estado do servidor e como atualizar: `docs/ESTADO-ATUAL.md`.
