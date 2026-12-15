# IBEX CRM — WhatsApp multi-equipe via Baileys

## Objetivo

Adicionar ao CRM uma caixa de entrada de WhatsApp para conversas individuais, com diversos números por organização, equipes de atendimento independentes, números compartilhados ou individuais, responsabilidade por conversa e assinatura automática por colaborador.

O MVP usa Baileys e o protocolo do WhatsApp Web. A interface e o modelo de dados não dependerão diretamente de estruturas da biblioteca, permitindo futura migração para a WhatsApp Business Cloud API. Grupos, canais e status ficam fora do escopo.

## Arquitetura

### Componentes

1. **CRM frontend:** configura equipes, membros, conexões e assinaturas em `Utilitários`; atende conversas na `Caixa de Entrada`.
2. **API Node/Express:** autentica sessão Supabase, aplica permissões, valida uploads e publica comandos na fila persistente.
3. **WhatsApp Worker:** processo Node separado que mantém conexões Baileys, processa eventos, baixa mídias, consome a fila de saída e atualiza status.
4. **Supabase Postgres:** fonte oficial para equipes, conversas, mensagens, atribuições, fila e auditoria.
5. **Supabase Realtime:** entrega alterações da inbox ao navegador.
6. **Supabase Storage:** bucket privado para anexos, acessado por URLs assinadas de curta duração.
7. **Armazenamento local protegido:** credenciais Baileys por conexão, fora do diretório público e ignoradas pelo Git.

API e worker podem iniciar juntos durante desenvolvimento, mas em produção serão processos PM2 separados. Reiniciar a API não deve desconectar as sessões do worker.

## Modelo de dados

Todas as tabelas usam UUID, `team_id` do tenant, timestamps e RLS.

### `whatsapp_teams`

- `id`, `team_id`, `name`, `description`, `is_active`
- Uma organização pode criar diversas equipes, como SDR, Closers e Suporte.

### `whatsapp_team_members`

- `whatsapp_team_id`, `user_id`, `role`, `can_manage_connections`, `can_send`
- Um colaborador pode participar de várias equipes.
- Papéis iniciais: `manager` e `agent`.

### `whatsapp_connections`

- `id`, `team_id`, `whatsapp_team_id`, `owner_user_id`
- `kind`: `shared` ou `personal`
- `phone_e164`, `display_name`, `status`, `last_connected_at`, `last_error`
- `session_key` opaca; credenciais nunca ficam nesta tabela.
- Um número pertence exatamente a uma equipe de atendimento. Conexões pessoais também possuem proprietário.

### `whatsapp_signatures`

- `team_id`, `whatsapp_team_id`, `user_id`, `enabled`, `template`
- Template padrão: `{{name}} | {{role}}`.
- A assinatura aplicada é armazenada em cada mensagem para preservar o histórico.

### `whatsapp_conversations`

- `id`, `team_id`, `whatsapp_team_id`, `connection_id`, `remote_jid`
- `phone_e164`, `contact_name`, `lead_id`, `assigned_user_id`
- `status`: `open`, `waiting`, `resolved` ou `archived`
- `last_message_at`, `last_message_preview`, `unread_count`
- Unicidade por `connection_id + remote_jid`.

### `whatsapp_messages`

- `id`, `team_id`, `conversation_id`, `connection_id`
- `provider_message_id`, `direction`, `type`, `body`
- `sender_user_id`, `signature_text`, `reply_to_message_id`
- `status`: `queued`, `sending`, `sent`, `delivered`, `read`, `failed`
- `provider_timestamp`, `error_code`, `error_message`, `raw_metadata`
- Idempotência por `connection_id + provider_message_id`.

### `whatsapp_attachments`

- `id`, `team_id`, `message_id`, `storage_path`
- `mime_type`, `file_name`, `size_bytes`, `duration_seconds`
- `width`, `height`, `thumbnail_path`, `sha256`

### `whatsapp_assignments`

- `conversation_id`, `from_user_id`, `to_user_id`, `changed_by`, `action`, `created_at`
- Registra assumir, transferir, liberar e concluir.

### `whatsapp_outbox`

- `id`, `team_id`, `connection_id`, `message_id`, `status`, `attempts`, `available_at`, `locked_at`, `locked_by`
- Fila persistente consumida com `FOR UPDATE SKIP LOCKED`.
- Chave de idempotência obrigatória para impedir envios duplicados.

### `whatsapp_audit_logs`

- Ações administrativas, conexões, transferências, exclusões e falhas de envio.

## Fluxos

### Conectar um número

1. Gerente cria uma equipe de WhatsApp e adiciona membros.
2. Gerente cria conexão compartilhada ou colaborador cria conexão pessoal autorizada.
3. API solicita conexão ao worker.
4. Worker gera QR Code e publica somente a imagem temporária; credenciais permanecem no servidor.
5. Após leitura, o worker registra telefone, nome e estado conectado.
6. Reconexão usa tentativas limitadas e backoff. Logout invalida e remove a sessão.

### Receber mensagens

1. Worker descarta eventos de grupos, status e canais.
2. Normaliza telefone e identifica tenant, conexão e equipe.
3. Faz `upsert` da conversa e tenta associar Lead por telefone normalizado dentro do mesmo tenant.
4. Persiste mensagem de forma idempotente.
5. Baixa mídia com limites de tamanho, calcula hash e envia ao bucket privado.
6. Atualiza preview, contador de não lidas e Realtime.
7. Conversa nova entra como não atribuída.

### Assumir e responder

