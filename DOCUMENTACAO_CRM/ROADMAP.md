# Roadmap executivo e técnico • 15/12/2026

Ordem sugerida pelos números. 01–03 cobrem a mudança de PC. A próxima ação de código é 04. As autorizações de banco e ativação são independentes. Antecipe 17 e 18 antes de qualquer exposição ou ativação remota. Complexidade baixa indica ajuste localizado, média envolve mais de uma camada e alta envolve concorrência, dados ou integração. Os caminhos são relativos ao projeto ou à pasta de documentos.

O diagnóstico detalhado está em [Status](STATUS_PROJETO.md) e [Bugs](BUGS_CONHECIDOS.md). Os itens 20 e 23 são propostas novas. Os demais derivam de solicitações ou pré-requisitos necessários. A ordem não autoriza operações externas.

## Fase 1 — Diagnóstico e transferência

### 01 • Conferir origem do clone

- **Objetivo** — Preservar a origem e detectar cópia incompleta.
- **Prioridade** crítica · **Complexidade** baixa · **Estado** origem conferida, destino pendente.
- **Dependências** — Acesso privado ao GitHub.
- **Arquivos** — README.md, .gitignore.
- **Resultado** — Árvore íntegra.
- **Aceite** — Origem privada e commit esperado, sem arquivos locais no índice.
- **Testes** — git status, git log e git fsck.

### 02 • Preparar Windows

- **Objetivo** — Rodar com as dependências corretas.
- **Prioridade** alta · **Complexidade** baixa · **Estado** local validado, novo PC pendente.
- **Dependências** — 01.
- **Arquivos** — backend/package*.json, Iniciar-IBEX-CRM.cmd.
- **Resultado** — HTTP na porta 3001.
- **Aceite** — 20 páginas acessíveis e privados bloqueados.
- **Testes** — npm ls, sqlite3, smoke-local.cjs e login próprio.

### 03 • Confirmar equipe e linha de base

- **Objetivo** — Detectar ambiente errado antes de editar.
- **Prioridade** crítica · **Complexidade** baixa · **Estado** captura concluída, conferir destino.
- **Dependências** — 02.
- **Arquivos** — js/supabase-client.js, js/workspace-context.js, STATUS_PROJETO.md.
- **Resultado** — Mesmo workspace autorizado e automações reconhecidas.
- **Aceite** — Dados atuais e equipe corretos, diferenças posteriores explicáveis.
- **Testes** — Ler tarefas, leads e receitas com a conta certa. Não disparar fluxos.

## Fase 2 — Continuidade imediata

### 04 • Isolar tarefas por equipe

- **Objetivo** — Evitar alteração indevida e contaminação da escalada.
- **Prioridade** crítica · **Complexidade** média · **Estado** risco identificado, reprodução pendente.
- **Dependências** — 03.
- **Arquivos** — js/storage.js, js/workspace-context.js, tests/tasks-controller-integrity.test.cjs.
- **Resultado** — Listar, buscar e alterar somente na equipe ativa.
- **Aceite** — Filtro explícito, retorno autorizado, equipe imutável e descarte de resposta antiga.
- **Testes** — A/B, edição cruzada, exclusão negada, cache, logout, concorrência.

### 05 • Preservar o prazo real

- **Objetivo** — Evitar disparos em horário incorreto.
- **Prioridade** alta · **Complexidade** média · **Estado** a reproduzir.
- **Dependências** — 04.
- **Arquivos** — js/tasks.js, js/calendar.js, js/storage.js.
- **Resultado** — Edição sem mudança de horário preserva due_at.
- **Aceite** — Instantâneo idêntico ao editar apenas título. Horário novo persiste.
- **Testes** — UTC e Brasília, virada de dia, sem horário, reabertura.

### 06 • Detalhar os destinatários de 030

