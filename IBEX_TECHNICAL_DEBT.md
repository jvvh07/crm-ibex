# IBEX CRM — débitos técnicos

Auditoria original: 25/11/2026, somente leitura. Atualização de SEC-01: 04/12/2026, correção local e testes descritos abaixo. P0 = bloqueio de segurança antes de exposição pública; P1 = integridade/funcionalidade principal; P2 = operação/manutenção/UX. Confirmado no código não significa explorado ou reproduzido no ambiente remoto.

| ID / prioridade | Evidência e problema | Impacto / condição | Critério de resolução |
|---|---|---|---|
| SEC-01 / P1 alto — corrigido localmente; validação remota pendente | `js/storage.js`: listagens e mutações de leads/clients agora filtram a equipe ativa; updates não enviam team_id; escrita exige retorno de um registro. Cache, busca, duplicidade, formulários e respostas antigas são isolados por contexto. Atividades derivadas são atualizadas na troca; histórico do drawer descarta respostas de equipe, lead ou requisição anterior | Corrige mistura de registros autorizados de duas equipes na aplicação. Não altera a autorização/RLS existente nem afirma que requisições externas de um membro de ambas as equipes ficam restritas à seleção local | 111 testes locais aprovados, incluindo regressão A/B, CRUD, troca durante requisição, logout, seleção/formulários e dois testes de navegador da página Equipe com serviços simulados. Revisão independente concluída; falha no histórico identificada e correção revisada. Supabase real/RLS não testados; nenhuma migration ou escrita remota |
| SEC-02 / P1 alto — corrigido localmente; validação remota pendente (08/12/2026) | `js/permissions-data.js`: removidos fallback admin e fail-open; Supabase usa `has_team_permission`, sem confiar em matriz local. Snapshot invalidado no logout/troca de equipe e respostas antigas descartadas. `js/roles.js`: matriz remota começa vazia, bloqueia edição até resolução, respeita admin/plataforma, protege mudanças concorrentes e confirma persistência antes de atualizar | Correção da decisão visual, não comprovação de bypass nem substituição da autorização no servidor. Labels legados sem equivalente explícito no RBAC permanecem negados. Não foram adicionadas restrições de menu. O helper não tinha consumidores de `can` nos demais módulos | 69 testes locais aprovados (incluindo um teste Chromium de Papéis e dois de Equipe, com serviços simulados), sintaxe válida nos dois scripts. Revisão independente encontrou falha de persistência local, reproduzida por teste e corrigida. RPC/RLS implantados e contas reais com papéis distintos ainda precisam de validação remota. Nenhuma migration, policy ou dado remoto alterado |
| SEC-03 / P0 condicional — corrigido localmente em 11/12/2026; publicação pendente | `supabase/functions/automation-worker/index.ts`: segredo ausente, vazio ou apenas espaços retorna 503; header ausente/incorreto retorna 401, antes de reservar jobs. `config.toml` mantém o contrato Cron sem JWT | Reproduzido localmente: antes da correção, segredo ausente/vazio permitia RPC privilegiada. Nenhuma exploração remota comprovada. Não houve deploy, alteração de secrets ou de banco | 8 testes do handler real com Deno/I/O simulados aprovados; 21 testes focais incluindo Canvas/controles aprovados. Revisão independente sem bloqueios. Publicar somente com autorização e validar Cron remoto |
| DATA-01 / P1 alto | 021_crm_core.sql:23 cria contacts; 024_clients_mvp.sql:17 cria clients; UI Contatos/WhatsApp grava clients | Duas entidades semanticamente diferentes apresentadas como uma; deals.primary_contact_id referencia contacts, não clients. Corrige conclusão anterior de que não havia contacts | Definir contrato de contato versus cliente e integração incremental, preservando ambos os conjuntos |
| DATA-02 / P1 alto | Índices telefone/e-mail de clients em 024 são não únicos; createClient faz consulta prévia | Envios concorrentes em navegadores diferentes podem duplicar registros. Guarda de submit cobre só instância local | Operação transacional/idempotente ou regra de unicidade aprovada após avaliação de dados existentes |
| WA-01 / P1 alto | backend/services/whatsapp/provider.js só trata connection.update/messages.upsert; normalize.js:8 descarta fromMe | Mensagens enviadas pelo telefone/outro dispositivo não são sincronizadas por esse caminho; não há listener de recibos para atualizar entrega/leitura | Testar eventos do dispositivo e recibos ponta a ponta |
| WA-02 / P1 alto | normalize.js não extrai pushName; repository.js:60 persistInbound não envia nome, mídia ou replyTo | Identificação incompleta, mídia/resposta recebida perde informações entre normalizador e persistência | Preservar metadados permitidos e provar recebimento/texto/mídia/identidade |
| WA-03 / P1 médio | repository.js:32,37 ordena timestamp e id mas cursor usa apenas lt(timestamp) | Registros com horário igual na fronteira da página podem desaparecer do histórico/lista | Cursor composto e teste de empate |
| AUTO-01 / P1 alto | automation-worker/index.ts executa apenas sucessores e-mail imediatos de delay; conclui job para demais sucessores | Canvas sugere recursos que o executor não realiza; logs podem dar impressão de fluxo completo | Executor validado por tipo/edge e rejeição explícita de recurso não implementado; manter bloqueio de ativação enquanto parcial |
| INT-01 / P1 médio | integrations.js:356–399 usa timers para conectar/testar; logs sintéticos em torno de 466 | Usuário pode interpretar simulação como OAuth/envio real | Separar estado demonstrativo e exigir retorno verificável do provedor |
| PIPE-01 / P1 médio | pipeline-builder.js:94–107 persiste configuração no navegador | Equipes/dispositivos podem visualizar configuração divergente; não é configuração compartilhada remota | Persistência compartilhada com compatibilidade e testes entre dispositivos |
| LOAD-01 / P2 | storage.js:174 em diante carrega coleções em paralelo; módulos opcionais convertem erro em [] | Lista vazia pode ocultar indisponibilidade/migration ausente; carregamento global acoplado | Estado de erro distinto de vazio e cargas por módulo sem perder contexto |
| UX-01 / P2 | HTMLs repetem shell; components.js injeta e normaliza navegação; tema possui engine e patch | Possibilidade de divergência visual, seletor sobreposto e ordem de CSS frágil. Não se afirma defeito em todas as telas | Regressão visual/teclado por rota e consolidação incremental das fontes de navegação |
| UX-02 / P2 | settings.js:375 anuncia upload de perfil futuro | Ação não entrega upload | Implementar fluxo ou indicar indisponibilidade claramente |
| OPS-01 / P1 médio | backend/package.json separa start, start:scraper, start:whatsapp; login.js mantém fallback localhost:3000 | Processo errado/worker ausente produz funcionalidade parcial e Failed to fetch; falha atual de infraestrutura não foi reproduzida | Procedimento único verificável de inicialização, saúde dos processos e configuração coerente |
| QA-01 / P1 alto | 36 testes focais aprovados com mocks/VM/contratos; RLS real não executada | Verde local não prova isolamento, persistência real nem entrega WhatsApp | Homologar usuários de duas equipes, sessão restaurada, autorização e erro de rede em staging |
| DOC-01 / P2 | PRODUCTION_READINESS de 28/10 e planos recentes contêm premissas divergentes do código | Próxima execução pode repetir decisões incorretas (ex.: contacts inexistente) | Usar estes documentos como diagnóstico datado; atualizar documentação após decisão e validação |

