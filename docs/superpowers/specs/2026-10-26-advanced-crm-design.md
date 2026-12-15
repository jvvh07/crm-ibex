# IBEX CRM Avançado — Especificação de Design

## Objetivo

Evoluir o IBEX para um CRM comercial completo, com capacidades próprias inspiradas em práticas públicas de mercado, sem copiar interface, código ou conteúdo de terceiros. A identidade visual, as rotas e as funcionalidades existentes permanecem preservadas.

## Escopo e ordem de entrega

1. **CRM Core:** negociações, empresas, contatos, pipelines, atividades e histórico.
2. **Comercial:** produtos/serviços, itens de negociação, propostas versionadas e previsão de receita.
3. **Gestão:** metas, filtros salvos, visibilidade por equipe e análises comerciais.
4. **Inteligência operacional:** priorização explicável, alertas de SLA e relatórios de conversão, ciclo e origem.

Cada bloco deve funcionar de forma independente antes do seguinte. Nenhuma tabela atual será removida.

## Estado atual observado

- O frontend é HTML/CSS/JavaScript, com páginas de Dashboard, Pipeline, Leads, Tarefas, Agenda, Equipe, Papéis, Propostas, Automação, Inbox, Analytics e Configurações.
- Supabase já fornece Auth, RLS multi-tenant e RBAC; `team_id` é o limite obrigatório de isolamento.
- `leads`, `tasks`, `proposals`, `automations`, inbox e auditoria já existem; regras de isolamento e referências entre equipes estão em migrations `001`, `007` a `020`.
- O backend SQLite é apenas legado de desenvolvimento e não deve ser usado em produção.

## Arquitetura funcional

### CRM Core

`lead` continua como a entrada rápida e compatível. Uma ou mais `deals` (negociações) podem nascer de um lead. Uma negociação vincula um contato principal, uma empresa, um pipeline e uma etapa; registra responsável, valor previsto, previsão de fechamento, estado (`open`, `won`, `lost`, `paused`) e motivo de perda.

`companies` e `contacts` são entidades reutilizáveis por equipe. Leads existentes permanecem íntegros; uma migração idempotente cria somente as relações necessárias, sem apagar ou duplicar registros.

Uma `deal_activity` imutável registra criação, mudança de etapa, reatribuição, nota, tarefa, transferência, ganho e perda. A timeline é a única fonte de leitura para o histórico da negociação, exibida no detalhe já existente de lead/negócio.

### Comercial

`products` pertence à equipe. `deal_items` fixa a descrição, quantidade, preço unitário, desconto e impostos opcionais do momento da venda. Propostas continuam na tabela atual e passam a poder referenciar uma negociação, mantendo `lead_id` por compatibilidade durante a transição.

### Gestão

`sales_goals` registra alvo, período, equipe e membro opcional. `saved_views` preserva filtros validados, escopo e ordenação por usuário/equipe. Consultas de dashboard e analytics devem derivar de negociações e atividades reais, sem criar dados fictícios.

### Inteligência operacional

Uma função determinística produz `priority_score` e motivos: valor, inatividade, tarefa atrasada, previsão próxima, estágio e origem. A interface mostra os critérios usados e a ação sugerida; não promete IA ou probabilidade sem modelo validado.

## Dados, permissões e segurança

- Todas as tabelas novas incluem `team_id uuid not null`, referência a `teams`, índices compostos por equipe e RLS.
- Leitura exige `crm.read`; criação/edição exige `crm.write`; configurações de pipeline/catálogo exigem permissões administrativas específicas já existentes ou novas permissões documentadas.
- Triggers validam que contato, empresa, lead, responsável, pipeline e etapa pertencem à mesma equipe.
- Alterações sensíveis geram `audit_logs`; nenhuma chave privada chega ao navegador.
- Ganhar/perder é transição controlada: perda exige motivo, ganho registra data e valor final. Mudanças repetidas devem ser idempotentes e auditáveis.

## Experiência e compatibilidade

- Pipeline e Leads preservam markup, rotas, tokens de cores, modo escuro/claro e atalhos existentes.
- Novos dados aparecem como seções e painéis dentro das telas atuais; nenhuma página é substituída por uma cópia de outro produto.
- Estados de loading, vazio, erro e acesso negado são explícitos e acessíveis.
- Automação, Agenda, Inbox, WhatsApp e Propostas recebem referências de `deal_id` de maneira opcional; integrações antigas que usam apenas `lead_id` seguem válidas.

## Contratos de interface

- Camada Supabase expõe métodos focados: `listDeals`, `getDeal`, `createDeal`, `updateDeal`, `moveDeal`, `closeDeal`, `listDealActivities`, `createCompany`, `createContact`, `listProducts`, `saveView`.
- Métodos recebem `teamId` e validam o contexto ativo antes da operação.
- A interface não envia `team_id` arbitrário como autoridade: RLS e triggers são a fonte final de segurança.

## Critérios de aceite

- Criar, editar, mover, reatribuir, ganhar, perder e consultar uma negociação.
- Exibir histórico completo e cronológico da negociação.
- Relacionar empresa, contato, produtos, tarefas e proposta sem quebrar o fluxo de lead atual.
- Filtrar por pipeline, etapa, responsável, situação e período; salvar uma visão própria.
- Bloquear leitura/escrita entre equipes e registrar operações auditáveis.
- Atualizar dashboard e métricas com dados reais de negócio.
- Validar migrations, políticas RLS e comportamento UI com testes automatizados e fluxo manual autenticado.

## Decisões de implementação pendentes

- A publicação dependerá de um banco PostgreSQL ativo com suporte a Auth/RLS. A migração de Supabase para Neon não está concluída; Neon isolado não substitui Supabase Auth/RLS sem uma camada de autenticação definida.
- PDF e assinatura eletrônica de proposta ficam fora do primeiro bloco comercial; propostas serão versionadas e vinculadas antes disso.
- A priorização inicialmente será determinística; um modelo de IA só entra após definição de dados, privacidade, custo e avaliação.
