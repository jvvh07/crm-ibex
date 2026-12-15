# IBEX CRM

CRM B2B em HTML, CSS e JavaScript, Express e Supabase. Repositório privado de desenvolvimento. O endereço local é [localhost:3001](http://localhost:3001/login.html).

## Instalar em outro computador Windows

Use Git para Windows, Node.js 24 x64 e a conta do GitHub autorizada neste projeto. Em um diretório privado, execute no PowerShell

```powershell
git clone https://github.com/jvvh07/crm-ibex.git
Set-Location .\crm-ibex
Set-Location .\backend
npm.cmd ci --no-audit --no-fund
npm.cmd run check
Set-Location ..
node .\scripts\smoke-local.cjs
```

O lockfile inclui libsignal pelo Git. Se o ambiente exigir uma chave SSH para baixar essa dependência pública, use apenas para esta janela do PowerShell, dentro de backend

```powershell
$env:GIT_CONFIG_COUNT='1'
$env:GIT_CONFIG_KEY_0='url.https://github.com/.insteadOf'
$env:GIT_CONFIG_VALUE_0='ssh://git@github.com/'
npm.cmd ci --no-audit --no-fund
```

## Configuração privada e inicialização

1. Recupere **somente o arquivo .env** de CONFIGURACOES_PROTEGIDAS/IBEX-PRIVADO.rar do backup privado, em canal separado. Coloque-o na raiz do clone, ao lado de AGENTS.md. Alternativamente, crie .env a partir de .env.example e preencha as variáveis válidas. Nunca faça commit do .env, do backup, de bancos ou de sessões.
2. A rota do adaptador entrega ao navegador somente SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY (ou a anon legada), mantendo o estado padrão do editor. Não coloque chave secret ou service role nesses campos. Use o servidor Express. Abrir os HTML diretamente ou usar apenas servidor estático não inicializa a conexão.
3. Clique em Iniciar-IBEX-CRM.cmd ou rode, a partir da raiz

```powershell
Set-Location .\backend
$env:SCRAPER_PORT='3001'
npm.cmd run start:scraper
```

4. Refaça o login do IBEX no navegador. A sessão do GitHub, a do Codex e a do CRM são independentes. Mantenha o mesmo projeto Supabase e não execute SQL para trocar de PC. O backend SQLite é legado. Não use npm start nem init_db para este procedimento.
5. Para o prospector, se necessário, na pasta backend defina `$env:PLAYWRIGHT_BROWSERS_PATH="$PWD\.playwright-browsers"` e execute `npx.cmd playwright install chromium`. Para WhatsApp, leia [Integrações](DOCUMENTACAO_CRM/INTEGRACOES.md) antes de tomar a operação. Não iniciar dois workers nem copiar sessões ativas.

## Continuidade no Codex

Abra o clone como projeto e cole [o prompt de continuidade](DOCUMENTACAO_CRM/PROMPT_NOVA_SESSAO.md). Leia [AGENTS](AGENTS.md), [estado](DOCUMENTACAO_CRM/STATUS_PROJETO.md), [roadmap](DOCUMENTACAO_CRM/ROADMAP.md) e [próximo passo](DOCUMENTACAO_CRM/CONTINUIDADE.md). As instruções do repositório prevalecem para o clone. Caminhos de arquivos protegidos nos documentos históricos referem-se ao backup offline.

## Alternar computadores

Antes de começar, execute `git status` e, quando a árvore estiver limpa, `git pull --ff-only`. Ao concluir, revise `git diff`, adicione somente arquivos previstos com `git add`, confira `git diff --cached`, execute os testes e faça commit e push autorizados. No outro computador, atualize antes de retomar. Se houver divergência, preserve as duas versões e reconcilie. Nunca force a atualização da main.

## Verificações

Para as suítes de banco e WhatsApp, instale primeiro o ambiente de teste isolado com `npm.cmd ci --prefix tests/pg-local` na raiz. Os testes de navegador usam Chrome instalado no Windows.

Na raiz execute `node --test tests/public-config.test.cjs` e `node scripts/smoke-local.cjs`. Em backend execute `npm.cmd test`, `npm.cmd run test:whatsapp` e `npm.cmd run test:access-audit`. Veja o [plano de testes](DOCUMENTACAO_CRM/PLANO_DE_TESTES.md). Não rode verificações de produção por padrão.
