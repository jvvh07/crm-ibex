# IBEX CRM — Redesign global iOS Glass

**Data:** 2026-10-27
**Status:** direção visual aprovada; aguardando revisão desta especificação antes do plano de implementação.

## Objetivo e limites

Renovar visualmente todas as rotas do IBEX CRM com uma linguagem escura, sóbria e premium inspirada em princípios de iOS/macOS/visionOS: superfícies de vidro com profundidade, contraste estável e hierarquia operacional. O resultado deve continuar reconhecidamente IBEX: grafite/preto, indigo/roxo como ação, e sem excesso de brilho ou gradientes.

O trabalho é estritamente de apresentação. Não altera banco de dados, migrations, serviços, endpoints, autenticação, autorização, contratos de eventos, dados, rotas, validações, filtros, CRUD, automações ou regras de negócio. Nenhuma interface será substituída por mock estático.

## Estado atual auditado

- Aplicação multipágina em HTML/CSS/JavaScript; 20 rotas de produto, incluindo Dashboard, Pipeline, Leads, Analytics, Tarefas, Agenda, Caixa de entrada, Propostas, Automações, Equipe, Papéis, CNPJ, Integrações, Utilitários, Configurações, Login e 404.
- A apresentação é distribuída entre `css/variables.css`, `css/themes.css`, `css/main.css`, `css/premium.css`, `css/theme-global.css`, `css/responsive.css`, `css/components/modal.css` e folhas de estilo por módulo.
- O sistema já possui temas e classes compartilhadas de sidebar, topbar, cards, botões, controles, tabelas, overlays e modais. Esses contratos e os scripts que dependem deles serão preservados.
- Risco principal: sobreposição de tokens e regras de três camadas de tema/premium, além de cores e `!important` locais. A adoção deve corrigir a cascata na origem, sem acumular overrides pontuais.

## Contrato visual

### Superfícies e tokens

A fonte de verdade continuará em CSS, usando três níveis: primitivas (grafite, indigo, opacidades, raios, sombras), papéis semânticos (canvas, superfície, superfície elevada, texto, borda, foco, ação, status) e exceções de componente somente quando estáveis.

O tema escuro padrão receberá três níveis discretos de vidro: shell/estrutura, painel e painel elevado. Fundo e dados operacionais manterão contraste suficiente; `backdrop-filter` será usado apenas em navegação, cabeçalho, painéis e overlays adequados. Um `@supports` preservará superfícies opacas legíveis em navegadores sem blur.

Os temas claros e alternativos continuarão disponíveis. Eles redefinirão os mesmos papéis semânticos, sem inversão genérica de cor ou alteração do motor de temas.

### Componentes compartilhados

Sem mudar markup, eventos ou IDs, a camada global normalizará:

- sidebar, topbar, breadcrumbs, avatar, pesquisa e notificações;
- botões primário, secundário, ghost e destrutivo;
- inputs, selects, textareas, checkboxes, rádios, toggles e foco por teclado;
- cards, painéis, KPI, tabelas, filtros, abas, badges e estados vazios;
- modais, drawers, dropdowns, tooltips, toasts, loaders e skeletons.

Modais preservam suas regras atuais de foco, scroll e camadas; receberão painel com opacidade suficiente para que o fundo nunca prejudique leitura.

### Navegação e densidade

A sidebar continuará com a mesma largura, rotas, permissões e comportamento de recolhimento. Terá vidro contido, divisão leve entre grupos, ativo indigo discreto e hover de baixa intensidade. A topbar seguirá o mesmo plano visual, mantendo a pesquisa, criação de lead, notificações e avatar existentes.

O Dashboard e os módulos operacionais priorizarão dados e ações reais. A composição reduzirá a sensação de “card dentro de card”: agrupamentos estruturais poderão usar superfície mais baixa que seus itens, e tabelas/canvases conservarão densidade profissional.

## Cobertura de páginas

1. Fundação: tokens, temas, reset, foco, transições, superfícies, controles, overlays e fallback de blur.
2. Shell: sidebar, topbar, main-content e navegação responsiva usados pelas rotas autenticadas.
3. Dados e operação: Dashboard, Pipeline, Leads, Analytics, Tarefas, Agenda, Propostas e Inbox/WhatsApp.
4. Administração e configuração: Equipe, Papéis, Integrações, CNPJ, Utilitários, Configurações e Pipeline Builder.
5. Fluxos especiais: Automações/canvas, Login, recuperação quando presente e 404.

Cada grupo será atualizado por estilos compatíveis com o HTML e JavaScript atuais; só haverá alteração de HTML para carregar a camada global ou adicionar classes puramente semânticas que não interfiram em comportamento.

## Responsividade, acesso e movimento

- Desktop conserva a densidade e tabela comparável; tablet reduz grids por necessidade de conteúdo; mobile ativa a navegação já existente e reorganiza ações sem esconder informação crítica.
- Não haverá `overflow-x: hidden` global como correção de layout. Tabelas que precisarem de duas dimensões terão rolagem contida e identificável.
- Texto informativo terá contraste efetivo adequado; foco será visível; alvos frequentes manterão área confortável; estados não dependerão apenas de cor.
- Transições de superfície e feedback serão curtos. `prefers-reduced-motion` reduzirá movimento sem esconder conteúdo ou estados.

## Riscos e proteção contra regressão

| Risco | Proteção |
| --- | --- |
| Cascata entre tema, premium e CSS por página | Consolidar tokens antes de migrar componentes e inspecionar seletores conflitantes. |
| Glass reduz legibilidade | Usar opacidade por nível, borda/reflexo contido, texto semântico e fallback opaco. |
| Scripts dependem de classe/ID | Não renomear nem remover seletores usados em `js/`; validar ações reais após cada lote. |
| Overlay/modal quebra foco ou scroll | Preservar estrutura e `z-index` existentes; validar abertura, fechamento, conteúdo longo e teclado. |
| Responsividade quebra tabelas/canvas | Revisar 1440px, 390px e reflow estreito por grupo de telas. |

## Estratégia de verificação

Em cada lote: checagem de sintaxe dos scripts tocados (se houver), carregamento das rotas afetadas, interação principal de cada página, modal/dropdown associado e visual em desktop/mobile. Ao fim: testes disponíveis no backend, testes de UI existentes, e inspeção visual ampla/estreita das rotas representativas. Nenhuma declaração de conclusão dependerá apenas de build ou screenshot.

## Critérios de aceitação verificáveis

- Todas as rotas listadas acima carregam o sistema visual sem perder navegação, formulários, filtros, drag/drop, canvas, autenticação ou persistência.
- Sidebar, topbar, componentes de entrada, tabelas e overlays compartilham tokens e aparência coerente.
- Tema escuro padrão é legível e mantém o indigo IBEX; os demais temas continuam alternáveis.
- Modais e drawers mantêm conteúdo legível, foco/scroll operativo e camadas corretas.
- A interface é revisada em viewport ampla e estreita, com movimento reduzido quando aplicável.
- Testes disponíveis permanecem verdes ou falhas preexistentes são documentadas com precisão.
