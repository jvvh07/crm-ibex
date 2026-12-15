# IBEX CRM iOS Glass Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Aplicar um sistema visual global de vidro escuro premium a todas as rotas do IBEX CRM sem mudar comportamento, dados ou contratos de interface.

**Architecture:** Uma nova camada CSS tardia (`css/glass-system.css`) centralizará tokens semânticos, fallback de blur e estilos compartilhados, sendo carregada após a folha específica de cada rota. As folhas por módulo conservarão seus seletores e markup, mas trocarão cores/superfícies locais pelo contrato global para reduzir conflitos entre `variables.css`, `themes.css`, `main.css` e `premium.css`.

**Tech Stack:** HTML multipágina, CSS custom properties, JavaScript vanilla existente, testes `node:test`.

**Spec:** `docs/superpowers/specs/2026-10-27-ios-glass-redesign-design.md`

## Global Constraints

- Alterar somente CSS, links de stylesheet e markup estritamente semântico; não modificar backend, banco, APIs, sessões, permissões, rotas ou regras de negócio.
- Preservar IDs, classes usadas por `js/`, nomes de campos, listeners, submissões, drag/drop, canvas e atributos de acessibilidade já existentes.
- Não instalar dependências.
- Manter todos os temas existentes; o tema escuro padrão deve usar indigo/roxo IBEX e os demais devem continuar alternáveis.
- Usar `backdrop-filter` apenas em superfícies adequadas e fornecer fallback opaco via `@supports not`.
- Não usar correção global por `overflow-x: hidden`; corrigir a origem de cada overflow.
- Respeitar `prefers-reduced-motion`, foco visível, contraste e conteúdo longo.
- O workspace não possui Git; registrar verificações no ledger existente em vez de criar commits.

## Review Focus

- Tema claro e alternativos: tokens de vidro não podem deixar texto, borda ou controle ilegível; coberto nas Tasks 1 e 8.
- Modal/drawer com conteúdo longo: backdrop, scroll e foco não podem perder o comportamento atual; coberto nas Tasks 3 e 8.
- Tabelas e canvas em 390px: manter dados acessíveis sem scroll horizontal do documento; coberto nas Tasks 5, 6 e 8.
- Classes que scripts consultam: nenhum seletor/ID de sidebar, topbar, modal ou workflow pode ser removido; coberto nas Tasks 2 e 8.
- Movimento reduzido: transições não podem ocultar conteúdo ou bloquear feedback; coberto nas Tasks 1 e 8.

## File Structure

- Create: `css/glass-system.css` — tokens de vidro e contratos compartilhados tardios.
- Create: `tests/glass-redesign.test.cjs` — guardas estáticos para imports globais, tokens/fallback e preservação de rotas.
- Modify: `*.html` (todas as 20 rotas) — carregar a camada visual depois do CSS específico da página.
- Modify: `css/variables.css`, `css/themes.css`, `css/main.css`, `css/premium.css`, `css/responsive.css`, `css/components/modal.css` — consolidar a base sem quebrar classes existentes.
- Modify: CSS específico de Dashboard/Analytics, operação comercial, colaboração, administração, autenticação e erro — substituir superfícies antigas por papéis semânticos.
- Modify: `.superpowers/sdd/advanced-crm/progress.md` — registrar verificações visuais/técnicas, sem alterar código de produto.

### Task 1: Fundar a camada global de vidro e seus guardas

**Files:**
- Create: `tests/glass-redesign.test.cjs`
- Create: `css/glass-system.css`
- Modify: `css/variables.css`
- Modify: `css/themes.css`

**Interfaces:**
- Consumes: tokens e atributos `data-theme` existentes.
- Produces: `--glass-*`, `--surface-*`, `--border-*`, `--shadow-*`, `--focus-ring` e regras de fallback reutilizadas pelas tasks seguintes.

- [ ] **Step 1: Escrever o teste falho para o contrato visual global**

O teste deve ler `css/glass-system.css` e exigir: tokens semânticos para canvas/superfícies/borda/foco, bloco `@supports not (backdrop-filter: blur(1px))`, bloco de redução de movimento e variante para `data-theme="light"`.

- [ ] **Step 2: Executar o teste para confirmar falha**

