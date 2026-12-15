# Decisões e bloqueios

| Situação | O que fazer | Quem decide |
|---|---|---|
| Férias e novo PC | Validar hash, autenticar e verificar a equipe ativa. Evitar dois workers | Operador |
| Tarefas vencidas | Testar escopo e prazo. Identificar gerente ativo e documentar destino quando ausente. Não criar perfil nem escalar ao admin automaticamente | Codex em testes locais e proprietário quanto à política |
| Atrasos anteriores ao primeiro disparo | Calcular prévia sem nomes ou conteúdo no chat e definir processamento retroativo. A permissão de 10 leads em 029 foi específica | Proprietário antes de ativar |
| Autorização de banco | Apresentar impacto da evolução incremental e reversão antes de aplicar qualquer SQL remoto | Proprietário |
| WhatsApp | Decidir quando assumir a sessão, verificar filas e reconectar com aparelho. Conferir equipe e privacidade | Operador autorizado |
| Serviços externos | Conferir publicação efetiva, domínio e webhook. Manter CNPJ v2 em pausa | Responsável da integração |
| Segurança | Tratar chaves já compartilhadas como expostas e preparar rotação supervisionada. Revalidar matriz real de acessos | Proprietário e administrador |
| Recuperação completa | Obter mecanismo nativo adequado antes de depender de restauração integral. O pacote serve para continuar no mesmo serviço | Administrador |

O desenvolvimento local de testes 04 e 05 não depende das decisões de produção. Não bloquear essas etapas por ausência de gerente.