- **Objetivo** — Definir escalada válida sem conceder privilégios.
- **Prioridade** alta · **Complexidade** baixa · **Estado** investigado, decisão aberta.
- **Dependências** — 04 e 05.
- **Arquivos** — CONTINUIDADE.md, REGRAS_DE_NEGOCIO.md, supabase/002_new_features.sql.
- **Resultado** — Regra definida por equipe e atraso.
- **Aceite** — Documentar gerente ausente, múltiplo, responsável gerente, primeiro disparo e reatribuição.
- **Testes** — Matriz sem gerente, gerente inativo, dois gerentes e usuário removido.

### 07 • Implementar 030 localmente

- **Objetivo** — Alertar o dono ao vencer e a gestão após 24 h.
- **Prioridade** alta · **Complexidade** alta · **Estado** não iniciado.
- **Dependências** — 06.
- **Arquivos** — supabase/030_task_overdue.sql (proposto), js/automations.js, js/realtime-features.js, tests/ (novo teste).
- **Resultado** — Receita auditável com deduplicação e pausa.
- **Aceite** — Um aviso por prazo, destinatário e nível. Não repetir trigger antigo. Sem contato externo.
- **Testes** — 0 h, 23h59, 24 h, atraso do cron, finalizada, cancelada, remarcada, duas execuções e regressão 027–029.

### 08 • Homologar e ativar 030

- **Objetivo** — Liberar com efeito previsível.
- **Prioridade** alta · **Complexidade** média · **Estado** aguarda implementação e autorização específica.
- **Dependências** — 07 e validação de segurança antes de produção.
- **Arquivos** — SQL proposto 030, js/automations.js, CHANGELOG.md.
- **Resultado** — Sino e logs corretos com janela fechada.
- **Aceite** — Prévia autorizada, destinatários corretos, botão de pausa e plano de reversão.
- **Testes** — Homologação isolada primeiro, falha e repetição. Depois conferir cron e logs sem envio a cliente.

## Fase 3 — Evolução comercial e experiência

### 09 • Fechar integridade comercial

- **Objetivo** — Preservar leads e dados entre telas.
- **Prioridade** alta · **Complexidade** alta · **Estado** parcial.
- **Dependências** — 03.
- **Arquivos** — js/leads.js, js/pipeline.js, js/pipeline-builder.js, js/storage.js.
- **Resultado** — Uma gravação por ação e estágio persistente.
- **Aceite** — Contadores e dados compatíveis. Duplicidade consciente por equipe. Configuração coerente após voltar.
- **Testes** — Duplo clique, duas abas, erro, filtro, arraste, recarga, nomes longos e outro navegador.

### 10 • Consolidar atendimento

- **Objetivo** — Mostrar mensagens, identidade e leitura com privacidade.
- **Prioridade** alta · **Complexidade** alta · **Estado** parcial.
- **Dependências** — 03, aparelho de laboratório e worker único.
- **Arquivos** — js/whatsapp-*.js, js/inbox.js, backend/services/whatsapp/.
- **Resultado** — Contato, empresa, telefone quando conhecido, horários e recibos consistentes.
- **Aceite** — Mensagens próprias, mídia, histórico, assinatura, alerta e contato salvos sem acesso cruzado.
- **Testes** — QR, duas equipes, conexão pessoal, atendimento conjunto, LID, cursor empatado e reconexão.

### 11 • Definir vínculo de clientes

- **Objetivo** — Evitar cadastros paralelos incoerentes.
- **Prioridade** alta · **Complexidade** média · **Estado** pendente.
- **Dependências** — 03 e 09.
- **Arquivos** — js/clients.js, js/whatsapp-contacts.js, js/deals.js, SQL 021 e 024.
- **Resultado** — Contrato claro entre cliente, contato, lead e empresa.
- **Aceite** — IDs e históricos preservados, duplicatas explicadas e relacionamento previsto.
- **Testes** — Salvar de conversa, editar, buscar por equipe e concorrência entre abas.