- `Assumir conversa` define o responsável e grava histórico, mas não bloqueia outros membros autorizados.
- Presença de digitação é efêmera e não substitui autorização.
- Envio cria mensagem `queued` e item de outbox na mesma transação.
- Worker resolve a assinatura do remetente e acrescenta `\n\nNome | Cargo` ao texto ou legenda. Tipos que não aceitam texto/legenda, como reação e figurinha, recebem uma mensagem de assinatura vinculada ao mesmo item de outbox para manter a identificação visível ao destinatário.
- Mensagem guarda o autor real do CRM, a assinatura aplicada e o ID retornado pelo WhatsApp.
- Confirmações atualizam `sent`, `delivered` e `read`.

### Tipos suportados

- Texto, emojis e links.
- Imagem, GIF, figurinha e vídeo.
- Áudio recebido e gravação de voz pelo navegador.
- Documentos e PDFs.
- Localização e contato compartilhado.
- Resposta, encaminhamento e reação.
- Download e pré-visualização conforme MIME permitido.

Mensagens desconhecidas aparecem como item não suportado sem quebrar a conversa.

## Interface

### Utilitários → WhatsApp

- Lista e criação de equipes.
- Membros, cargos e permissões.
- Lista de conexões com tipo compartilhado/individual.
- QR Code, estado, última sincronização, reconectar, pausar e remover.
- Editor e prévia de assinatura por colaborador/equipe.

### Caixa de Entrada

- Filtros por equipe, número, responsável, status e não lidas.
- Lista de chats individuais com busca e paginação.
- Painel de mensagens virtualizado para históricos grandes.
- Compositor multimídia, gravação, resposta, encaminhamento e reação.
- `Assumir conversa`, transferir, liberar, resolver e reabrir.
- Associar Lead existente ou criar Lead com um clique.
- Identificação do autor interno e status de entrega.
- Indicador em tempo real de digitação.

## API interna

Endpoints sob `/api/whatsapp`, sempre autenticados com bearer Supabase e `X-Ibex-Team-Id`:

- `GET/POST/PATCH /teams`
- `GET/POST/DELETE /teams/:id/members`
- `GET/POST /connections`
- `POST /connections/:id/connect`
- `GET /connections/:id/status`
- `POST /connections/:id/disconnect`
- `DELETE /connections/:id`
- `GET /conversations`
- `GET /conversations/:id/messages`
- `POST /conversations/:id/claim`
- `POST /conversations/:id/assign`
- `POST /conversations/:id/release`
- `POST /conversations/:id/messages`
- `POST /conversations/:id/read`
- `POST /conversations/:id/lead`
- `POST /uploads/presign`

Paginação usa cursor. Payloads e arquivos possuem limites explícitos. O navegador nunca chama Baileys diretamente.

## Permissões e RLS

- Membro do tenant somente acessa equipes de WhatsApp das quais participa.
- Admin do tenant pode visualizar e administrar todas as equipes.
- `whatsapp.read`: visualizar conversas e anexos.
- `whatsapp.send`: responder e reagir.
- `whatsapp.assign`: assumir, liberar ou transferir.
- `whatsapp.manage`: equipes, membros, assinaturas e conexões.
- Conexão pessoal é administrada pelo proprietário e por Admin.
- Service role fica apenas no worker; operações do navegador usam token do usuário e RLS.
- Bucket privado valida tenant e associação antes de emitir URL assinada.

## Segurança e confiabilidade

- Sessões separadas por `connection_id`, diretório com permissões restritas e nunca servido por HTTP.
- Conteúdo externo renderizado como texto; previews não executam HTML.
- MIME, extensão, tamanho e hash de anexos validados.
- Limites iniciais configuráveis: imagem 15 MB, áudio 25 MB, vídeo 64 MB, documento 64 MB.
- Rate limit por usuário, conversa, conexão e tenant.
- Idempotência em eventos recebidos e comandos enviados.
- Retentativas da outbox com backoff e fila morta após limite.
- Desligamento gracioso encerra sockets e libera locks.
- Logs não incluem QR, credenciais, texto integral ou arquivos.
- Métricas: conexões ativas, atraso da fila, falhas, reconexões e tempo até primeira resposta.

## Testes e validação

- Migration reexecutável e testes RLS entre tenants/equipes.
- Testes do worker com sockets Baileys injetados: QR, reconexão, idempotência, todos os tipos de mensagem e desligamento.
- Testes da outbox: concorrência, retry, falha permanente e reinício.
- Testes API de autenticação, permissões, validação e isolamento.
- Testes frontend de filtros, claim, envio, uploads, estados vazios/erro e atualização Realtime.
- Teste manual com dois números reais somente após testes automatizados, sem enviar para terceiros não autorizados.

## Implantação e operação

- API e worker em processos PM2 separados.
- Diretório de sessões e Storage persistentes devem sobreviver a deploys.
- Apenas uma instância do worker pode possuir uma conexão; lease no banco evita duplicidade.
- Backups cobrem Postgres e objetos. Credenciais Baileys têm procedimento separado de recuperação/reconexão.
- Baileys é não oficial; a interface deve comunicar desconexões e permitir migração futura para a API oficial.

## Critérios de aceite

1. Uma organização cria diversas equipes e conecta diversos números.
2. Conexões compartilhadas e pessoais ficam corretamente isoladas.
3. Chats individuais recebidos aparecem em tempo real e podem ser associados a Leads.
4. Qualquer membro autorizado responde; assumir define responsabilidade sem bloquear.
5. Todas as mídias definidas são recebidas, visualizadas e enviadas dentro dos limites.
6. Toda mensagem enviada pelo CRM registra autor e recebe a assinatura configurada.
7. Reiniciar API ou worker não duplica nem perde mensagens enfileiradas.
8. RLS impede acesso entre tenants e entre equipes não autorizadas.
9. Grupos, canais e status não entram na inbox.
10. Nenhuma credencial Baileys ou arquivo privado é exposto pelo frontend.
