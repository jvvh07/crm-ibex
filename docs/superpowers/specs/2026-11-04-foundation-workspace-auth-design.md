# IBEX CRM — Fundação de Sessão, Workspace e RBAC

## Objetivo

Tornar a sessão Supabase e a equipe ativa determinísticas antes de qualquer
operação dependente de tenant. A fase corrige o fluxo de workspace, convites e
papéis sem alterar dados existentes, sem substituir a arquitetura Vanilla JS e
sem criar migration preventiva.

## Contexto confirmado

- O frontend usa `js/supabase-client.js` para Supabase Auth, memberships,
  workspace ativo e RPCs de equipe.
- `login.js` chama `ensureWorkspace()` após login, mas uma sessão restaurada ou
  uma rota aberta diretamente pode iniciar o CRM sem passar por esse fluxo.
- `storage.js` exige uma sessão, porém o contexto de tenant é resolvido mais
  tarde, de forma repetida, por cada módulo.
- `team.js` já evita falhar ao hidratar sem membership. O formulário de convite
  agora também recusa contexto sem `team_id`, mas isso ainda não resolve a
  ausência do bootstrap de workspace.
- As migrations `012_team_management.sql` e `013_team_rbac_management.sql`
  já contêm RPCs atômicos para criar equipe, convidar, aceitar convite e alterar
  membros. A função `create_team` cria a membership Admin e a matriz de
  permissões na mesma transação.
- O estado de aplicação das migrations, o ambiente Supabase conectado e a RLS
  remota não foram verificados; nada nesta fase executará DDL ou DML remoto sem
  autorização específica.

## Escopo

### Incluído

1. Resolver sessão, perfil, memberships e equipe ativa em um único fluxo
   compartilhado, deduplicando consultas simultâneas.
2. Executar esse fluxo antes de páginas administrativas consumirem dados de
   equipe.
3. Criar workspace somente para usuário autenticado sem membership, com proteção
   contra chamadas duplicadas no mesmo carregamento.
4. Preservar e validar seleção de equipe ativa para usuários com múltiplas
   memberships.
5. Melhorar feedback para usuário sem equipe, sessão inválida, profile ausente
   e falhas transitórias de rede.
6. Validar convite, aceite e hierarquia Admin/Manager/Member usando os RPCs e
   contratos existentes.
7. Adicionar testes locais de regressão e documentar o que exige homologação.

### Excluído

- Alterar design system, rotas comerciais, entidades de CRM ou dados existentes.
- Criar migration `024` por hipótese; uma migration incremental só será proposta
  se teste ou inspeção controlada comprovar defeito no schema/RLS.
- Executar migrations, Edge Functions, smoke test RLS remoto, deploy ou alterar
  usuários reais.
- Substituir Supabase pelo backend SQLite/Express ou usar SQLite em produção.
- Reestruturar os módulos de CRM fora dos pontos de sessão e tenant.

## Decisão arquitetural

Adicionar ao adaptador Supabase uma resolução única de contexto, consumida por
`storage.js` e módulos administrativos. O adaptador continuará sendo a única
camada que fala com Supabase; páginas não consultarão memberships diretamente.

### Contrato proposto

`resolveWorkspaceContext(options)` será exposto por `window.IbexSupabase`.

- `options.ensureWorkspace` é `false` por padrão. Quando verdadeiro, permite
  criar o workspace pessoal somente após confirmar que a sessão e o profile são
  válidos e que a lista de memberships está vazia.
- Chamadas concorrentes compartilham a mesma Promise durante a resolução. Não
  haverá duas chamadas a `create_team` para o mesmo usuário/carregamento.
- O retorno preserva o formato atual: `{ user, profile, membership, memberships }`.
- A equipe ativa é escolhida nesta ordem: equipe salva no `localStorage` e ainda
  válida; primeira membership ativa por `joined_at`; `null` se não existir.
- Em sucesso, a seleção é persistida por usuário. Em erro, não sobrescreve a
  seleção existente nem usa dados mock como se fossem dados remotos.

`getCurrentContext()` permanecerá como compatibilidade e delegará para o novo
resolver sem criação implícita. `ensureWorkspace()` delegará para o resolver
com criação explicitamente habilitada.

## Fluxo de dados

1. O carregamento autenticado aguarda `resolveWorkspaceContext({
   ensureWorkspace: true })` uma vez.
2. O adaptador obtém sessão/usuário, profile e memberships ativos.
3. Com membership, seleciona e persiste a equipe ativa; a aplicação pode buscar
   leads, tarefas e configurações da equipe.