## Segurança e infraestrutura: pendências não comprovadas

Achados complementares da revisão independente:

- **CTX-01 / P1:** em js/workspace-context.js, createCoordinator.run finaliza com pending.delete(id) incondicional. invalidate remove a entrada, mas não cancela a Promise antiga; se outra resolução usar a mesma chave, o finally antigo pode apagar a entrada nova. A deduplicação deixa de valer nesse intervalo. Confirmado pelo algoritmo, sem reprodução dinâmica nesta etapa. Critério: finalizar/remover somente a própria operação e testar invalidação seguida de nova resolução.
- **DEP-01 / P2:** js/supabase-client.js:54 importa SDK de CDN com @2, sem versão exata; bootstrap depende da disponibilidade e resolução externa. Não houve falha de CDN comprovada nesta auditoria.
- **QA-02 / P2:** backend/package.json possui test:whatsapp separado e npm test não inclui toda a suíte desse serviço; sucesso de npm test não equivale a cobertura total.

- O histórico contém compartilhamento de credenciais. Rotação posterior não foi verificada. Não reproduzir segredos; conferir revogação antes de publicação.
- Não houve acesso ao catálogo remoto: aplicação de 001–025, policies efetivas, grants, Storage privado, webhooks, Cron, backups e restore permanecem não verificados.
- Há backend legado SQLite/JWT além de Supabase. Inspecionar configuração efetiva do deploy antes de afirmar que caminho legado está inacessível.
- A revisão não demonstrou falha concreta de CORS em produção, vazamento entre equipes sem vínculo ou perda de dados efetiva. São alegações que exigem evidência própria.
- Privacidade por equipe não é privacidade individual. A operação compartilhada aprovada permite que membros autorizados vejam contatos; não prometer conversas privadas sem regra específica comprovada.

