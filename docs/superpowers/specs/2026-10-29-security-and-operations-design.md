# IBEX CRM — Segurança e Operação, Fase 1

## Objetivo

Elevar a segurança e a previsibilidade operacional do CRM sem migrar a arquitetura Supabase existente, reescrever módulos ou alterar o design aprovado.

## Decisões

- O Supabase permanece como provedor de autenticação, sessão, RLS, times e permissões. Firebase não será introduzido, pois duplicaria autenticação e persistência sem benefício demonstrado.
- A fase não altera schema, migrations, rotas, integrações, regras de negócio ou dados de clientes.
- Correções devem ser pequenas, testáveis e restritas aos fluxos comprovadamente ativos.
- Consultas CNPJ ficam fora desta fase enquanto o provedor externo estiver indisponível.

## Escopo da fase

1. Consolidar confirmações destrutivas no diálogo compartilhado do IBEX.
2. Garantir que operações em lote aguardem persistência antes de atualizar a interface.
3. Auditar links e menus compartilhados para evitar rotas ausentes e estados ativos inconsistentes.
4. Acrescentar testes de regressão para fluxos destrutivos e navegação.
5. Registrar riscos remotos que não possam ser validados localmente, sem simular sucesso.

## Fora de escopo

- Migração para Firebase.
- Alterações de CNPJ, enquanto o fornecedor estiver indisponível.
- Novas tabelas, retenção de logs, chat ou mudanças em Kanban/pipeline: serão fases próprias após a estabilização.
- Mudança visual global ou substituição do design system.

## Critérios de aceitação

- Nenhuma ação destrutiva relevante usa confirmação nativa quando o diálogo IBEX estiver disponível.
- Arquivamento em lote confirma a quantidade correta, aguarda todas as gravações e informa falhas sem falso sucesso.
- Utilitários contém todas as rotas estáticas do menu principal, conserva o item ativo e mantém os itens dinâmicos do componente compartilhado.
- Os testes de regressão pertinentes e a checagem de sintaxe passam.

## Riscos e tratamento

- Serviços externos e ambiente Supabase remoto só serão declarados funcionais após verificação live autorizada.
- Chaves expostas em conversas devem ser rotacionadas pelo responsável, nunca registradas no código ou em exemplos versionados.
