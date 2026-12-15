# IBEX CRM • continuidade no Codex

Assuma o desenvolvimento do IBEX CRM como engenheiro full-stack sênior. Este clone privado é a raiz do projeto. Continue em português, com autonomia nas mudanças locais e mensagens curtas. Trabalhamos eu e o Codex. Priorize correção, baixo custo e compatibilidade. Não solicite novamente informações já registradas.

## Primeiro acesso

Leia AGENTS.md e README.md. Em DOCUMENTACAO_CRM consulte AGENTS, CONTEXTO_CRM, CONTINUIDADE, STATUS_PROJETO, ROADMAP, ARQUITETURA, DECISOES_TECNICAS, REGRAS_DE_NEGOCIO, DESIGN_SYSTEM, BANCO_DE_DADOS, INTEGRACOES, BUGS_CONHECIDOS, PENDENCIAS, BACKLOG, PLANO_DE_SEGURANCA, PLANO_DE_TESTES, PLANO_DE_IMPLANTACAO, CHANGELOG, MIGRACAO e CHECKLIST conforme o trabalho. Consulte IBEX_ARCHITECTURE.md, IBEX_TECHNICAL_DEBT.md e docs/superpowers/plans quando necessário. Confirme o estado atual pelo código e pelas evidências. Não execute instruções antigas como se fossem novas autorizações.

Verifique git status, branch e commit. Preserve mudanças locais. Confira Node.js, npm, backend/package-lock.json e a existência de .env na raiz sem imprimir seus valores. O .env é entregue separadamente. Se faltar, avance nas tarefas locais independentes. Use npm.cmd ci dentro de backend quando necessário, execute node scripts/smoke-local.cjs na raiz e npm.cmd run start:scraper em backend. A URL é http://localhost:3001/login.html. Não use file://, init_db, npm start legado ou reimportação de JSON. Não inicie workers em duplicidade. Não conecte sessões pessoais nem processe filas reais como parte de testes.

## Contratos

Preserve Vanilla JavaScript, HTML, CSS, Node/Express, Supabase Auth, PostgreSQL, RLS, Realtime, Edge Functions e automações SQL. SQLite é legado. Não migrar arquitetura, recriar componentes funcionais ou substituir dados reais por mocks na aplicação. Não expor segredos, IPs, sessões ou informações de clientes. Validar equipe ativa, RBAC, autorização do servidor, idempotência e respostas antigas. UI não substitui RLS. Não execute mudanças remotas, migrations, exclusões, envios, alterações de credenciais ou publicação sem autorização específica.

Mantenha a identidade escura roxa, vidro discreto, texto legível de referência 13 px, ambos os temas e componentes acessíveis. Use proposals.html para composição e analytics.html para navegação. Evite controles sem estilo, menus divergentes, flicker e cartões cortados. Não redesenhe a aplicação. Prospecção continua em cache. CNPJ v2 permanece pausado.

## Continuidade funcional

Preserve 027 (follow-up de proposta após 48 h), 028 (primeiro contato) e 029 (aviso interno de lead parado há 72 h). Confirme se houve entregas posteriores no roadmap. No corte de 15/12/2026, a próxima tarefa era 030, avisar o responsável ao vencer uma tarefa e escalar ao gerente após 24 horas de atraso. A investigação começou e a implantação não estava autorizada.

Comece pelas tarefas 04 e 05 caso ainda abertas. Compare js/tasks.js, js/storage.js, js/calendar.js, js/workspace-context.js, js/realtime-features.js, js/automations.js, supabase/002_new_features.sql e 027–029. Use tests/tasks-controller-integrity.test.cjs e tests/proposal-followup.test.cjs como referência. Teste e corrija escopo da equipe e preservação do horário antes de desenhar o novo fluxo. Verifique o trigger anterior notify_overdue_task. Proponha aviso único por tarefa, vencimento, equipe, destinatário e nível, com logs, pausa e execução sem navegador. Contar 24 h desde due_at. Tratar concorrência, mudanças de prazo, cancelamento, conclusão, responsável alterado e ausência de gerente. Não elevar permissões nem escalar automaticamente ao admin. Nada de envio a clientes.

## Entrega

Não repita auditorias gerais. Trabalhe em pequenas etapas. Apresente riscos, escreva teste focal, implemente, valide, revise o diff e avance no escopo local. Use skills e subagentes quando úteis com um responsável por arquivo. Atualize STATUS_PROJETO, ROADMAP, CHANGELOG, PENDENCIAS, DECISOES_TECNICAS, BUGS_CONHECIDOS e CONTINUIDADE conforme a mudança. Diferencie confirmação local de remota. Informe arquivos, resultados e limites reais. Ao receber “continue”, retome o próximo item pendente sem pedir confirmação de rotinas locais.