## Verificação realizada

Comando: node --test tests/whatsapp-contacts.test.cjs tests/whatsapp-contact-save-ui.test.cjs tests/clients-storage.test.cjs tests/clients-ui.test.cjs tests/lead-duplicates.test.cjs tests/whatsapp-inbox-ui.test.cjs.

Resultado: 36 testes, 36 aprovados, 0 falhas. Cobre normalização de telefone, validação, correspondência por equipe, guarda de submit, duplicidade, erro/retry, vínculo com Lead, persistência simulada de clientes, navegação de conversa, envio simulado e descarte de respostas atrasadas. Parte dos testes de UI só verifica estrutura textual, não comportamento real.

Não executados: suíte completa, gravações remotas, teste RLS real, envio a contatos reais, ingestão de mídia real, auditoria de dependências online, inspeção manual de todos os botões e dispositivos. Portanto nenhum módulo deve receber selo de produção com base somente neste resultado.

## Ordem recomendada para etapa futura

1. Confirmar proteção do worker e isolamento de equipe ativa; resolver autoridade de permissões.
2. Definir contatos/clientes e concorrência de criação sem apagar cadastros.
3. Corrigir sincronização, metadados e paginação WhatsApp.
4. Delimitar automações e integrações realmente executáveis.
5. Homologar banco, processos, CRUD e interface por módulo em ambiente controlado.

Esta lista é diagnóstico, não autorização para migrations ou alterações remotas.

## Validação incremental — 11/12/2026

- SEC-03: teste regressivo reproduziu o problema antes da correção; 8/8 testes passaram depois. A regressão de automações/Canvas totalizou 21/21.
- `npm.cmd test` em `backend`: execução inicial 45/52; o mock antigo do Prospector fornecia `getCurrentContext` em vez de `resolveWorkspaceContext`, e o contrato de URL esperava 3000 em vez de 3001. Atualizados somente os testes; execução final sequencial 52/52 aprovada, incluindo sintaxe, cache, seleção, cancelamento, falhas, exportação e WhatsApp. Uma execução paralela focal teve timeout de 1500 ms na estabilidade de um botão WhatsApp; passou na suíte sequencial padrão. Não é validação remota dessas integrações nem cobertura integral do CRM.
- Proteção do histórico de acessos: conta real Membro com `crm.read` em equipe temporária; escrita de acesso 204, consulta da API 403, consulta direta RLS sem registros e tela/URL administrativa sem histórico. Conta/equipe removidas e permissões originais comparadas sem alterações. Isso não equivale à homologação completa de SEC-01/SEC-02.