### 12 • Homologar produtos e estoque

- **Objetivo** — Proteger saldo e preço histórico.
- **Prioridade** alta · **Complexidade** alta · **Estado** implementação presente, homologação pendente.
- **Dependências** — 03.
- **Arquivos** — js/products.js, js/proposals.js, SQL 022 e 025.
- **Resultado** — Movimentos auditáveis e propostas estáveis.
- **Aceite** — Sem baixa dupla, correção rastreável e estoque conciliado.
- **Testes** — Concorrência, ajuste, estorno, serviço, preço alterado, proposta antiga e RLS.

### 13 • Concluir matriz do editor

- **Objetivo** — Garantir execução real dos nós oferecidos.
- **Prioridade** alta · **Complexidade** alta · **Estado** parcial.
- **Dependências** — 07, 18 antes de expor worker.
- **Arquivos** — js/automations.js, supabase/functions/automation-worker, SQL 004.
- **Resultado** — Grafo e execução coerentes por tipo.
- **Aceite** — Validar portas, condição e persistência. Sinalizar nós sem executor. Sucesso só após ação efetiva.
- **Testes** — Conectar, magnetismo, mover, cancelar, excluir, ciclo, zoom, reabrir, delay e continuação.

### 14 • Verificar e-mail e integrações

- **Objetivo** — Evitar confirmações artificiais.
- **Prioridade** média · **Complexidade** alta · **Estado** pendente de configuração e autorização.
- **Dependências** — 03 e 18.
- **Arquivos** — js/integrations.js, js/inbox.js, supabase/functions/.
- **Resultado** — Status real de envio, recebimento e entrega.
- **Aceite** — Remetente, domínio e assinatura validados. Sem sucesso por temporizador.
- **Testes** — Fixtures de webhook, reenvio, erro e assinatura inválida. Envio só a destinatário aprovado.

### 15 • Revalidar prospecção e consultas

- **Objetivo** — Preservar qualidade e cache sem importação.
- **Prioridade** média · **Complexidade** média · **Estado** prospector parcial, v2 pausada.
- **Dependências** — 02, v2 depende do provedor e nova solicitação.
- **Arquivos** — js/utilitarios.js, js/cnpj.js, backend/services/scraper, company-lookup.
- **Resultado** — Busca temporária, cópia e exportação previsíveis.
- **Aceite** — Sem inserção automática, TTL e tratamento manual se falhar.
- **Testes** — Timeout, 429, cache por usuário, sessão expirada e planilha. V2 apenas simulação local.

### 16 • Finalizar operação visual e métricas

- **Objetivo** — Tornar controles e indicadores confiáveis.
- **Prioridade** média · **Complexidade** média · **Estado** incremental.
- **Dependências** — 09 e 12.
- **Arquivos** — js/dashboard-premium.js, js/analytics.js, js/components.js, css/, HTMLs.
- **Resultado** — Painel coerente com funil e controles alinhados.
- **Aceite** — Datas e unidades corretas, shell, scroll e tema consistentes em cada rota.
- **Testes** — Períodos, dados vazios, permissões, teclado, menus, modal, 404 e quatro larguras.

## Fase 4 — Segurança e desempenho

### 17 • Validar isolamento e RBAC

- **Objetivo** — Proteger times, acessos e dados pessoais.
- **Prioridade** crítica · **Complexidade** alta · **Estado** testes locais, matriz remota pendente.
- **Dependências** — 03, homologação autorizada.
- **Arquivos** — js/permissions-data.js, js/storage.js, backend/services/access-audit.js, SQL 026.
- **Resultado** — Negativa em cada camada quando não autorizado.
- **Aceite** — Membro com crm.read não lê acessos. Nenhum dado entre equipes. Admin legítimo vê apenas o permitido.
- **Testes** — Tela, API, consulta direta, erros de contexto e revogação em ambiente isolado.

### 18 • Revisar segredos e executores

