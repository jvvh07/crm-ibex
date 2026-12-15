# Retomada exata • 15/12/2026

A entrega atual é a transferência. A última tarefa funcional solicitada antes dela foi **avisar o responsável quando a tarefa vencer e escalar para o gerente após 24 horas de atraso**. O fluxo 029 já foi autorizado e ativado. O próximo, 030, parou na investigação. Não existe 030 no projeto copiado. Nenhuma autorização anterior para 028 ou 029 vale automaticamente para 030.

## Primeira ação de desenvolvimento

Após conferir o ambiente, leia AGENTS.md da raiz do projeto. Compare js/tasks.js, js/storage.js, js/workspace-context.js e a definição SQL de notify_overdue_task com supabase/029_stale_lead.sql e tests/proposal-followup.test.cjs. Comece por um teste local que troque de equipe entre carregamento e resposta de tarefas. Confira também se editar o título mantém o horário exato de due_at. Use as tarefas 04 a 08 do [roadmap](ROADMAP.md).

## Estado que motivou a pausa

- A função antiga reage à gravação de tarefas. A simples passagem do tempo não executa um trigger de escrita. Manter duas fontes de aviso pode duplicar notificações.
- Na leitura anterior da equipe-alvo havia um admin, nenhum gerente ativo, duas tarefas pendentes e nenhuma vencida. As quantidades podem mudar. Não elevar ninguém nem substituir gerente por admin sem decisão explícita.
- Projetar um aviso por equipe, tarefa, vencimento, destinatário e nível. Verificar a situação novamente dentro da transação. O limite de 24 h é contado do vencimento, inclusive quando o executor ficou parado. Definir regra para novos responsáveis, mais de um gerente e acúmulo no primeiro disparo. Não enviar mensagem a cliente.
- Usar testes locais com relógio controlado e duas equipes. Tratar conclusão, cancelamento, prazo alterado, repetição, concorrência e ausência de gerente. Reaproveitar agendamento, logs e sino. Preservar 027 a 029. Apresentar prévia, efeito na primeira execução e reversão antes de pedir aprovação para aplicar e ativar.

Atualize este ponto de retomada após a próxima alteração. Os demais pedidos estão em BACKLOG.md. A consulta CNPJ v2 segue pausada.
