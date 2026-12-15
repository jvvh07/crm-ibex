# Segurança e recuperação

## Antes de abrir o CRM

- Guarde o RAR fechado e a senha em canais separados. Restrinja o diretório extraído à sua conta e ao sistema. A extração contém dados pessoais, mensagens, IPs, código e configurações. Scripts de instalação não devem ser usados em computador compartilhado.
- Não envie arquivos privados, snapshots, .env, QR ou histórico a repositório, chat ou serviço de análise. A conversa original incluiu segredos. Considere-os expostos. Planeje rotação coordenada com o proprietário, incluindo tokens de provedores e de controle, em janela autorizada. Nenhuma rotação executada.
- Não publicar a pasta inteira. O aplicativo precisa apenas dos arquivos permitidos e das rotas controladas. Manter firewall, TLS na hospedagem, origens permitidas explícitas e worker restrito ao host. Conferir scripts de dependências antes de reinstalar.
- Se iniciar versionamento, faça em cópia limpa. Inspecione arquivos ocultos, configurações, archives históricos, banco legado, outputs, segredos em testes e regras .gitignore. Nunca use git add indiscriminado nesse backup.

## Controles para mudanças

1. Resolver usuário e equipe, conferir autorização por ação, preferir token do usuário e filtros explícitos. Não usar chave administrativa no cliente. Rejeitar ausência de contexto e resultado de zero linhas em operação anteriormente autorizada.
2. Validar RLS, funções com privilégios, grants e isolamento em ambiente descartável. Exercitar administrador, gerente, membro com e sem crm.read, usuário removido e conta com duas equipes. Evitar exposição de IP e dados de outra equipe em erros, caches e notificações.
3. Manter segredos de webhook e do executor fora do navegador. Validar assinatura, destinatário, escopo, duplicidade e conteúdo. Registrar identificadores internos e falhas sanitizadas sem corpos privados.
4. Tratar sincronização de sessão, reatribuição de tarefa e concorrência. Parar tentativas automáticas após limite. Confirmar persistência antes de anunciar sucesso.
5. Em incidente, suspender somente a integração afetada após autorização, proteger evidências mínimas, identificar impacto, coordenar revogação, validar recuperação e documentar causas.

## Recuperação proposta

Definir responsável, retenção, periodicidade e perdas aceitáveis com o proprietário. O inventário do provedor consultado não retornou lista de backups disponível para este exercício e indicou PITR desativado. Não assumir recuperação pontual. Recomenda-se cópia cifrada separada, backup nativo do banco e ensaio em ambiente isolado, incluindo arquivos Storage, restauração de identidade, privilégios, agendamentos desativados e reconciliação por equipe. O teste atual cobre integridade de arquivos e relações, sem certificar restauração integral.
