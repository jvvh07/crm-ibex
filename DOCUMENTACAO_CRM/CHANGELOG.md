# Histórico de desenvolvimento

As datas abaixo são marcos de pedidos, planos ou atualizações documentais. Não há .git local que permita atribuir cada alteração a um commit. Confirme a implementação e o ambiente efetivo antes de uma nova entrega.

| Período | Marco | Evidência |
|---|---|---|
| 18/09/2026 em diante | Projeto existente, auditoria, autenticação, equipes, papéis, dashboard e tema. Agenda, chat, notificações, transferências e editor visual | Histórico da sessão, SQL 001–005 |
| Setembro e outubro | CNPJ, e-mail, propostas, Inbox, prospecção, atendimento, 404 e comparação com CRMs comerciais | Módulos da árvore e SQL 006–023 |
| 27–29/10 | Vidro discreto e plano de melhorias, controles e duplicidade | Planos em docs/superpowers |
| 04–11/11 | Bootstrap, convite e contexto. Estabilidade, controles, pipeline e Kanban | Planos de fundação, estabilização e área comercial |
| 12–24/11 | Central de Clientes, catálogo/estoque, contatos WhatsApp | Planos de 12, 16 e 24/11. SQL 024 e 025 |
| 25/11 | Inventário técnico e débitos | IBEX_ARCHITECTURE.md e IBEX_TECHNICAL_DEBT.md |
| 04–11/12 | SEC-01, SEC-02, proteção local do worker, acessos administrativos | Registros de correções e testes. SQL 026 |
| Dezembro até 15/12 | Receitas de proposta, primeiro contato, lead parado e investigação de tarefa vencida | SQL 027–029, automations.js, testes e fotografia remota. A primeira rodada de 029 incluiu 10 leads por decisão expressa |
| 15/12 | Migração para outro Windows | Cópia, AGENTS ampliado na cópia, documentação, verificador, inicializadores, exportação de leitura e histórico privado. Sem edição funcional do CRM ou gravação remota nesta transferência |

## 15/12/2026 • preparação do repositório privado

- Cópia independente na raiz do Git, com documentação adaptada, lockfiles e exemplo de configuração. Nenhuma gravação remota no Supabase.
- O servidor entrega a configuração pública do adaptador em tempo de execução. O clone depende do Express com .env válido. Variáveis de servidor e sessões permanecem fora do Git.
- Removidos identificadores pessoais de demonstração e literal sensível em teste de consulta. Os modelos de automação usam a geração de IDs já existente em _normalizeWorkflow. Fluxos salvos preservam IDs. O script de auditoria live exige IBEX_TEST_ADMIN_NAME e autorização separada.
- Testes de WhatsApp usam o ambiente instalável em tests/pg-local. O histórico, o RAR, as sessões, as configurações privadas e as capturas de dados não integram a árvore Git.

## Próxima entrada

Registrar data, ID do roadmap, estado anterior, arquivos, motivo, mudança, testes com ambiente e resultado, efeito no banco, autorização quando aplicável e pendências. Não apagar os marcos acima.