Run: `node --test tests/glass-redesign.test.cjs`
Expected: FAIL porque a folha global ainda não existe.

- [ ] **Step 3: Criar `css/glass-system.css` e alinhar tokens-base em `variables.css`/`themes.css`**

Definir níveis de canvas, painel e painel elevado; bordas/reflexos, sombras, raios, blur, foco, estados e transições. Mapear cada tema existente para os mesmos papéis semânticos, sem alterar o motor de temas. Incluir fallback opaco e movimento reduzido.

- [ ] **Step 4: Executar o teste global**

Run: `node --test tests/glass-redesign.test.cjs`
Expected: PASS.

### Task 2: Carregar a camada visual em todas as rotas sem alterar contratos

**Files:**
- Modify: `index.html`, `pipeline.html`, `pipeline-builder.html`, `leads.html`, `analytics.html`, `tasks.html`, `calendar.html`, `inbox.html`, `proposals.html`, `automations.html`, `team.html`, `roles.html`, `integrations.html`, `cnpj.html`, `utilitarios.html`, `settings.html`, `login.html`, `404.html`
- Modify: `tests/glass-redesign.test.cjs`

**Interfaces:**
- Consumes: `css/glass-system.css` da Task 1.
- Produces: todas as rotas carregam a mesma camada visual após suas folhas locais, preservando scripts e markup.

- [ ] **Step 1: Adicionar ao teste a matriz completa de rotas e ordem de importação**

Cada documento deve conter `css/glass-system.css`, e esse link deve ocorrer depois da última folha CSS de produto da própria rota.

- [ ] **Step 2: Executar o teste para confirmar falha**

Run: `node --test tests/glass-redesign.test.cjs`
Expected: FAIL listando as rotas sem o novo stylesheet.

- [ ] **Step 3: Inserir o link do stylesheet em todas as rotas**

Não tocar em scripts, IDs, formulários, atributos `data-*` ou ordem de JavaScript. Usar o mesmo caminho relativo `css/glass-system.css`.

- [ ] **Step 4: Executar o teste de rotas**

Run: `node --test tests/glass-redesign.test.cjs`
Expected: PASS para a matriz de rotas.

### Task 3: Redesenhar shell, controles e overlays compartilhados

**Files:**
- Modify: `css/main.css`
- Modify: `css/premium.css`
- Modify: `css/responsive.css`
- Modify: `css/components/modal.css`
- Modify: `css/glass-system.css`
- Modify: `tests/glass-redesign.test.cjs`

**Interfaces:**
- Consumes: tokens da Task 1 e markup/classes existentes (`.sidebar`, `.topbar`, `.btn`, `.form-input`, `.modal-overlay`, `.modal-content`).
- Produces: shell, navegação, controles, tabelas e overlays visualmente coerentes sem troca de seletores públicos.

- [ ] **Step 1: Escrever testes falhos para os contratos críticos do shell**

Validar que classes de shell/modal continuam presentes nos CSS e que `glass-system.css` define foco visível, superfície de modal legível e fallback sem blur.

- [ ] **Step 2: Executar o teste para confirmar falha**

Run: `node --test tests/glass-redesign.test.cjs`
Expected: FAIL até a cobertura dos contratos ser adicionada.

- [ ] **Step 3: Atualizar o shell visual preservando classes e comportamento**

Aplicar vidro contido à sidebar/topbar, ativo indigo discreto, perfil e badges; atualizar botões, campos, selects, checkbox/radio/toggle, tabs, dropdowns, tabelas, toasts, modais e drawers. Garantir que overlays mantêm o scroll/foco existentes e que mobile usa o mecanismo atual de drawer.

- [ ] **Step 4: Executar testes e checagem de sintaxe de scripts compartilhados**

Run: `node --test tests/glass-redesign.test.cjs && node --check js/ui.js && node --check js/theme-engine.js`
Expected: PASS; nenhum script foi semanticamente alterado.

### Task 4: Aplicar o padrão ao Dashboard e Analytics

**Files:**
- Modify: `css/dashboard-refinement.css`
- Modify: `css/analytics.css`
- Modify: `css/premium.css`
- Modify: `css/glass-system.css`
- Test: `tests/dashboard.test.cjs`, `tests/glass-redesign.test.cjs`

