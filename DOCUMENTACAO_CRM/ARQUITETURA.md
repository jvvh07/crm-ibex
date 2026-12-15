# Mapa técnico

## Entrada e execução

O usuário abre o Express de backend/scraper-server.js. A fábrica backend/scraper-app.js entrega os HTML de raiz, rotas / e /utilitarios, recursos permitidos de js, css e assets, API do prospector, atendimento e auditoria. A rota desconhecida de documento retorna 404.html. backend/server.js e database.sqlite pertencem à linha legada. O comando de trabalho está em backend/package.json.

Aplicação multipágina Vanilla. Cada HTML escolhe scripts e folhas de estilo. Verifique a ordem específica antes de editar um módulo. js/app.js organiza inicialização e navegação, js/state.js e js/storage.js mantêm estado e acesso, js/components.js e js/ui.js atendem controles compartilhados. js/loading.js gerencia carregamento. O cliente Supabase também faz chamadas diretas com sessão do usuário. O Express não é o único caminho de dados.

## Fluxos e dependências

| Área | Entradas e código em js/ | Contrato a preservar |
|---|---|---|
| Acesso | login.html, login, supabase-client, workspace-context, team-context | Sessão → convite → associação → equipe ativa → dados |
| Equipe e papéis | team.html, roles.html, team, roles, permissions-data, access-audit | Membro, função, permissões por equipe, RLS e checagem de admin |
| Painel e indicadores | index.html, analytics.html, dashboard-premium, dashboard-widgets-extra, charts, analytics, sales-insights | Escopo, período, moeda e contagens |
| Negociação | pipeline.html, pipeline-builder.html, leads.html, pipeline, pipeline-builder, leads, deals, deal-priority | ID estável, etapa, responsável, histórico, filtro |
| Relacionamento | clients.html, clients, whatsapp-contacts | clients e client_folders separados de contacts, companies e leads |
| Catálogo | products.html, proposals.html, products, proposals | products, product_categories, inventory_movements, proposal_items, deal_items |
| Agenda | tasks.html, calendar.html, tasks, calendar, realtime-features | Prazo, vínculo, estado, atribuição, notificações |
| Automações | automations.html, automations, storage, supabase/027 a 029 | Grafo, receita, cron, fila, auditoria |
| Prospecção | utilitarios.html, utilitarios, backend/services/scraper | Job temporário, sessão e exportação |
| WhatsApp | utilitarios.html, inbox.html, whatsapp-admin, whatsapp-inbox, whatsapp-contacts | API local, backend/services/whatsapp, worker separado e Supabase |
| E-mail e empresa | inbox.html, cnpj.html, integrations.html, inbox, cnpj, integrations | Edge Functions, registros de entrega e provedores externos |
| Preferências | settings.html, settings, theme-engine, theme-engine-patch, custom-selects | Tema, estado de controles e preferências |
| Página de erro | 404.html, sandblast | Canvas, animação, recorde e retorno |

## Onde investigar

- Falta de equipe ou autorização percorre sessão, definição da equipe ativa, carregamento de permissões, filtro de consulta, políticas e RPC. Um membro pode participar de mais de uma equipe.
- Em duplicidade, medir chamadas e IDs antes de alterar o DOM. Verificar inicialização, listeners, gravação, resposta atrasada e eventos Realtime. Não apagar leads para corrigir renderização.
- Para alertas internos rastrear escrita em notifications, destinatário e sino. Para atrasos, verificar o executor com a janela fechada. Arquivo de função local não implica publicação.
- Regras SQL locais são histórico de evolução. Compare o estado observado em catalogo.json, o código atual e os planos antigos. O catálogo não é um script de instalação. Não executar toda a pasta supabase em sequência.
