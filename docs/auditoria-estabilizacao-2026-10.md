# IBEX CRM — auditoria e estabilização

## Contexto e limites

Esta cópia não contém `.git`: branch, histórico e diff não puderam ser verificados. O frontend é HTML/CSS/JavaScript; o backend é Node.js/Express com SQLite legado e serviços separados para prospecção e WhatsApp. O frontend utiliza Supabase Auth e API; há 19 migrations numeradas no diretório Supabase. A Neon está vinculada, mas não substitui as APIs e a autenticação Supabase. A aplicação efetiva das migrations e o isolamento remoto não foram verificados nesta auditoria.

## Prioridades

1. **P0 — Isolamento:** o backend SQLite legado não oferece isolamento entre equipes; bloquear sua inicialização em produção. Não expor essa API em redes compartilhadas. A configuração de `NODE_ENV` e o ambiente de deploy ainda exigem verificação operacional.
2. **P0 — Credenciais:** credenciais de serviços foram expostas anteriormente na conversa; devem ser revogadas e substituídas nos respectivos provedores. Não registrar valores neste documento.
3. **P1 — Enriquecimento de leads:** o filtro de SSRF aceitava representações expandidas de IPv6 interno; a cobertura foi ampliada. Revisão de todas as faixas especiais e testes controlados em ambiente isolado permanecem necessários.
4. **P1 — E-mails:** há correções locais para validar `crm.write`, impedir inserção direta de logs pelo cliente, validar entradas principais e separar chaves de idempotência por equipe e usuário. A função e a migration devem ser implantadas juntas, após testes de integração e RLS; não aplicar em produção sem autorização. Persistem a possibilidade de webhook chegar antes do log, falha de gravação após envio, logs duplicados em retentativas e falta de deduplicação quando a chave não é fornecida. Não reaplicar migrations antigas após a 020 sem revisar suas permissões.
5. **P1 — Persistência e migração:** a Neon não substitui automaticamente Supabase Auth, PostgREST, RLS, Realtime, Storage ou Edge Functions. A migração requer plano, recuperação dos dados, compatibilidade e testes por tenant antes da troca.
6. **P1 — Extrator:** verificar coleta real somente em fonte autorizada e condições controladas; testes simulados não comprovam qualidade dos dados obtidos de terceiros.
7. **P2 — Documentação:** o README contém descrições históricas de ambiente demo e testes que precisam ser verificadas antes de serem tomadas como estado atual.

## Ordem de trabalho

- Estabilização: testes de regressão, proteção do backend legado, SSRF e autorização dos serviços.
- Fundação: autenticação e isolamento verificáveis por equipe, logs confiáveis, backup e migrações testadas fora de produção.
- Comercial e prospecção: resolver falhas reproduzidas, confirmar persistência e testar importação completa com dados sintéticos.
- Produtos, estoque, vendas e financeiro: especificar regras e implementar por módulos após validação da fundação; não simular pagamentos ou saldos como dados reais.

## Testes e limites

`cd backend` e `npm test` executam os testes locais definidos no package.json. Testes locais e mocks não substituem verificações de RLS, envio real, coleta autorizada, migração de dados, acessibilidade visual nem deploy. Não executar `test:rls` contra produção sem avaliar seus efeitos: o teste cria e remove dados temporários.
