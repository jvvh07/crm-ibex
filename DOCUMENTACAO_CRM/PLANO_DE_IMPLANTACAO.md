# Operação e publicação futura

A transferência Windows só exige o README e o guia de migração. Este plano trata de eventual implantação autorizada.

1. **Prévia.** Identificar versão, equipe, projeto, variáveis e responsável pela reversão. Congelar alterações concorrentes. Registrar contagens e automações ativas sem PII. Conferir backup restaurável e dependências. Não usar SQL de reset.
2. **Homologação.** Ambiente separado e dados de teste. Bloquear envios, agendamentos duplicados e acesso de clientes. Executar a matriz do PLANO_DE_TESTES. Definir correção para pendências críticas antes de avançar.
3. **Configuração.** Servir frontend e API pelo caminho previsto. Verificar TLS, origem, redirect de autenticação, limite de corpo e portas. WhatsApp exige processo persistente e armazenamento privado. Usar um executor autorizado por sessão. O prospector depende de Chromium e estado temporário. Várias instâncias podem não compartilhar jobs.
4. **Dados.** Comparar funções, índices, políticas e cron atuais. Mostrar prévia do efeito nas linhas e nos alertas, custo, reversão e permissões. Solicitar autorização explícita por migration, ativação e ambiente. Aplicar apenas o incremento aprovado. Não executar scripts históricos indiscriminadamente.
5. **Liberação.** Promover versão conhecida, publicar apenas funções revisadas e habilitar fluxos gradualmente. Conferir login, listagem, respostas de erro, status do worker, fila e contagens. Evitar testes destrutivos e disparos reais.
6. **Observação.** Inspecionar 401, 403, 5xx, tempo de resposta, duplicatas, fila parada, última execução de cron e notificações por equipe. Registrar revisão após a primeira janela de cada receita e estabelecer rotina de manutenção.
7. **Retorno.** Em regressão, interromper avanço, suspender somente o fluxo novo quando autorizado e restaurar o código anterior compatível. Preservar logs, tarefas e histórico. Nenhum rollback destrutivo automático. Confirmar que o worker anterior não disputa sessões.

Não há publicação incluída na transferência. Custos, hospedagem, domínio e disponibilidade permanente do processo local não foram definidos.
