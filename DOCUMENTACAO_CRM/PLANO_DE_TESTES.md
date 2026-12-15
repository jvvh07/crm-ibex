# Verificação e homologação

## Resultados na origem Windows • 15/12/2026

Executados na cópia do projeto. Os cinco grupos abaixo totalizam 284 casos aprovados, zero falhas e zero pulados nessas execuções. O número não representa cobertura de todo o produto.

| Execução | Resultado |
|---|---|
| backend, npm.cmd test | 52/52 |
| backend, npm.cmd run test:whatsapp | 61/61 |
| backend, npm.cmd run test:access-audit | 18/18 |
| node --test em 14 arquivos de automação, contexto, permissões e leads | 99/99 com PostgreSQL local descartável |
| node --test em 9 arquivos de clientes, pipeline, produtos e tarefas | 54/54 |

Também conferidos npm.cmd ls --depth=0, npm.cmd run check, carga de sqlite3 e Express, abertura do Chromium local e smoke HTTP em porta efêmera de loopback. As 20 páginas HTML, / e /utilitarios responderam 200. Rota inexistente, /.env e /backend/database.sqlite responderam 404. Testes de interface automatizados usam ambientes controlados. O teste HTTP lê o documento e não executa as ações de cada página.

O SQLite passou em integridade e referências. Foram conferidos os hashes e contagens das 52 coleções exportadas, 48 chaves primárias e 118 relações com 930 referências não nulas. Foram extraídos e comparados por SHA-256 os 162 arquivos protegidos e as 14 entradas de histórico. A extração seletiva de .env passou na verificação de presença das variáveis de conexão. O arquivo original foi lido, sem executar login ou migração nesta entrega.

## Reprodução local

No PowerShell a partir da raiz de uma extração privada. A instalação opcional do PostgreSQL de testes usa lockfile separado, internet e binários Windows x64. Nunca apontar testes para produção.

```powershell
node .\scripts\smoke-local.cjs
Push-Location .\tests\pg-local
npm.cmd ci --no-audit --no-fund
$env:IBEX_TEST_PG_MODULES = (Resolve-Path .\node_modules).Path
Pop-Location
Set-Location .\backend
npm.cmd ls --depth=0
npm.cmd run check
npm.cmd test
npm.cmd run test:whatsapp
npm.cmd run test:access-audit
Set-Location ..
node --test tests/proposal-followup-ui.test.cjs tests/proposal-followup.test.cjs tests/workflow-handles.test.cjs tests/automation-analytics-controls.test.cjs tests/automation-worker-auth.test.cjs tests/workspace-bootstrap.test.cjs tests/sec01-context-lifecycle.test.cjs tests/workspace-context.test.cjs tests/sec02-permissions.test.cjs tests/team-context.test.cjs tests/lead-drawer-actions.test.cjs tests/leads-bootstrap.test.cjs tests/sec01-active-team.test.cjs tests/sec01-ui-context.test.cjs
node --test tests/clients-storage.test.cjs tests/clients-ui.test.cjs tests/pipeline-default-toggle.test.cjs tests/pipeline-kanban-workspace.test.cjs tests/pipeline-preview.test.cjs tests/pipeline-stability.test.cjs tests/pipeline-storage-isolation.test.cjs tests/products-ui.test.cjs tests/tasks-controller-integrity.test.cjs
```

Na origem a última dependência de testes veio do diretório temporário ibex-followup-pg-test já instalado. O pacote inclui seus manifests em pg-local. No repositório Git use tests/pg-local. A instalação npm ci desse runtime foi verificada na preparação do repositório, sem ensaio no PC de destino. O banco embutido não reproduz todos os serviços gerenciados do Supabase.

## Matriz pendente

| Área | Passos de homologação | Evidência de aceite |
|---|---|---|
| Login, Equipe, Papéis e Configurações | Convite novo, restauração, troca A/B, sair, usuário removido e gerente | Contexto correto antes das consultas e negações efetivas em tela, API e RLS |
| Dashboard e Analytics | Trocar período e origem, comparar com Pipeline e Tarefas | Totais reproduzíveis, datas e unidades corretas |
| Leads, Pipeline e Configurar | Criar, cancelar, duplicar voluntariamente, clicar rápido, mover, editar, exportar, atualizar, voltar | Um ID por criação, coluna e contagem persistidas, nomes legíveis e preview atualizado |
| Clientes, Produtos e Propostas | Vínculos, filtros, operações concorrentes, ajustes e proposta anterior | Histórico e valores preservados, isolamento e confirmação real |
| Tarefas e Agenda | Datas, lembrete, filtros, conclusão, prazo, falha e troca de time | Mesmo instante e estado em ambas. Escalada só quando implementada |
| Automações | Handles, portas inválidas, pausa, log e 027–029 | Sem duplicação, persistência e reexecução protegidas |
| Utilitários, Inbox, CNPJ e Integrações | Cache e exportação, QR, contatos, recibos, erro externo, v2 simulada | Privacidade, feedback real, sem mensagem externa indevida |
| Shell e 404 | Rotas diretas, sino, logo, reinício, teclado, scroll, menus e temas | Sem sobreposição, erros de console ou listener repetido |

Para cada linha registre versão, ambiente, usuário de teste por papel, tamanho de tela, resultado esperado e obtido e falhas sanitizadas. Usar dados descartáveis. Não rodar scripts live, test:rls ou criação de contas remotas sem avaliar efeito e autorização.
