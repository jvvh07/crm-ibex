# Decisões e justificativas

| Decisão | Motivo e consequência |
|---|---|
| Manter HTML, JavaScript e CSS modulares com Express | Evita reescrita, dependências e regressões em eventos, rotas, temas e formulários existentes |
| Manter Supabase como ambiente operacional | Auth, associações, políticas, RPC, notificações e receitas já dependem dele. Trocar somente o banco perderia esses contratos. Neon foi avaliado, sem troca autorizada neste pacote |
| Uma origem local em 3001 | Evita desencontro entre frontend estático, login e endpoints. 3000 e 8080 aparecem em instruções e caminhos antigos |
| Resolver convite antes da criação de workspace | Evita equipes pessoais extras. A promessa de contexto deve variar por usuário e opções e expirar ao trocar de identidade |
| Escopo explícito junto com RLS | Um usuário pode estar em A e B. A regra de associação pode autorizar ambas. A interface deve atuar na equipe escolhida |
| Reaproveitar products e preservar SQL 022 | Mantém propostas antigas e IDs. Estoque é uma evolução incremental em 025 |
| Diferenciar clients, contacts e companies | Existem referências comerciais distintas. Não fundir tabelas sem plano de mapeamento e aprovação |
| Cache temporário do prospector | Decisão posterior do usuário evita poluir base oficial. Perder cache ao mover computadores é esperado |
| QR e processo separado para WhatsApp | Não depende de manter aba aberta. Exige guarda da sessão, processo único e observação das filas. Sem garantia de paridade com cliente oficial |
| Receitas SQL pequenas antes de executor universal | Permite testar atraso, deduplicação, equipe e logs por fluxo. Necessário validar capacidade real de cada nó antes de anunciar suporte |
| Alterações incrementais em SQL, com prévia | Evita recriação de tipos, tabelas e privilégios de cron já existentes. Nunca usar CASCADE como resposta automática a erro |
| Transferir captura e manter serviço atual | Evita regravar IDs e autenticação. O arquivo serve à continuidade, com limitações para desastre total |
| Histórico separado e cifrado | Permite consulta seletiva sem restaurar credenciais da conta do Codex ou expor a conversa inteira |

Decisões ainda abertas abrangem o destinatário de escalada sem gerente, distribuição entre vários gerentes, política de atrasos anteriores à ativação, hospedagem definitiva e eventual reabertura do CNPJ v2.
