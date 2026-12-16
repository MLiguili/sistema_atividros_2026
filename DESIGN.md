# Design System — Atividros (Identidade Clara de Molduraria & Galeria)

## 1. Direção Visual e Princípios

Sistema operacional web em **modo claro editorial** alinhado às referências oficiais em `mockups/`: superfícies luminosas para leitura confortável no balcão da loja e na bancada da oficina, combinando tipografia editorial nos títulos com controles táteis limpos e contraste mínimo **WCAG 2.1 AA**.

## 2. Arquitetura CSS (3 Camadas sem Tailwind no Bundle Final)

Arquivos modulares importados em ordem determinística via `frontend/src/main.jsx`:
1. `src/styles/tokens.css` — Primitivos da marca, neutros, estados semânticos e tipografia.
2. `src/styles/base.css` — Reset, seleção de texto, foco acessível, tipografia e `prefers-reduced-motion`.
3. `src/styles/layout.css` — Shell lateral responsivo, logotipo oficial, login e grids operacionais.
4. `src/styles/components.css` — Primitivos `.at-*` (botões pill, cards, formulários, tabelas, badges 3 eixos, callouts, `<dialog>`, toasts e motif circular de KPIs).
5. `src/styles/pages/{pedidos,calculadora,estoque}.css` — Layout de Kanban, baixa assistida, resumo de cálculo e busca de estoque.

## 3. Paleta e Contraste

- **Fundos:** Canvas `#F8FAFB` (`--at-color-bg-canvas`), Superfícies/Cards `#FFFFFF` (`--at-color-bg-surface`), Subtile `#EEF8F9` (`--at-color-bg-subtle`), Destaque Azul-Gelo `#DCF0F2` (`--at-color-bg-ice`).
- **Tinta e Bordas:** Primário Carvão `#1F2426`, Secundário `#475257`, Muted `#59656B`, Borda sutil `#E2ECEE`, Borda forte `#C5D5D9`, Foco Azul Profundo `#235375` (`--at-brand-sky-text`, contraste `8,19:1` sobre `#FFFFFF` conforme WCAG 2.1 AA 1.4.11).
- **Assinatura das 6 Molduras:** Bronze `#8E734B`, Champagne `#B5A385`, Dourado `#C88A36`, Lilás `#8C6DA8`, Azul Celeste `#76A5C5`.
- **Ação Primária:** Pill sólido Carvão `#1F2426` com texto branco `#FFFFFF`.
- **Ação Positiva (Confirmação):** Pill sólido Verde Floresta `#166534` (`--at-color-action-success-bg`, hover `#14532D`) com texto branco `#FFFFFF` (contraste `7,13:1` / `9,11:1`, WCAG AAA), reservado para `.at-btn--success` (`Confirmar Pedido`).

## 4. Tipografia

- **Marca (`LogoAtividros`):** `Dancing Script` (`--at-font-script`).
- **Títulos (`h1`, `h2`):** `Playfair Display` (`--at-font-serif`), com `text-wrap: balance` e tracking `-0.02em`.
- **Interface, Dados e Total Calculado:** `Plus Jakarta Sans` (`--at-font-sans`) e numerais tabulares `.at-num` (`tabular-nums`), incluindo `.at-calc-result-total__valor` na Calculadora (Issue `#25`) para leitura numérica instantânea.

## 5. Componentes Assinatura e Acessibilidade

- **Motif Circular de KPI (`StatCard`):** Container `#DCF0F2` com círculo interno `#FFFFFF` e ícone em traço fino (`lucide-react`).
- **Máquina de Estados em 3 Eixos (`StatusBadge`):** Distinção visual simultânea por cor acessível, ícone e estilo de borda (tracejada em rascunho/pendente/parcial, pontilhada em aguardando material/arquivado/estornado, sólida nos demais estados). O valor `status_producao = pendente` adota o rótulo visual canônico **A Iniciar** no Kanban e no `StatusBadge`.
- **Alvos Táteis e Modais:** Botões principais e steppers de Baixa Assistida com altura mínima `44px`; diálogos nativos HTML5 `<dialog>` com `ConfirmDialog` iniciando o foco no botão **Cancelar**.
- **Padrões Responsivos da Onda 2:** `.at-segmented` em grade simétrica de 2 colunas no mobile (`<= 767px`, altura mínima `44px`); Lista de Pedidos convertida em cards clicáveis no mobile sem scroll horizontal; e ações operacionais de `PedidoDetalhe` organizadas em 3 zonas (ação principal, utilitários e ações destrutivas).
- **Raias Financeiras no Kanban (Onda 4 / `#36`):** Quadro Kanban de pedidos confirmados organizado em 3 raias horizontais fixas por situação financeira (**Sem Pagamento**, **Pgto. Parcial** e **Pago Total**) compartilhando `--at-kanban-col-w` com o cabeçalho único de 6 colunas no desktop (`position: sticky` no título da raia) e grupos recolhíveis no mobile (`>= 44px`). Pedidos `estornado` são destacados no topo das células da primeira raia com badge pontilhado obrigatório, e cada card com saldo em aberto preserva `Falta R$ ...`.
- **Modo TV em Tela Cheia (Onda 5 / `#39`):** Rota dedicada `/pedidos/tv` fora do `<Layout>` para exibição em TVs da oficina (`1920×1080` e `4K`) sem scroll horizontal, cabeçalho ultra-compacto com relógio/telemetria de sincronização (30s) e botão de Tela Cheia. Preserva as 3 raias financeiras em cards somente leitura sem valores em `R$` ou botões, com destaque WCAG AA por urgência de prazo (`Atrasado`, `Entrega Hoje`, `Prazo DD/MM`, `Sem prazo`).
- **Galeria de Anexos e Miniatura de Capa no Modo TV (Onda 6 / `#41`):** Seção `Fotos e Vídeos` em `PedidoDetalhe` com dropzone e grid 4→2 colunas, limite de 10 anexos (imagens até 10 MB e vídeos até 30 MB), selo `Capa` com borda dourada (`--at-brand-gold`), lightbox/player nativo `<video>` com suporte a Range e modo somente leitura pós-entrega. No `/pedidos/tv`, cards com imagem de capa renderizam `.at-tv-card__body` com miniatura quadrada lateral (`76×76` em Full HD, `112×112` em 4K, `52×52` em fallback notebook) com ocultação silenciosa em erro, preservando cards sem foto sem placeholder vazio.
- **Foto Oficial da Moldura + Código (Onda 7 / `#45`):** Campo compartilhado `FotoMolduraField` em `Estoque` e `TabelasPreco` + miniatura `32×32px` na coluna `Código` mantendo `.at-code-nowrap`, linhas `.at-detalhe-moldura-row` (`44×44px` clicável para ampliar) em `PedidoDetalhe` e chips `.at-tv-moldura-chip` (`28×28px` + fallback `Frame`) abaixo da foto da obra no `/pedidos/tv`.
- **Tempo de Produção & Destaque `Início Automático` (Onda 7 / `#46`):** Campo `Tempo Estimado de Produção (dias úteis)` (padrão `3`, seg–sex) em `PedidoForm` e edição inline no card `Datas` de `PedidoDetalhe`; promoção automática para `Na Fila` recebe `.at-pedido-card--auto-fila` / `.at-tv-card--auto-fila` (`#FFFBEB` + borda `--at-brand-gold`) e selo `.at-badge-auto-fila` (`#7E5015` em `#FEF3C7`) enquanto `status_producao === 'na_fila' && movido_automaticamente_fila`, sem conflitar com `Atrasado` nem raias financeiras.
