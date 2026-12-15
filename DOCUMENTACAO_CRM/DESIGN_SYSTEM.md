# Padrão visual aprovado

Referências internas prioritárias são proposals.html para composição, analytics.html para navegação e o tema escuro atual para identidade. Usar as referências externas apenas para entender clareza comercial e navegação.

- Começar em css/variables.css e css/main.css. Conferir css/glass-system.css, css/theme-global.css, css/responsive.css, css/components e a folha do módulo. Rastrear estilos efetivos no navegador e ordem da cascata antes de mudar tokens.
- Plus Jakarta Sans, texto de uso diário com referência de 13 px (0,8125 rem), títulos com hierarquia. Base dark quase preta, roxo IBEX nas ações e estados ativos, vidro discreto. Evitar gradientes excessivos, brilhos, sombras pesadas, blocos decorativos e painéis aninhados.
- No claro, superfícies brancas e fundo claro, divisores roxo-escuros conforme pedido. Contraste deve alcançar títulos, texto secundário, ícones, inputs, menus e gráficos. Preservar o modo escuro e a preferência entre páginas. Não resolver com cores fixas dispersas.
- Sidebar na largura existente, aproximadamente 240 px aberta e 64 px recolhida. Ícones lineares consistentes, rótulos e ativo corretos, sem símbolos Unicode substitutos. Manter topo e menu em Agenda, CNPJ e Utilitários. Respeitar permissões.
- Reutilizar variantes de botão e js/custom-selects.js. Foco visível, hover, selecionado, desabilitado, carregamento e erro. Teclado, Escape, rótulos, contraste e retorno de foco. Testar a lista aberta dos selects especialmente em Produtos. No checkbox alinhar texto e marca sem ocultar o controle acessível.
- Modal centralizado, overlay fixo inset 0 na camada 50, conteúdo acima com altura máxima de 90vh e scroll próprio. Bloquear body apenas durante abertura. Título, fechar e campos não se sobrepõem. Confirmações seguem o componente existente.
- Kanban com cards de altura suficiente para título, empresa e ações. Não comprimir cards por quantidade. Scroll vertical por coluna e horizontal no quadro. Verificar 1, 7 e 15 cartões com nomes extensos. Não cortar indicadores por falta de espaço.
- Preservar conteúdo em segundo plano. Spinner local durante gravação e skeleton só na espera inicial necessária. Não mascarar falhas com atrasos artificiais. Gráficos devem informar período e unidade. Robô discreto. Verificar 360, 768, 1366 e 1920 px, zoom e ambos os temas.
