# Central de Clientes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Entregar uma carteira de clientes persistente por equipe, integrada de forma idempotente ao Pipeline.

**Architecture:** O módulo adiciona `client_folders` e `clients` ao modelo Supabase e expõe operações por `IbexStorage`. A interface permanece em HTML/Vanilla JS e usa o shell, tokens, formulários e confirmações já presentes. A conversão de lead ocorre no caminho único de mudança de estágio para evitar fluxos paralelos.

**Tech Stack:** HTML, CSS, Vanilla JavaScript, Supabase/Postgres/RLS, Node test runner.

**Spec:** `docs/superpowers/specs/2026-11-12-central-clientes-design.md`

## Global Constraints

- Não executar migrations, alterações remotas, resets ou exclusões de dados.
- Preservar Supabase, RLS, isolamento de `team_id`, contratos existentes e design dark do IBEX.
- Usar TDD: teste focal falha antes da implementação e passa depois.
- Escritas aguardam persistência antes de atualizar visualmente; falhas não simulam sucesso.
- Não manter dados importantes apenas em localStorage.

## Review Focus

- Conversão repetida do mesmo lead `won` deve atualizar um único cliente.
- E-mail, telefone e CNPJ vazios não devem causar falso positivo de duplicidade.
- Reordenar pastas e mover cartões precisa sobreviver à recarga sem cruzar equipes.
- Excluir pasta com clientes precisa preservar a carteira e pedir destino explícito.
- Filtros combinados não podem sobrescrever resultados de outro filtro.

### Task 1: Fundação persistente de Clientes

**Files:**
- Create: `supabase/024_clients_mvp.sql`
- Modify: `js/storage.js`, `tests/clients-storage.test.cjs`

**Interfaces:**
- Produz `getClientFolders()`, `getClients()`, `createClient(data)`, `updateClient(id, changes)`, `createClientFolder(data)`, `updateClientFolder(id, changes)` e `moveClientToFolder(id, folderId)` em `IbexStorage`.
- A migration cria `client_folders` e `clients`, RLS baseada em membership e índice único parcial `(team_id, source_lead_id)`.

- [x] Escrever testes falhos para conversão idempotente, escopo por equipe e validação de duplicidade.
- [x] Criar migration mínima local com tabelas, índices, trigger de atualização e RLS; não executar contra Supabase.
- [x] Mapear os campos camelCase/snake_case e implementar leitura/escrita remota no mesmo adaptador de `js/storage.js`.
- [x] Executar `node --test tests/clients-storage.test.cjs` e `node --check js/storage.js`.

### Task 2: Rota e Central de Carteira

**Files:**
- Create: `clients.html`, `js/clients.js`, `css/clients.css`, `tests/clients-ui.test.cjs`
- Modify: `js/components.js`

**Interfaces:**
- Consome a API de clientes/pastas da Task 1.
- Produz rota `clients.html` e link global `nav-clients` sem duplicação de menu.

- [x] Escrever testes falhos para shell global, rota ativa, estado vazio e controles principais.
- [x] Implementar indicadores reais, lista/pastas, estado vazio com CTA Novo cliente e preferência visual local.
- [x] Adicionar navegação global com proteção contra injeção duplicada.
- [x] Executar teste focal, `node --check js/clients.js` e inspeção local em desktop/mobile.

### Task 3: Pastas, Kanban e CRUD

**Files:**
- Modify: `clients.html`, `js/clients.js`, `css/clients.css`, `tests/clients-ui.test.cjs`, `tests/clients-storage.test.cjs`

**Interfaces:**
- Consome `createClientFolder`, `updateClientFolder`, `moveClientToFolder`.
- Produz criação/edição/remoção segura de pasta, reorder persistente e movimento de cliente.

- [x] Escrever testes falhos para reordenação e remoção sem apagar clientes.
- [x] Implementar drag-and-drop, reordenação acessível de pastas e movimento em lote com escrita confirmada.
- [x] Implementar cadastro manual, pastas, movimento individual e prevenção de duplicidade.
- [x] Executar os testes do módulo e a regressão do Pipeline.

### Task 4: Conversão automática do Pipeline

**Files:**
- Modify: `js/storage.js`, `tests/clients-storage.test.cjs`, `tests/pipeline-stability.test.cjs`

**Interfaces:**
- Consome `upsertClientFromLead(lead)` da Task 1.
- Produz cliente associado a `sourceLeadId` após mudança de estágio para `won`.

- [x] Escrever teste falho para uma ação de ganho, repetição da ação e reabertura.
- [x] Chamar o upsert após a persistência bem-sucedida de `updateLead`, somente quando a Central estiver disponível no servidor.
- [x] Executar testes de Pipeline e Clientes, incluindo submits concorrentes.

### Task 5: Detalhes, filtros e indicadores

**Files:**
- Modify: `clients.html`, `js/clients.js`, `css/clients.css`, `tests/clients-ui.test.cjs`

**Interfaces:**
- Consome clientes, pastas, leads e tarefas já carregados no cache.
- Produz drawer de detalhes, filtros combinados, ordenação, pesquisa e métricas reais.

- [x] Escrever testes falhos para os controles de filtro/ordenar, drawer e ordenação por nome.
- [x] Implementar filtros por status, pesquisa, ordenação, painel de detalhes, atividades existentes, status editável e atalhos para o lead/tarefa de origem.
- [x] Executar testes focais, regressão de Pipeline e inspeção local da página; o atalho WhatsApp usa apenas número brasileiro validado e não depende da Central de WhatsApp.
