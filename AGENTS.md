# IBEX CRM — instruções permanentes

## Arquitetura e escopo

- Preserve a arquitetura atual: frontend Vanilla JS/HTML/CSS, Supabase como
  fonte de autenticação, sessão, times, permissões e RLS; backend Node existe
  como suporte local/integrações.
- Não migrar para Firebase, reescrever o CRM, substituir módulos funcionais ou
  adicionar dependências sem necessidade comprovada.
- Preserve rotas, contratos, CRUD, regras comerciais, RLS, dados existentes e
  o design system. Mudanças visuais usam tokens e classes já existentes.
- Não executar migrações, exclusões, resets, deploys, mudanças de segredo ou
  operações externas/destrutivas sem autorização explícita do usuário.
- Consulta CNPJ v2 permanece pausada enquanto o provedor externo estiver
  indisponível; não use credenciais no navegador, logs, testes ou documentação.

## Execução autônoma

- Para melhorias rotineiras já autorizadas, investigue, implemente, teste e
  avance sem pedir confirmação por microetapas.
- Pare somente diante de ação destrutiva/irreversível, alteração arquitetural
  relevante, nova integração externa, dependência nova ou ambiguidade que mude
  o resultado comercial.
- Não refaça auditorias concluídas: consulte `docs/superpowers/` e os testes
  existentes, registre apenas descobertas e pendências novas.
- Prefira mudanças pequenas e reversíveis. Não use `git reset --hard`, não
  apague dados e não sobrescreva mudanças do usuário sem validação.

## Segurança e dados

- Nunca exponha, repita ou grave chaves, tokens, senhas, sessões ou PII.
  Use variáveis de ambiente e mantenha `.env` fora do Git.
- Todo acesso novo deve respeitar time ativo, RBAC e RLS. Erros de login devem
  ser genéricos e não revelar existência de contas.
- Ações destrutivas devem usar `window.ibexConfirm`; só use `window.confirm`
  como fallback quando o diálogo compartilhado não estiver disponível.
- Escritas assíncronas devem aguardar persistência antes de atualizar a UI;
  cancelar ou falhar não pode limpar seleção, navegar ou mostrar sucesso.

## Qualidade e UX

- Use `apply_patch` para editar arquivos. Prefira `rg` para localizar código.
- Antes de uma mudança funcional, escreva um teste focal que falhe; implemente
  o mínimo; execute o teste e a regressão relevante.
- Formulários com edição devem evitar submissão duplicada, informar loading no
  próprio controle e proteger alterações não salvas quando aplicável.
- Loading global é reservado a inicialização ou bloqueios reais; operações
  locais usam estado no botão/componente e sempre encerram em sucesso, erro ou
  cancelamento.
- Não use estilos globais agressivos. Preserve dark mode aprovado; temas usam
  tokens CSS e componentes já existentes, com foco/teclado/acessibilidade.

## Validação e relatório

- Execute `node --check` nos scripts alterados e os testes Node ligados ao
  módulo. Para backend, use `npm.cmd test` em `backend` quando a suíte for
  pertinente; se o executor não retornar resultado final, reporte a limitação.
- Teste todos os controles afetados (salvar, cancelar, fechar, excluir,
  navegação e estados de erro) e documente somente evidências reais.
- Ao final de cada etapa, informe: arquivos alterados, causa comprovada,
  correção, testes executados/resultados e pendências. Nunca declare o CRM
  inteiro validado se existirem telas ou integrações não verificadas.

## Continuidade entre computadores

- Antes de desenvolver, leia DOCUMENTACAO_CRM/CONTINUIDADE.md, ROADMAP.md
  e STATUS_PROJETO.md nessa mesma pasta. Confirme o estado nos arquivos, testes
  e contratos atuais. Em divergências, registre a diferença antes de agir.
- Reutilize o que já existe. Não duplique fluxos, descarte funcionalidades
  sem autorização nem modifique partes saudáveis sem necessidade comprovada.
  Antes de mudanças estruturais, indique impacto, dependências, riscos e reversão.
- Após mudanças relevantes, mantenha o histórico em CHANGELOG.md, a situação
  no roadmap e em STATUS_PROJETO.md, as decisões em DECISOES_TECNICAS.md
  e os demais guias afetados em DOCUMENTACAO_CRM/. Distinguir resultado
  local, validação remota e intenção. Registre o próximo passo exato.
- Nunca versionar bancos, configurações privadas ou o histórico de conversas. Confirme o conteúdo do índice do Git antes de cada publicação.