**Interfaces:**
- Consumes: markup e dados atuais do Dashboard/Analytics.
- Produces: KPIs, meta, gráficos, atividades, filtros e estados vazios com hierarquia de vidro e sem métricas inventadas.

- [ ] **Step 1: Estender o teste de apresentação com a regra de ausência de cor hardcoded nos seletores tocados**

Exigir que as regras atualizadas de KPI, gráfico, filtro e estado vazio referenciem tokens `var(--...)`, preservando seus seletores atuais.

- [ ] **Step 2: Executar o teste para confirmar falha**

Run: `node --test tests/glass-redesign.test.cjs`
Expected: FAIL enquanto os blocos ainda usam a superfície anterior.

- [ ] **Step 3: Migrar Dashboard e Analytics para as superfícies semânticas**

Reduzir aninhamento visual excessivo; priorizar período/unidade/ação, manter linhas e legendas legíveis, e tratar vazio/carregando sem criar dados fictícios.

- [ ] **Step 4: Rodar verificações existentes**

Run: `node --test tests/dashboard.test.cjs tests/glass-redesign.test.cjs`
Expected: PASS.

### Task 5: Atualizar operação comercial e agenda

**Files:**
- Modify: `css/pipeline.css`, `css/leads.css`, `css/deals.css`, `css/tasks.css`, `css/calendar.css`, `css/proposals.css`
- Modify: `css/glass-system.css`
- Test: `tests/deals-ui.test.cjs`, `tests/deals-storage.test.cjs`, `tests/glass-redesign.test.cjs`

**Interfaces:**
- Consumes: kanban, drawers, tabelas, filtros e formulários existentes.
- Produces: Pipeline, Leads, Tarefas, Agenda e Propostas usam as mesmas superfícies, prioridade, seleção e controles sem tocar em drag/drop ou persistência.

- [ ] **Step 1: Adicionar testes falhos de presença de classes críticas da operação**

Cobrir seletor de card de pipeline, tabela de leads, drawer de negócio, modal de atividade e editor de proposta; os testes devem garantir que continuam definidos e orientados por tokens.

- [ ] **Step 2: Executar testes para confirmar falha**

Run: `node --test tests/glass-redesign.test.cjs`
Expected: FAIL até a migração dos estilos críticos.

- [ ] **Step 3: Refatorar as superfícies por módulo**

Manter estágio/status/prioridade distinguíveis além da cor; preservar rolagem horizontal contida de tabelas e canvas/calendário; usar modal/drawer compartilhado sem duplicar estilos de overlay.

- [ ] **Step 4: Rodar testes comerciais e visuais**

Run: `node --test tests/deals-ui.test.cjs tests/deals-storage.test.cjs tests/glass-redesign.test.cjs`
Expected: PASS.

### Task 6: Atualizar colaboração, prospecção e editores especiais

**Files:**
- Modify: `css/inbox.css`, `css/whatsapp.css`, `css/utilitarios.css`, `css/cnpj.css`, `css/integrations.css`, `css/automations.css`, `css/flow.css`, `css/pipeline-builder.css`
- Modify: `css/glass-system.css`
- Test: `tests/prospector-ui.test.cjs`, `tests/whatsapp-admin-ui.test.cjs`, `tests/whatsapp-inbox-ui.test.cjs`, `tests/workflow-handles.test.cjs`, `tests/glass-redesign.test.cjs`

**Interfaces:**
- Consumes: chat, scraping results, CNPJ, integrações e canvas/workflow existentes.
- Produces: painéis densos e canvas preservam legibilidade, camadas e interação sem mudanças de JavaScript.

- [ ] **Step 1: Escrever guardas falhos para estados de painel/canvas**

Cobrir seletor de inbox/WhatsApp, resultado do prospector, cartão CNPJ, card de integração, nó/porta do workflow e estágio do pipeline builder; exigir referências aos tokens globais.

- [ ] **Step 2: Executar o teste para confirmar falha**

Run: `node --test tests/glass-redesign.test.cjs`
Expected: FAIL antes da migração das superfícies locais.

- [ ] **Step 3: Aplicar o tratamento visual especializado**

