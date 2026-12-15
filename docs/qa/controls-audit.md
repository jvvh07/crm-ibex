# Auditoria de controles — IBEX CRM

Atualizado em 04/11/2026. Esta lista registra apenas evidências executadas;
ela não representa validação completa do CRM.

## Validados por teste automatizado

| Área | Controles / comportamento | Evidência |
| --- | --- | --- |
| Leads | Criar/editar não duplica submissão; alerta de possível duplicidade por e-mail, telefone e CNPJ | `lead-duplicates.test.cjs` |
| Leads — bootstrap | O controlador da página só inicia depois do cache/sessão do app e não duplica a instância | `leads-bootstrap.test.cjs` |
| Leads | Arquivamento em lote preserva seleção até a confirmação; mudança de estágio e responsável persistem antes de limpar a seleção | `destructive-actions.test.cjs`, `lead-drawer-actions.test.cjs` |
| Drawer do Lead | Nova tarefa abre já vinculada; notas abrem área persistente; concluir tarefa aguarda gravação e desfaz o estado em erro | `lead-drawer-actions.test.cjs` |
| Tarefas, Agenda e Leads | Fechar formulário alterado pede confirmação no modal do IBEX | `unsaved-changes.test.cjs` |
| Dashboard | “Ver tudo” abre histórico de atividades e fecha por botão/fundo | `dashboard-activity-button.test.cjs` |
| Caixa de Entrada | “Responder” encaminha ao compositor ativo e informa quando não há conversa selecionada; lido/não lido evita cliques duplicados e trata falha de persistência; conexão de e-mail protege alterações não salvas | `inbox-reply-action.test.cjs`, `inbox-read-state.test.cjs`, `unsaved-changes.test.cjs` |
| Caixa de Entrada — WhatsApp | Assumir conversa bloqueia repetição durante a atribuição e não reatribui conversa já assumida pelo usuário | `whatsapp-inbox-ui.test.cjs` |
| Utilitários — WhatsApp | Criar equipe bloqueia submissão repetida enquanto o cadastro é persistido | `whatsapp-admin-ui.test.cjs` |
| Pipeline | Preview atualiza durante edição; persistência é agrupada e descarregada ao sair; criação usa modal próprio; checkbox de padrão não permite estado visual inválido | `pipeline-preview.test.cjs`, `pipeline-default-toggle.test.cjs` |
| Pipeline — estabilidade | Inicializa somente após o bootstrap, submete cada lead uma vez, bloqueia clique repetido, resolve estágios no render e mantém um único ciclo de DnD; controles do card não disputam a navegação | `pipeline-stability.test.cjs` |
| Carregamento | Overlay não abre em toda navegação e operações concorrentes são isoladas por token | `loading-lifecycle.test.cjs` |
| Utilitários | Sidebar preserva rotas principais e estado ativo | `utilities-sidebar.test.cjs` |
| Login | Mensagens não revelam contas existentes; falhas de serviço e rate limit têm tratamento próprio | `login-errors.test.cjs` |
| Sessão e workspace | Chamadas concorrentes compartilham resolução somente para o mesmo usuário e opções; falhas liberam nova tentativa; logout/troca de conta não reutilizam contexto pendente | `workspace-context.test.cjs` |
| Convites | Um convite é aceito antes de ler memberships ou criar workspace; criação automática ocorre uma única vez para resoluções concorrentes | `workspace-context.test.cjs` |
| Bootstrap | O storage resolve a equipe ativa antes de qualquer consulta multi-tenant e não consulta dados quando a resolução falha | `workspace-bootstrap.test.cjs` |
| Equipe | Sem equipe resolvida, convites ficam bloqueados e a tela oferece recuperação; administrador com equipe resolvida mantém o convite | `team-context.test.cjs` |
| Utilitários / WhatsApp | Administração de equipes e conversas usa o resolvedor de workspace antes de formar requisições com `team_id` | `whatsapp-admin-ui.test.cjs`, `whatsapp-inbox-ui.test.cjs` |
| Execução local | Servidor estático interno entrega a página inicial do CRM sem dependência de Python | `local-static-server.test.cjs` |

## Ainda pendente de validação manual no navegador

- Fluxo visual responsivo dos modais e foco de teclado em telas reais.
- Todos os controles de Pipeline, Analytics, Equipe, Papéis, Integrações,
  Caixa de Entrada, Propostas, Automações, Agenda e Configurações.
- Chamadas externas (Supabase, Resend, CNPJ e WhatsApp), que dependem do
  ambiente e das credenciais configuradas.
- Homologação remota de RLS, aceite de convite real, troca de conta e isolamento
  entre times. Não foi executada nesta etapa para preservar os dados e cumprir
  o escopo sem alterações remotas.
- Consulta CNPJ v2 permanece deliberadamente pausada: o provedor externo
  estava indisponível durante a auditoria.
- Gestos reais de drag-and-drop, criação persistida e atualização por Realtime
  no Supabase precisam de uma sessão autenticada de homologação. Não foram
  simulados com dados remotos nesta etapa para preservar os registros atuais.

## Evidência da etapa de fundação (04/11/2026)

- `node --check` nos scripts alterados e `node --test --test-concurrency=1`
  para sessão/workspace, bootstrap, equipe, loading e login: **20 testes aprovados**.
- Testes de módulos afetados (WhatsApp admin/inbox, bootstrap e guardas de
  formulário): **11 testes aprovados**.
- A execução ampla do frontend e `backend/npm.cmd test` foi iniciada, mas o
  executor local não retornou um resumo final e deixou processos filhos de
  teste ativos. Por isso, esses comandos não são registrados como aprovação
  integral; os testes focais acima são a evidência válida desta etapa.
