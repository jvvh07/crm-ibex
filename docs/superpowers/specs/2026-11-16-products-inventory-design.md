# IBEX CRM — Produtos, Serviços e Estoque

## Objetivo

Evoluir o catálogo comercial já existente para administrar produtos, serviços, categorias e estoque sem duplicar catálogo, alterar preços históricos de propostas ou quebrar os contratos atuais do CRM.

## Estado confirmado

- `supabase/022_commercial_catalog.sql` já fornece `products`, `proposal_items` e `deal_items`, isolados por `team_id` e RLS.
- `proposal_items.unit_price` já é uma fotografia do preço no momento da inclusão; uma mudança futura no catálogo não altera propostas antigas.
- O catálogo atual contém somente nome, SKU, descrição, preço unitário e estado ativo. Não há categorias, tipo de item, custo, saldo nem histórico de estoque.
- A página `products.html` e `ProductsController` já reutilizam `Storage.getProducts`, `saveProduct` e `deleteProduct`; esta base será ampliada, não substituída.

## Decisões de arquitetura

### Catálogo único e compatível

`products` continua sendo a única entidade de catálogo. Ela receberá campos aditivos: `kind` (`product` ou `service`), categoria opcional, código de barras, unidade, marca, custo, preço promocional, rastreamento de estoque, limites, localização e metadados de serviço. Registros existentes mantêm seus valores e recebem `kind = 'product'` e `tracks_inventory = false`, portanto permanecem comercialmente utilizáveis sem exigir inventário.

Produtos e serviços usam a mesma lista nas Propostas. A proposta conserva `description`, `quantity`, `unit_price`, desconto e total já persistidos em `proposal_items`; não haverá baixa automática de estoque ao criar, editar ou enviar uma proposta.

### Categorias

`product_categories` pertence à equipe e contém nome, descrição, cor e posição. A remoção de uma categoria não remove itens: o vínculo dos itens é limpo por `on delete set null`. A exclusão exige confirmação na interface e só é permitida pela política de escrita da equipe.

### Estoque por livro-razão imutável

`inventory_movements` é a fonte de verdade do saldo. Cada linha armazena produto, equipe, tipo, quantidade assinada, custo unitário opcional, referência, observação, data efetiva, criador e, quando aplicável, a movimentação estornada. Não será mantido um campo mutável de “saldo atual” em `products`.

Uma view de leitura agrega o saldo por produto e uma função transacional `record_inventory_movement(...)` bloqueia o produto, valida equipe/tipo/quantidade/justificativa, impede saldo negativo quando a configuração do produto não o permite e grava uma única movimentação. Outra função `reverse_inventory_movement(...)` cria uma linha inversa ligada ao original; a linha original não é editada nem removida. Atualizações e exclusões diretas de movimentações serão bloqueadas no banco.

Serviços e itens sem `tracks_inventory` não podem receber movimentações. Ajustes positivos e negativos exigem observação; operações repetidas com o mesmo `idempotency_key` retornam a movimentação original em vez de duplicar a baixa.

### Segurança e multi-tenancy

Categorias, produtos e view de saldo são filtrados por `team_id` com `crm.read`. Alterações de catálogo exigem `crm.write`. Movimentações são gravadas somente pelas RPCs transacionais, que verificam usuário autenticado, permissão, dono do produto e referências no mesmo time. Não haverá relaxamento de RLS, uso de `service_role` no navegador ou acesso entre equipes.

### Interface e experiência

A rota `products.html` passa a ter abas internas: Visão geral, Produtos, Serviços, Estoque, Movimentações e Categorias. A identidade visual, sidebar, topbar, tokens e modais existentes são preservados. A aba usa dados reais, estados vazios, feedback local e bloqueio contra duplo envio. O formulário revela campos de estoque apenas para produto físico com controle habilitado; serviços nunca criam movimentação automática.

Cartões e tabela usam a mesma origem de dados, com busca, filtros combináveis, ordenação e paginação local. Ações em lote só atuam após confirmação e não apagam itens vinculados: exclusão de produto vinculado será recusada com orientação para inativá-lo.

## Migração incremental proposta

Criar somente o arquivo local `supabase/025_products_inventory.sql`. Ele depende de `001`, `005` e `022`; preserva `022` intacta. Deve ser idempotente, aditivo e incluir:

1. `product_categories` e índices por equipe/posição.
2. Campos aditivos de catálogo em `products`, com defaults compatíveis e índices de busca/filtro.
3. `inventory_movements`, constraint de tipos, chave de idempotência por equipe, índices de produto/data e relações de estorno.
4. View de saldo/status por produto, sem persistir saldo mutável.
5. Funções/RPCs transacionais de registrar e estornar movimentação; triggers que negam alteração/exclusão direta.
6. RLS, grants mínimos, validação de referências por equipe e auditoria compatível com o projeto.

O arquivo não será executado remotamente nesta fase. A execução futura requer backup, aplicação na ordem 001–025, teste em ambiente separado e autorização explícita.

## Critérios de aceite

- Produto e serviço podem ser cadastrados, editados, filtrados, inativados e usados pela proposta atual.
- Propostas antigas continuam exibindo os mesmos totais depois de mudanças de preço ou categoria.
- Um produto controlado aceita entrada, saída, ajuste e estorno rastreáveis; o saldo mostrado é a soma das movimentações efetivadas.
- Saída que produziria saldo negativo é recusada, salvo quando o item permitir estoque negativo.
- Movimentação efetivada não é editável ou excluível; correção cria estorno ou ajuste com motivo.
- Categorias e movimentações de outro time não aparecem nem podem ser referenciadas.
- Não há baixa automática por proposta enquanto não existir evento de venda/faturamento real.

## Fora de escopo desta entrega

- Integração com fiscal, faturamento, compra, fornecedor externo ou baixa automática por venda.
- Sincronização com e-commerce/ERP, múltiplos depósitos, lote, série, validade e custo médio avançado.
- Upload de imagem para storage sem política/bucket específica previamente aprovada.
