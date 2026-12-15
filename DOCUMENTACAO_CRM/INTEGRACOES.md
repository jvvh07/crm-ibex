# Serviços e autenticação

| Serviço | Local | Situação e próximo controle |
|---|---|---|
| Supabase Auth, Postgres e RLS | js/supabase-client.js, js/storage.js, backend/services, supabase/ | Leitura administrativa da estrutura e dados realizada. Reentrar no CRM com conta própria e conferir equipe. Não reutilizar token de navegador |
| Realtime e sino | js/realtime-features.js, notifications, chat_messages | Confirmar entrega, leitura e unsubscribe na troca de equipe em homologação |
| Cron | SQL 027 a 029 | Observados dois jobs IBEX. Follow-up de propostas por minuto e leads parados a cada cinco minutos. Primeiro contato usa gatilho. Não duplicar agendamentos |
| Edge Functions | supabase/functions | O inventário remoto retornou apenas company-lookup ativa, versão 5. Há também send-followup, resend-inbound e automation-worker no disco. Não presumir implantação nem equivalência de versões |
| Consulta de empresas | js/cnpj.js, company-lookup | Provedor principal CNPJá, segunda opção PuxaPenas suspensa. Tratar indisponibilidade e 429. Consulta manual continua importante. Não repetir requisições pagas em testes |
| E-mail | js/inbox.js, js/integrations.js, SQL 006 e 009–011, 020 | Separar autenticação SMTP, envio Resend e webhook assinado de recebimento/entrega. Confirmar domínio, remetente, DNS, webhook e eventos em conta de teste antes do uso. Não houve disparo |
| Prospecção | js/utilitarios.js, backend/services/scraper | Jobs em memória com expiração e cache no navegador da sessão. Pesquisa e status em /api/scraper. Importação antiga em massa desativada com 410. Prever indisponibilidade do Maps, do navegador, de sites e do mapa Leaflet/OSM. Não confundir padrão móvel com WhatsApp confirmado |
| WhatsApp Web | backend/whatsapp-worker.js, backend/services/whatsapp, SQL 018–019 | Baileys e armazenamento de sessão separado. Requer aparelho, acesso, backend e processo de atendimento. Testes locais não significam sessão válida |
| Neon | .neon, .env.neon.local no arquivo privado, .codex/config.toml na árvore | Exploração anterior. Não é requisito do caminho operacional verificado. Não há exportação de eventual ambiente secundário. Autenticar CLI/MCP de novo apenas se o trabalho exigir |
| Dependências web | Referências nos HTML e JS | Verificar bibliotecas e fontes por rede, inclusive mapas e SDK. O teste de resposta HTML não carrega todos os recursos de terceiros |

## Configuração privada

O arquivo .env original mora um nível acima de backend. O processo lê as variáveis com --env-file. Confirmar **presença**, sem imprimir valores, de SUPABASE_URL e chave pública aceita pelo cliente, FRONTEND_ORIGIN, SCRAPER_PORT, WHATSAPP_CONTROL_URL e WHATSAPP_CONTROL_TOKEN conforme o serviço. CNPJA_API_KEY, RESEND_API_KEY e RESEND_FROM_EMAIL são exemplos de configuração de provedor. A existência do nome em um exemplo não prova que o segredo está ativo. Configurações de funções remotas podem existir apenas no painel do respectivo provedor. A senha do RAR não é senha de login.

## Trocar o aparelho de execução

1. Confira a equipe, as conexões autorizadas e as filas. Não processe mensagens de cliente para testar.
2. Pare o worker anterior. Não abra o arquivo privado de sessões em máquina compartilhada. Prefira novo pareamento pelo próprio administrador em Utilitários → WhatsApp. Uma sessão copiada pode estar revogada ou precisar de sincronização.
3. Só ao decidir assumir a operação real, inicie npm.cmd run start:whatsapp na pasta backend, em processo local e único. Confira QR e estado, dados de contato e privacidade em Caixa de Entrada. Não compartilhe QR ou logs. Não exponha a porta de controle.
4. Se ocorrer falha, interrompa o processo novo. Não repita comandos de envio sem conciliar confirmações. Retorne ao processo antigo apenas se ainda autorizado e válido.