- **Objetivo** — Evitar uso indevido de credenciais e jobs.
- **Prioridade** crítica · **Complexidade** média · **Estado** pendente de janela autorizada.
- **Dependências** — 01, proprietário e acesso aos provedores.
- **Arquivos** — configuração privada, backend/whatsapp-worker.js, supabase/functions.
- **Resultado** — Credenciais controladas e endpoints protegidos.
- **Aceite** — Rotação coordenada, nenhum segredo no frontend e negativas antes de reservar jobs.
- **Testes** — Sem chave, chave incorreta, logs sanitizados, origem indevida, revogação e reversão.

### 19 • Medir carregamento e consultas

- **Objetivo** — Remover cintilação e gargalos comprovados.
- **Prioridade** média · **Complexidade** média · **Estado** revisão parcial.
- **Dependências** — 03 e 09.
- **Arquivos** — js/loading.js, js/storage.js, js/app.js, js/realtime-features.js.
- **Resultado** — Tela preservada durante atualizações e falhas.
- **Aceite** — Sem listener duplicado ou reset de cache em erro. Índice novo só se justificado por plano.
- **Testes** — Comparar quantidade de requests, latência, falha lenta, troca de equipe e ciclos de navegação.

### 20 • Ensaiar recuperação completa (sugestão)

- **Objetivo** — Reduzir risco de perda de dados em desastre.
- **Prioridade** alta · **Complexidade** alta · **Estado** sugestão, captura parcial disponível.
- **Dependências** — 17, ambiente e backup nativo autorizados.
- **Arquivos** — BANCO_DE_DADOS.md, PLANO_DE_SEGURANCA.md, configuração do provedor.
- **Resultado** — Procedimento de recuperação repetível.
- **Aceite** — Tempos e perdas aceitáveis definidos, restauração isolada conciliada sem disparos.
- **Testes** — Chaves, Auth, vínculos, objetos, RLS, agendamentos e comparação de contagens.

## Fase 5 — Testes, implantação e manutenção

### 21 • Executar regressão de lançamento

- **Objetivo** — Medir cobertura real de telas e fluxos.
- **Prioridade** alta · **Complexidade** alta · **Estado** suítes focais concluídas, rodada integral pendente.
- **Dependências** — Mudanças incluídas na versão e 17.
- **Arquivos** — tests/, backend/services/, PLANO_DE_TESTES.md.
- **Resultado** — Matriz de evidências por página e perfil.
- **Aceite** — Sem defeito crítico aberto ou sucesso indevido. Lacunas declaradas.
- **Testes** — Automatizados, navegador, mobile, acessibilidade, console, falha e recuperação.

### 22 • Homologar e publicar versão aprovada

- **Objetivo** — Liberar com retorno seguro.
- **Prioridade** alta · **Complexidade** alta · **Estado** pendente.
- **Dependências** — 18, 20, 21 e autorização.
- **Arquivos** — backend/scraper-server.js, PLANO_DE_IMPLANTACAO.md, CHANGELOG.md.
- **Resultado** — Versão e ambientes identificados.
- **Aceite** — Cópia íntegra, HTTPS, origem e processos conferidos, reversão viável.
- **Testes** — Smoke, login, leitura, permissões e monitoramento pós-liberação.

### 23 • Acompanhar saúde e manutenção (sugestão)

- **Objetivo** — Detectar falhas de fila e degradação.
- **Prioridade** média · **Complexidade** média · **Estado** sugestão.
- **Dependências** — 22.
- **Arquivos** — PLANO_DE_IMPLANTACAO.md, logs sanitizados, CHANGELOG.md.
- **Resultado** — Rotina de observação com responsável.
- **Aceite** — Indicadores, periodicidade e responsáveis definidos. Sem conteúdo pessoal em alertas.
- **Testes** — Induzir erro apenas em homologação, verificar alerta, resolução e recuperação.
