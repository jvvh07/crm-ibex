# Estado em 15/12/2026

**Em desenvolvimento, utilizável em testes controlados.** A cópia preserva o sistema. A mudança de PC ainda requer autenticação e homologação no destino. A evidência é de arquivos, inventário remoto de leitura, validações locais e registros históricos identificados.

| Estado | Área | Evidência e limite |
|---|---|---|
| Verificado localmente | Entrega do frontend e rotas | 20 HTML, raiz e /utilitarios por HTTP. 404 e dois caminhos privados conferidos. Não equivale a clicar em todos os controles |
| Implementado com testes focados | Sessão, workspace, SEC-01 e SEC-02 | Testes locais de contexto, tela de leads, clientes e regras. RLS de todas as operações reais ainda não revalidada |
| Implementado com histórico de validação | Acessos de administrador | Auditoria remota anterior registrada com membro sem privilégio. Suíte local de 18 testes. Não houve novo teste de identidade real nesta transferência |
| Implementado | Pipeline, leads, indicadores | 16 leads e 16 negócios no corte. Quantidades iguais não provam correspondência individual. Falta rodada visual completa |
| Parcialmente homologado | Clientes, produtos, estoque, propostas | 4 clientes, 1 produto. Zero movimentos e propostas no recorte. Validar transações, preços históricos e concorrência em ambiente isolado |
| Implementado com pendências | Agenda e tarefas | 2 tarefas. Revisar equipe, prazos e conclusão. Escalada após 24 h ainda pendente |
| Ativo no corte | Automações 027, 028 e 029 | 5 automações, 3 ativas, dois agendamentos e 13 logs. Estado no corte não garante execução futura. Não foi disparada nova execução nesta entrega |
| Parcial | Editor e executor genérico | Conexões, receitas e controles com testes. Não há comprovação de todos os tipos de nós no servidor |
| Parcial | WhatsApp | 2 conexões registradas, 10 conversas e 17 mensagens. Não comprova aparelhos online. 61 testes de serviço sem envio real |
| Parcial | Utilitários, integrações, e-mail | Testes locais com respostas controladas. CNPJ v2 pausado. Não há dados de entrega de e-mail no corte |
| Existente, a conferir | Chat, notificações, agenda, 404 e personalização | Há implementação e dados em parte das áreas. Sem homologação visual e entre usuários nesta entrega |

## Estimativa de maturidade

Estimativa de engenharia de **65%** do escopo comercial ampliado. A pontuação usa pesos em pontos e não mede horas ou quantidade de arquivos. Base e identidade 16/20, operação comercial 18/25, clientes e catálogo 9/15, automações 10/15, comunicação e integrações 8/15, operação segura e recuperação 4/10. Há crédito parcial por implementação e testes locais. Os pontos restantes exigem comprovação real e acabamento. Esta estimativa não representa aprovação para produção.

## Limites conhecidos

Não houve login no novo PC, ensaio de recuperação de todo o Supabase, nova verificação de todas as políticas, tentativa de envio de e-mail ou WhatsApp, nem inspeção de todos os botões. Não há histórico Git local na árvore copiada. A migração de arquivos não muda o projeto remoto.