4. Sem membership, cria o workspace pessoal pelo RPC existente e relê o
   contexto. Se a criação falhar, a aplicação mostra estado de recuperação;
   nenhuma página tenta convidar, gravar ou simular equipe.
5. Convite em URL é aceito antes da criação automática; após aceite, a equipe do
   convite torna-se ativa.
6. Módulos de Equipe, Papéis, Configurações, Inbox, Utilitários e WhatsApp
   recebem um contexto pronto ou mostram estado bloqueado e acionável.

## Erros e UX

- Sem sessão: redirecionar para `login.html` com retorno seguro à rota atual.
- Sessão válida sem workspace: exibir progresso local enquanto o workspace é
  criado; em falha, mostrar ação de tentar novamente, sem renderizar membros
  mockados como se fossem reais.
- Membership salva que foi removida/suspensa: apagar somente a preferência
  inválida e escolher outra membership permitida; caso não exista, seguir o
  fluxo de usuário sem equipe.
- Falha de profile/membership/RPC: mensagem genérica e acionável, sem detalhes
  internos, tokens ou informações de outros tenants.
- Convite inválido, expirado ou de e-mail diferente: preservar a sessão atual,
  informar a falha e não criar membership nem workspace extra.

## Segurança e integridade

- Toda autorização continua no Supabase via `has_team_permission`, RLS e RPCs.
- O frontend usa permissões apenas para habilitar ou ocultar controles; não é
  fonte de autorização.
- `create_team_invitation_v2`, `accept_team_invitation` e `update_team_member`
  permanecem os únicos caminhos administrativos existentes para convite, aceite
  e mudança de papel.
- Não inserir `team_id` controlado pelo usuário em SQL, nem expor credenciais de
  serviço no navegador ou nos testes.
- Antes de uma eventual migration, reproduzir o problema em homologação e
  registrar tabela, policy, função e cenário afetados.

## Arquivos previstos

| Arquivo | Responsabilidade |
| --- | --- |
| `js/supabase-client.js` | Resolução única de contexto e compatibilidade dos métodos atuais. |
| `js/storage.js` | Bloquear carregamento de dados remotos até o contexto estar pronto. |
| `js/app.js` | Coordenar bootstrap visual sem manter overlay global desnecessário. |
| `js/team.js` | Consumir contexto resolvido e renderizar estado vazio real. |
| `js/roles.js`, `js/settings.js`, `js/inbox.js`, `js/whatsapp-admin.js` | Usar o contrato compartilhado nos pontos dependentes de equipe. |
| `tests/workspace-context.test.cjs` | Regressões de seleção, criação única e erros do contexto. |
| Testes de módulo existentes | Confirmar que convite/WhatsApp/Inbox não perdem comportamento. |

## Estratégia de testes

### Local e automatizada

- Sessão ausente não tenta criar workspace.
- Sessão válida sem membership cria uma única equipe e a retorna como ativa.
- Chamadas concorrentes não duplicam o RPC de criação.
- Usuário com duas equipes conserva preferência válida e troca somente para
  membership autorizada.
- Membership inválida não chega a `inviteMember` nem a chamadas de dados.
- Convite válido seleciona a equipe aceita; token inválido não muda o contexto.
- Admin, Manager e Member recebem controles coerentes; o servidor continua
  sendo responsável pela decisão final.
- Suítes já existentes de login, equipe, WhatsApp, Inbox e controles continuam
  verdes após cada tarefa.

### Homologação Supabase necessária

- Criar dois usuários e duas equipes de teste.
- Validar SELECT/INSERT/UPDATE/DELETE cruzados entre tenants.
- Confirmar criação, convite, aceite, expiração e mudança de papel com JWTs
  reais.
- Executar `npm.cmd run test:rls` somente contra ambiente descartável, pois o
  script cria e remove identidades temporárias.

## Critérios de aceite

- Sessão e equipe ativa ficam resolvidas antes de operações administrativas.
- Admin cria workspace e convida membro sem erro de `team_id` nulo.
- Aceite atribui membership, papel e equipe ativa corretos.
- Usuário sem membership recebe feedback compreensível e não vê sucesso falso.
- Admin/Manager/Member seguem as limitações existentes no RPC/RLS.
- Nenhuma migration é criada ou aplicada sem evidência de problema de banco e
  autorização explícita.
- Testes locais relevantes passam; testes externos ficam marcados como não
  executados até haver homologação.

## Riscos conhecidos

- A cópia atual não possui histórico Git acessível, portanto commits e diff de
  base não são verificáveis nesta etapa.
- O estado real do projeto Supabase e das migrations não pode ser inferido apenas
  do código local.
- O backend SQLite é legado; qualquer resultado dele não comprova RLS nem
  isolamento multi-tenant.