Preservar contraste das mensagens e editor; não aplicar blur sobre o canvas de automação/pipeline; manter handles, QR, mapa, tabelas e ações de importação funcionais e distinguíveis.

- [ ] **Step 4: Rodar testes de UI existentes**

Run: `node --test tests/prospector-ui.test.cjs tests/whatsapp-admin-ui.test.cjs tests/whatsapp-inbox-ui.test.cjs tests/workflow-handles.test.cjs tests/glass-redesign.test.cjs`
Expected: PASS.

### Task 7: Atualizar administração, autenticação e estados de exceção

**Files:**
- Modify: `css/team.css`, `css/roles.css`, `css/settings.css`, `css/theme-global.css`, `css/loading.css`, `css/404.css`
- Modify: `css/glass-system.css`
- Test: `tests/login-errors.test.cjs`, `tests/glass-redesign.test.cjs`

**Interfaces:**
- Consumes: formulários de login, permissões, configurações e rota 404 existentes.
- Produces: telas administrativas e de exceção recebem o mesmo design sem mudar autenticação, sessão ou conteúdo do Sand Blast.

- [ ] **Step 1: Adicionar testes falhos para estados sensíveis**

Verificar presença e tokenização de formulário de login, erro de login, abas de permissões, painéis de configuração, modal de membro e container 404/jogo.

- [ ] **Step 2: Executar os testes para confirmar falha**

Run: `node --test tests/glass-redesign.test.cjs`
Expected: FAIL até os blocos serem migrados.

- [ ] **Step 3: Aplicar superfícies, foco e estados aos módulos administrativos**

Não editar `js/login.js`, `js/settings.js`, `js/team.js`, `js/roles.js` ou `js/sandblast.js`. Manter erros, loading, permissões, tabs e o canvas 404 operacionais.

- [ ] **Step 4: Rodar testes sensíveis**

Run: `node --test tests/login-errors.test.cjs tests/glass-redesign.test.cjs`
Expected: PASS.

### Task 8: Verificar visualmente, por tema e registrar evidências

**Files:**
- Modify: `.superpowers/sdd/advanced-crm/progress.md`
- Test: toda a suíte `tests/*.test.cjs` e `backend`.

**Interfaces:**
- Consumes: todas as tasks anteriores.
- Produces: evidência de que o redesign mantém rotas e interações operacionais, ou limitações explicitamente registradas.

- [ ] **Step 1: Executar a suíte de testes do frontend**

Run: `node --test tests/*.test.cjs`
Expected: PASS ou lista precisa de falhas preexistentes/não relacionadas.

- [ ] **Step 2: Executar a suíte do backend sem alterar backend**

Run: `npm.cmd test` em `backend/`
Expected: PASS ou timeout/falha documentado com o teste e a saída exata.

- [ ] **Step 3: Inspecionar as rotas representativas em desktop e mobile**

Abrir Dashboard, Pipeline, Leads, Inbox, Automações, Configurações, Login e 404 em aproximadamente 1440px e 390px. Exercitar sidebar, tema, pesquisa, modal de novo lead, dropdown, formulário e uma ação de canvas; repetir com movimento reduzido quando disponível.

- [ ] **Step 4: Corrigir regressões exclusivamente visuais encontradas e reinspecionar a condição afetada**

Não modificar lógica para encobrir um problema de apresentação. Reexecutar o teste diretamente relacionado após cada correção.

- [ ] **Step 5: Registrar a evidência no ledger**

Adicionar rotas verificadas, temas/viewport, testes executados, resultados e qualquer limitação real em `.superpowers/sdd/advanced-crm/progress.md`.

## Self-review

- **Cobertura da spec:** Tasks 1–3 cobrem tokens, shell, controles, temas, modais, movimento e fallback; Tasks 4–7 cobrem todas as famílias de rota; Task 8 cobre a validação visual/técnica e registro.
- **Consistência:** a única nova interface é CSS (`glass-system.css`); todas as tasks consomem seus tokens sem introduzir JavaScript ou novos contratos de negócio.
- **Review Focus:** os cinco riscos estão atribuídos às tasks indicadas e possuem teste estático ou inspeção manual correspondente.
- **Proporção:** o plano fixa arquivos, contratos, ordem e verificações sem reescrever as regras CSS futuras.
