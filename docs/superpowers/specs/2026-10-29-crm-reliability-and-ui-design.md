# IBEX CRM — Confiabilidade, controles e consistência visual

## Contexto e objetivo

O IBEX CRM já usa Supabase, cache local e controladores Vanilla JS por página.
Esta evolução preserva essa arquitetura, os dados existentes, RLS, rotas e o
design atual. O objetivo é reduzir erros de operação comercial: impedir criação
acidental de leads duplicados, eliminar botões sem efeito ou com dupla execução,
estabilizar o loading global e simplificar o Pipeline Builder sem remover
recursos.

## Escopo aprovado

1. Detecção de possíveis duplicados ao salvar Lead por e-mail, telefone e CNPJ.
2. Auditoria rastreável de controles por tela, corrigindo apenas defeitos
   comprovados e cobrindo os controles alterados com testes.
3. Normalização visual incremental de controles reutilizáveis com tokens
   existentes, sem seletores globais destrutivos.
4. Simplificação do Pipeline Builder e atualização confiável do preview.
5. Correção de causa do loading intermitente e dos ciclos de show/hide.

Consulta CNPJ v2 fica explicitamente fora desta evolução enquanto o provedor
externo estiver indisponível.

## Fase 1 — Duplicidade de Leads

### Regra de identificação

`IbexStorage.findPotentialDuplicate(candidate, { excludeId })` compara somente
leads não arquivados do cache do time atual. Valores são normalizados:

- e-mail: `trim().toLowerCase()`;
- telefone: somente dígitos; comparação somente quando há número;
- CNPJ: somente dígitos e somente quando possui 14 dígitos.

O resultado inclui o lead e os campos coincidentes. Ao editar, o próprio ID é
excluído. E-mail, telefone e CNPJ vazios não geram correspondência.

### Experiência

Antes de `createLead` ou `updateLead`, a página Leads consulta o storage. Para
uma possível duplicidade, mostra o diálogo IBEX com três decisões claras:

- **Abrir registro**: fecha o formulário sem gravar e abre o lead existente;
- **Salvar mesmo assim**: prossegue conscientemente;
- **Cancelar**: mantém o formulário intacto.

O fluxo não altera ou exclui o lead encontrado. O botão de salvar fica
desabilitado durante a checagem e a escrita, bloqueando duplo clique. A proteção
é uma camada de UX e não cria restrição única no banco: empresas podem possuir
contatos distintos e dados legados podem já conter repetições.

Limitação assumida: duas abas podem salvar o mesmo dado simultaneamente. Uma
restrição remota exigiria decisão de regra de negócio e migração de dados; não
será introduzida sem autorização explícita.

## Fase 2 — Auditoria de controles

Será criado um inventário em `docs/` com tela, controle, ação esperada,
permissão aplicável, evidência de teste e pendência. A auditoria prioriza:

1. Leads, Tarefas, Agenda, Pipeline e Pipeline Builder;
2. Utilitários, Consulta CNPJ, Inbox e Propostas;
3. Equipe, Papéis, Integrações, Automações e Configurações.

Para cada defeito confirmado, a correção seguirá teste focal vermelho, ajuste
mínimo e regressão. Não serão substituídos controles que já funcionam. Botões
destrutivos continuam usando `window.ibexConfirm`; submitters continuam
aguardando persistência antes de atualizar UI.

## Fase 3 — Controles e tema

O CSS será corrigido somente dentro de escopos de componentes/páginas e tokens
existentes. A ordem de prioridade é: foco de teclado, disabled/loading, checkbox
e switch, select/input/textarea, dropdown, modal e feedback de erro/sucesso.
Não será usado reset global de `button`, `input` ou `select`; estilos nativos
serão substituídos apenas onde a classe do IBEX já identifica o componente.
Dark mode permanece visualmente inalterado; ajustes do tema claro dependem dos
tokens de `variables.css` e `theme-global.css`.

## Fase 4 — Pipeline Builder

O Builder preserva a estrutura (lista, editor, preview) e todos os estágios.

- criação de pipeline deixará de depender de `window.prompt`, usando o diálogo
  existente do IBEX;
- o preview seguirá os dados do estágio em edição sem reinstalar listeners ou
  perder foco;
- persistência de digitação será agrupada (debounce), mantendo a atualização
  visual imediata;
- ações destrutivas e estágios estruturais permanecem protegidos;
- controles repetidos serão reduzidos apenas se tiverem a mesma função.

## Fase 5 — Loading

O diagnóstico inicial aponta três fontes de oscilação:

1. `loading.js` abre overlay global em toda carga de página e também em clique
   de qualquer link interno;
2. chamadas concorrentes usam um contador sem token de operação, permitindo que
   um `hide()` encerre o loading de outra requisição;
3. uma operação local pode competir com o timer de segurança global.

A correção trocará o contador por operações identificadas, removerá o overlay de
navegação para transições comuns e reservará a tela global para inicialização ou
operações explicitamente bloqueantes. Botões usarão `disabled`/`aria-busy` e
texto local. Falha, cancelamento e timeout sempre encerrarão apenas sua própria
operação.

## Testes e validação

- testes Node para regras de duplicidade, decisões de UI e loading concorrente;
- testes existentes de sessão, confirmação destrutiva, sidebar, CNPJ e módulos
  afetados;
- `node --check` em cada script alterado;
- inspeção de controles afetados em desktop e viewport estreito quando houver
  navegador local disponível;
- inventário com itens validados e itens ainda não validados.

O relatório final não afirmará validação global enquanto houver controles ou
telas sem evidência registrada.

## Fora de escopo e segurança

Não há migração, alteração de RLS, envio de dados externos, alteração de
credenciais, dependência nova ou ação destrutiva. A arquitetura Supabase e a
persistência atual são preservadas.
