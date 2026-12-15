# Central de Clientes — Design

## Objetivo

Adicionar a rota Clientes ao IBEX CRM como a carteira persistente e isolada por equipe. Um lead movido para `won` torna-se cliente sem duplicação; clientes também podem ser cadastrados manualmente.

## Evidência da arquitetura atual

- O CRM é Vanilla JS com páginas HTML, controladores por módulo e `IbexStorage` como camada de cache e persistência.
- `leads` e `tasks` já são persistidos por `team_id`; `updateLead()` e `moveLeadStage()` em `js/storage.js` são o caminho comum para mudança de etapa.
- O estágio ganho é `won`; não há tabela, API local ou cache de clientes/pastas no projeto. Armazenar a carteira apenas no localStorage violaria o requisito de persistência por equipe.
- Os módulos existentes usam shell estático, `js/ui.js`, `js/components.js`, tokens CSS e testes Node focais.

## Decisão

Criar duas entidades persistentes: `client_folders` e `clients`. Ambas terão `team_id`; `clients.source_lead_id` será único por equipe quando houver lead de origem. A conversão será executada no caminho central de atualização do lead e repetida de forma segura: o mesmo lead ganho atualiza o mesmo cliente em vez de inserir outro.

Não será executada nenhuma alteração remota nesta etapa. A migration será criada somente depois da revisão da Parte 1 e continuará sendo aplicada manualmente pelo responsável pelo Supabase.

## Interface

A página `clients.html` reutilizará o shell global. Ela terá indicadores da carteira, filtros, pesquisa, alternância lista/kanban, botão Novo cliente e estado vazio real. Pastas serão colunas reordenáveis; clientes poderão ser movidos entre elas. O drawer de cliente seguirá os modais e componentes existentes.

## Entregas incrementais

1. Fundação: contrato de dados, migration local não executada, API/cache de clientes, rota e navegação; sem apagar ou converter registros atuais.
2. Carteira: CRUD de pastas e clientes, lista/kanban, movimentos e prevenção de duplicidade.
3. Pipeline: conversão automática no estágio `won`, reabertura preservada e cobertura de idempotência.
4. Operação: filtros compostos, métricas, detalhes, tarefas/atividades relacionadas e testes visuais/funcionais.

## Segurança e limites

- RLS seguirá o padrão de `team_members` já usado pelas tabelas de CRM; sem políticas permissivas ou bypass de equipe.
- Exclusão de pasta não excluirá clientes: exigirá mover os clientes para outra pasta ou para “Sem pasta”.
- Exclusão de cliente exigirá confirmação visual e não excluirá o lead de origem.
- Tarefas, atividades e negócios permanecem vinculados ao lead enquanto não houver uma migração explícita de seus contratos; o detalhe do cliente os exibirá por `source_lead_id`.

## Critérios de aceite por etapa

- Uma equipe só lê e altera seus próprios clientes e pastas.
- Criar, atualizar e converter o mesmo lead ganho nunca cria duplicatas.
- Alterar o estágio de volta não remove o cliente nem seu histórico.
- Drag-and-drop persiste somente depois da escrita remota bem-sucedida.
- Nenhuma métrica usa valores fictícios ou soma registros duplicados.
