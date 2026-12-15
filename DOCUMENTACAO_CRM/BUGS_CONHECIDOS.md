# Problemas e verificações

A referência histórica é ../IBEX_TECHNICAL_DEBT.md. Um relato antigo abaixo é hipótese de regressão até reprodução na versão transferida.

| Gravidade | Constatação e estado | Como verificar sem afetar produção |
|---|---|---|
| Crítica se exposto | SEC-03. Proteção do automation-worker registrada localmente. Função não apareceu no inventário remoto | Conferir autenticação e negativas em homologação antes de qualquer publicação |
| Alta | SEC-01 e SEC-02 receberam correção local de escopo e autorização. RLS integral ainda não revalidada | Executar leitura, escrita, cache e troca A/B em cópia de teste. Conferir resposta do servidor com conta sem permissão |
| Alta | js/storage.js contém caminhos de tarefas com escopo de equipe a confirmar e mutações dependentes de ID. Não há prova de vazamento remoto | Teste atrasando resposta A, alternando para B e modificando item de A a partir de B |
| Alta | js/tasks.js pode perder horário ao editar por campo de data. Impacta o futuro 030 | Alterar só o título de uma tarefa com hora irregular e comparar instantes antes/depois |
| Alta | tasks_notify_overdue depende de insert/update. Não há evento SQL de passagem do relógio no gatilho | Avançar o relógio sem salvar. Evitar duplicidade ao manter trigger e cron |
| Alta | DATA-01/02. Contatos e clientes não são a mesma relação. Busca prévia não garante unicidade entre duas abas | Comparar IDs e vínculos, criar concorrência em base isolada e preservar duplicidade consciente |
| Alta | WA. Houve falhas de identificação, metadados, mensagem, mídia e cursor com timestamps iguais | Casos sintéticos no repositório e duas contas de laboratório. Não inferir telefone de identificador opaco |
| Alta | AUTO-01. Editor oferece mais combinações que o executor historicamente comprovado | Verificar continuidades após delay e rejeição explícita de fluxos não suportados |
| Média | PIPE-01 e LOAD-01. Persistência de configuração no navegador e falha confundida com lista vazia foram registradas | Comparar dois perfis de navegador e falha de uma consulta. Não zerar estado saudável em erro |
| Média | INT-01. Testes de integração com temporizadores e mensagens sintéticas foram apontados | Verificar requisição, resposta e log persistido antes de sinalizar conexão |
| Média | CNPJ v2 apresentou indisponibilidade, retorno incompleto e 429 | Pausado. Cobrir resposta com fixture local, sem usar chave real |
| Média | Carregamento piscando, menu divergente, cartões cortados e controles nativos foram reportados | Conferir no navegador em dois temas, telas pequenas e várias quantidades de registros |
| Baixa | Upload de perfil anunciado como futuro em Settings no inventário anterior | Confirmar se há implementação antes de oferecer a ação |

## Incidentes já tratados ou contextualizados

- 42P01 em teams foi atribuído pelo usuário ao projeto Supabase errado. 42710 e 42P07 indicaram objetos preexistentes. Falhas 28P01 e 2BP01 em configuração de cron não justificam resets. Os dois jobs estavam presentes no corte.
- Falhas históricas de tela sem ação incluíram servidor indisponível, erro 503 de validação e team_id nulo. Conferir request e estado de carregamento antes de alterar permissões.
- Caminho local incorreto e bloqueio de npm.ps1 têm instruções no README. Não flexibilizar políticas globais do sistema para resolver essas situações.
