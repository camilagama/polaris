# Bug bash do fechamento do staging (item 2.18 do checklist), com o `e2e` na pilha local do e2e-real (t886)

**Não mesclar.** Mesma ferramenta, pilha e regras do piloto da t440 ([RELATORIO.md](./RELATORIO.md)). Esta rodada parte da branch `piloto/e2e-bug-bash` com a `origin/main` de 07/11/2026 (`30f3676d`) mesclada nela. Nada mudou no CI nem na `main`, e nenhum bug foi corrigido.

O `runbook-bug-bash.md` citado na tarefa não existe no repositório nem em `~/tasks`. Segui a forma da t440: chave, segurança, modelos e relatório.

## Resumo

- **4 sessões de explore**, uma por área, em sequência: Venda, Histórico e Detalhe, Estoque e Produtos, Início e Resultado. Cada sessão teve 2 passos com Claude Sonnet 5.5.
- **Admin pulado.** A pilha local do e2e-real serve só `apps/web`. O Admin (`apps/admin`) exige o token do Cloudflare Access (`cf-access-jwt-assertion`) nas telas, em `/ui/*` e em toda a API (`apps/admin/src/app.ts:332`, `:334` e `:344`). Sem o token, responde 401 (`:256`), e sem a configuração do Access, 503. A tarefa proíbe contornar isso.
- **4 achados, 4 testes:**
  - 1 **confirmado**, de exibição: o custo médio aparece com 6 casas na lista do Estoque;
  - 2 testes **falham, mas o comportamento é o desenhado**: o contador "N itens" e a leitura do mês no gráfico do Resultado;
  - 1 **falso positivo**: o valor apagado do ajuste fica vazio.
- **Total de tokens: 2.167.400**, dentro do teto de 5 milhões. Todos foram do explore. Os testes dos achados usam só locators, sem `agent.act`, e não chamaram o modelo.

## Preparação e segurança

- **Instalação sem a chave,** como na t440:
  - `env -u E2E_ANTHROPIC_API_KEY bun install --frozen-lockfile --ignore-scripts` em `apps/web/e2e-agent/`;
  - o mesmo `env -u` no `bun install --frozen-lockfile` da raiz.
  - Nenhum pacote precisou de script de instalação. O Chromium 1248 e o `gitleaks` 8.30.1 já estavam na máquina desde a t440.
- **A chave** entra só por `createAnthropic({ apiKey: process.env.E2E_ANTHROPIC_API_KEY })` em `e2e.config.ts`. `ANTHROPIC_API_KEY` nunca foi definida.
- **Telemetria:** o `com-pilha.sh` impõe `E2E_TELEMETRY_DISABLED=1`. Build, preview e `preparar.ts` rodam sem a chave (`env -i` e `env -u`).
- **PostgreSQL:** um cluster próprio e descartável, o PostgreSQL 18 do `~/pgtest` com `initdb` em `/tmp`, na porta 5442 e só no loopback. Não usei o `~/pgtest:5432` da área db.
- **Entrada:** pelo cookie do `testUtils` (sem senha e sem Google), guardado em `E2E_AGENT_STATE`, fora do repositório e com modo 0600. O cookie também é `secret` da config.

### Mudanças na pilha desde a t440

- **Lojas:** `tests/sessoes.setup.e2e.ts` lê as lojas de `E2E_AGENT_LOJAS`, em vez de uma lista fixa. Nesta rodada: `bb-venda`, `bb-historico`, `bb-estoque`, `bb-inicio`, `bb-achados-1` e `bb-achados-2`.
- **Semeadura:** cada loja ganhou uma 2ª venda (1 boné e 3 meias), para o Histórico ter mais de uma linha.
- **Inotify:** o preview roda com `CHOKIDAR_USEPOLLING=1`. Sem isso, o miniflare morre com `EMFILE` em `~/.config/.wrangler/registry`, porque as instâncias de inotify da máquina estão esgotadas por outras tarefas.
- **Fumaça:** confere o catálogo em Produtos (`Editar Camiseta básica`). A Venda passou a abrir só com a busca de produto, sem a lista.

## Por área

Explore com `--agent explorador` (Sonnet 5.5, até 20 ações, 16 chamadas e 28 mil tokens de entrada por chamada) e `--max-steps 2`. A área 4 usou o `--agent cetico`, que confere números entre telas. Os tempos são da pilha inteira (build, preview, setup e explore) e do explore sozinho, numa máquina de 2 núcleos com outra tarefa rodando.

| Área | Loja | Passos | Ações / chamadas | Tokens (cache) | Tempo (pilha; explore) | CPU usuário | Achados |
|---|---|---|---|---|---|---|---|
| 1. Venda | `bb-venda` | 2 de 2 | 27 / 31 | 573,4 mil (85%) | 2 min 27 s; 2 min 13 s | 67 s | 2 |
| 2. Histórico e Detalhe | `bb-historico` | 2 de 2 | 25 / 29 | 488,5 mil (85%) | 2 min 22 s; 2 min 2 s | 56 s | 0 |
| 3. Estoque e Produtos | `bb-estoque` | 2 de 2 | 30 / 29 | 534,8 mil (89%) | 2 min 22 s; 2 min 2 s | 57 s | 1 |
| 4. Início e Resultado | `bb-inicio` | 2 de 2 | 24 / 30 | 570,7 mil (83%) | 3 min 8 s; 2 min 46 s | 68 s | 1 |
| 5. Admin | — | pulado (Access) | — | 0 | — | — | — |

**Testes dos achados:** 0 tokens. Foram 6 execuções da suíte com a fumaça e 3 da sonda do achado 3, de 80 a 86 s cada execução da suíte, com cerca de 30 s de CPU de usuário. O maior processo das sessões ficou em cerca de 1,05 GB de RSS.

**Total: 2.167.400 tokens** (o explore, contando os lidos do cache de prompt), 43% do teto de 5 milhões.

### O que cada sessão cobriu e o que ficou de fora

- **Venda:**
  - Cobriu: carrinho com 3 itens, quantidades, os dois preços, desconto e acréscimo fixos, desconto maior que o subtotal e o Resumo em duas colunas. O explorador diz que linhas, Resumo e a conta dos ajustes bateram.
  - Ficou de fora: Trocar e Remover, a confirmação, a venda no Histórico e a baixa do estoque, porque os passos acabaram na montagem e nos ajustes.
- **Histórico e Detalhe:**
  - Cobriu: lista, contagem "3 vendas", "Total na tela" (R$ 247,20), totais do Detalhe e uma venda nova confirmada em Vender que chegou ao Histórico. Tudo bateu.
  - Ficou de fora: os filtros de Pagamento, Situação e Cliente, a busca e outros períodos.
  - Observação do explorador, que não registrou como achado: "os filtros zeram ao voltar do Detalhe". É consequência do desenho, que o DESIGN.md não promete nem proíbe: o § Filtros diz "o estado de filtros continua o da página, sem codec de endereço". Sem teste.
  - "Não há linha do tempo no Detalhe": as vendas da loja não tinham cancelamento nem devolução, que é o que a linha do tempo mostra.
- **Estoque e Produtos:**
  - Cobriu: Receber, Baixar e Contar, com as validações, e o custo médio da Meia, que ficou certo.
  - Ficou de fora: Produtos (editar, arquivar, desfazer) e o custo desconhecido, porque todos os produtos da semeadura têm custo.
- **Início e Resultado:**
  - Cobriu: Mais vendidos, Vendas do mês e a faixa de KPIs. Receita R$ 172,30, 2 vendas, ticket R$ 86,15, resultado R$ 101,00 e margem 58,62% batem com o Histórico.
  - Ficou de fora: os "Primeiros passos", que não apareceram. É o desenho: só aparecem em loja que nunca vendeu, e toda loja da semeadura tem vendas. Testar isso pede uma loja `bb-…-vazia`.

## Achados

Todos os testes estão em `tests/fechamento/`, com a tag `bugbash`. Todos usam só locators (`fill`, `tap`, `press`, `clear`) e asserções de locator, sem `agent.act`, então não dependem do modelo e não gastam tokens. Rodaram 6 vezes; os resultados abaixo são da última, com a fumaça junto (3 falham com `ASSERTION_FAILED`, 1 passa, a fumaça passa). **A suíte `tests/fechamento` fica vermelha de propósito:** os testes 2 e 3 afirmam o que o explorador esperava, e o desenho diz outra coisa. Não é para virar spec.

| # | Área | Achado do explorador | Teste | Resultado do teste | Veredito |
|---|---|---|---|---|---|
| 1 | 3 | Custo médio exibido com 6 casas ("R$ 19,391304") (issue média) | `estoque-custo-medio.e2e.ts` | **Falha**: `ASSERTION_FAILED`, observado "R$ 15,68421" | **Confirmado só na exibição** (baixa; o explorador disse média). A precisão de 6 casas é desenho; quantas casas a tela mostra é decisão de UX |
| 2 | 1 | Contador "3 itens" ignora as quantidades 2, 5 e 1 (warning baixo) | `venda-contador-itens.e2e.ts` | **Falha**: `ASSERTION_FAILED`, "3 itens" visível | **Por desenho**: o contador conta linhas com variante escolhida, como o Histórico |
| 3 | 4 | Com "Este ano", "1 de 7 dias sem custo" convive com "1 de 311 dias" (warning baixo) | `resultado-este-ano-dias.e2e.ts` | **Falha** (5 de 6 execuções; a que passou foi corrida do teste, já corrigida): `ASSERTION_FAILED`, observado "· 1 de 7 dias sem custo informado" | **Por desenho**: é a leitura do mês selecionado no gráfico (novembro) |
| 4 | 1 | Valor do desconto apagado vira "R$ 15,00" (issue média) | `venda-ajuste-vazio.e2e.ts` | **Passa** (6 de 6): o campo fica vazio | **Falso positivo**: "15,00" é o exemplo do campo |

### 1. Custo médio com 6 casas na lista do Estoque (confirmado, exibição)

- **Onde:** `/inventory`, linha da variante, "Custo médio", e a mensagem "Recebimento registrado. … Custo médio: R$ 19,391304."
- **Passos do teste:** Receber na Camiseta básica, quantidade 5, custo unitário 10,00, Revisar e Confirmar recebimento. Depois, o valor do "Custo médio" da linha precisa casar com `R$ n,nn`.
- **Observado:** "R$ 15,68421" na última execução. Como o teste recebe na mesma loja a cada execução, o valor muda de uma para outra: 19,391304, 17,714285, 16,545454 e depois 15,68421 (o zero do fim sai, e sobram 5 casas).
- **Limite do teste:** a prova depende do estado da loja. Se a média acumulada caísse em 2 casas exatas, o teste passaria sem correção nenhuma. Ao virar spec, ele precisa de uma loja nova a cada execução.
- **Causa:** `costText` (`apps/web/src/inventory/stock-target.ts:146`) chama `formatBrlAmount` (`apps/web/src/lib/format.ts:17`). Essa função tira só os zeros do fim e preserva as outras casas, de propósito: o teste dela espera `"12.345600"` → "R$ 12,3456".
- **O que é desenho:** o custo médio guarda até 6 casas, com half-up a cada recebimento ([ADR 0008](../../../docs/adr/0008-inventory-cost-precision.md), `docs/business-rules/inventory.md`).
- **O que não é:** a mesma tela mostra a prévia com 2 casas. "Custo médio previsto" passou a 2 casas e "aproximado" na pendência de UX E-1, já fechada. O DESIGN.md não diz quantas casas o custo médio da lista mostra. Lado a lado, a prévia diz "R$ 19,39" e o valor gravado diz "R$ 19,391304".
- **Já conhecido?** Não achei registro: nem em `ux-pendencias.md`, que só tem a E-1 da prévia, nem no DESIGN.md, nem nos testes.
- **Decisão pendente:** se a lista mostra 2 casas (com "aproximado", como a prévia) ou o valor exato. É de UX, não minha. Se for 2 casas, a mudança vale também para a mensagem do recebimento e para o "Custo médio" da linha do item na Venda (`sale-form-model.ts:869`, mesma função).

### 2. Contador "N itens" conta linhas, não unidades (por desenho)

- **Onde:** `/sales`, linha sob "Itens".
- **Passos do teste:** 3 itens (Camiseta, Boné e Meia, escolhidos na lista do combobox) com as quantidades 2, 5 e 1. O teste afirma "8 itens", como o explorador esperava.
- **Observado:** "3 itens".
- **Por que não é bug:** o código diz que N conta só as linhas com variante escolhida (`apps/web/src/sales/sale-item-editor.tsx:367`). O Histórico usa a mesma conta: o "N itens" de cada venda vem de `item_count`, gravado como `command.items.length` (`packages/db/src/sale-repository.ts:535`). As duas telas concordam.
- **O que o DESIGN.md diz:** ele desenha o contador junto com a escolha de cada variante (§ Venda), mas não diz se N conta linhas ou unidades. O que sustenta o veredito é o código e a coerência entre as duas telas, não o texto do DESIGN.md.
- **Para UX, se quiser:** "itens" pode ser lido como unidades. "3 produtos" ou "3 linhas · 8 unidades" tirariam a dúvida, mas isso é decisão de texto, fora daqui.

### 3. "1 de 7 dias sem custo" com "Este ano" (por desenho)

- **Onde:** `/dashboard`, chip "Este ano", cartão "Vendas × custos por mês".
- **Passos do teste:** "Este ano", ler o total de dias no texto de apoio do gráfico ("1 de 311 dias sem custo informado") e afirmar que a leitura ao lado diz o mesmo total.
- **Observado:** "· 1 de 7 dias sem custo informado".
- **Por que não é bug:** essa linha é a leitura do mês escolhido no gráfico. O slider "Mês" fica no último mês, novembro, que tem 7 dias até hoje. `readingNote` (`apps/web/src/dashboard/result-series.ts:342`, AC-11) diz, para um mês com dias sem custo, quantos dias **daquele mês** são.
- **Sonda:** um teste temporário, só com locators e fora do commit, leu todos os textos com "dias sem custo informado" em 3 execuções. Depois de "Este ano" carregar, a tela sempre trouxe o mesmo par: "1 de janeiro a 7 de novembro. 1 de 311 dias…" e "· 1 de 7 dias…".
  - Não houve leitura intermediária do período inteiro.
  - O cartão de KPI "Resultado estimado" não trouxe contagem de dias. O `ResultFooter` só a mostra quando cabe na linha (`result-cards.tsx:101`).
- **A execução que passou** (1 de 6) foi corrida do próprio teste. Antes de o ano chegar, o texto de "Este mês" ("1 a 30 de novembro. 1 de 7 dias sem custo informado. A diferença…") casava com o mesmo regex. O teste lia o total 7 e comparava com "· 1 de 7".
  - Corrigido: o teste espera o texto que começa por "1 de janeiro a".
  - Na execução seguinte, falhou como as outras.
- **Para UX, se quiser:** "1 de 311" e "1 de 7" lado a lado, sem dizer "em novembro", confundiram o explorador. A leitura poderia nomear o mês.

### 4. Valor do ajuste apagado (falso positivo)

- **Onde:** `/sales`, "Alterar data e ajustes", "Adicionar ajuste", "Valor (R$)".
- **Passos do teste:** escolher a Camiseta, digitar 10,00, depois 500 (maior que o subtotal), apagar e afirmar `toHaveValue("")`.
- **Resultado:** o teste passa, nas 5 execuções.
- **Por que o explorador errou:** ele leu na captura o `placeholder` do campo, "15,00" em cinza (`apps/web/src/sales/sale-payment-section.tsx:182`), como se fosse um valor.

## Achados da t440, para referência

Os 2 testes de `tests/bugbash/` (t440) não rodaram nesta rodada. As correções viraram as tarefas t444 e t445.

## O que vazou ou poderia vazar

- **Antes do push:** `gitleaks detect --no-git --source apps/web/e2e-agent` não achou nada (38 MB, com `.e2e/` e `node_modules`).
- **Varredura própria:** 23 valores (segredo do run, senhas dos logins, cookies inteiros e só o token, a chave inteira e os últimos 12 caracteres), sem imprimir nenhum. Varri o worktree (com `.e2e/`: relatórios, `trace.md`, capturas, vídeos e cache), os logs da pilha em `E2E_AGENT_STATE` e o `git log -p` e o diff da branch. Resultado: **0 ocorrências em 2.759 arquivos**.
- **Artefatos fora do git** (`.e2e/` no `.gitignore`): vídeos e capturas sem máscara, `report.json` e `trace.md` com a árvore da tela e os valores digitados. Só aparecem dados fictícios: "Loja bb-…", `qa-bb-…@e2e.invalid` e os produtos da semeadura.
- **O que foi para a Anthropic:** a instrução, a árvore de acessibilidade e capturas das telas locais com dados fictícios. O cookie não foi: o setup roda sem modelo e o valor é `secret`.
- **Risco, o mesmo da t440:** o explore não tem lista de origens permitidas. Aqui os únicos links externos são os textos legais.

## Para a próxima rodada

- **Profundidade:** com 2 passos, cada sessão parou no meio da área. Com 2,8 milhões sobrando no teto, 4 passos por área caberiam.
- **Lojas por área:** dar uma loja vazia (`bb-…-vazia`) à área do Início, para os Primeiros passos, e um produto sem custo à do Estoque.
- **Testes:** só com locators eles saem de graça e não dependem do Haiku. O `agent.act` fica para o passo que o locator não alcança.

## Como reproduzir

```sh
export PATH=<node 24>/bin:$PATH E2E_AGENT_STATE=<dir fora do repo, 0700> \
  POLARIS_E2E_DATABASE_URL=postgresql://<dono>@127.0.0.1:<porta>/postgres   # cluster local descartável
cd apps/web
env -u E2E_ANTHROPIC_API_KEY CI=true bun e2e-agent/pilha/preparar.ts banco
export E2E_AGENT_LOJAS="bb-venda bb-historico bb-estoque bb-inicio bb-achados-1 bb-achados-2"
e2e-agent/pilha/com-pilha.sh -- sh -c 'cd e2e-agent && bunx e2e run tests/fumaca.e2e.ts'
e2e-agent/pilha/com-pilha.sh -- sh -c 'cd e2e-agent && bunx e2e explore "$0" --session bb-venda --agent explorador --max-steps 2 --timeout 900000 --output .e2e/bugbash/venda --video on --reporter list,markdown' "<objetivo>"
e2e-agent/pilha/com-pilha.sh -- sh -c 'cd e2e-agent && bunx e2e run tests/fumaca.e2e.ts tests/fechamento'
env -u E2E_ANTHROPIC_API_KEY CI=true bun e2e-agent/pilha/preparar.ts limpar
```

Os objetivos das 4 sessões começam por "Explore como um lojista na primeira semana e reporte qualquer coisa errada.", seguido da área, e terminam com "Limites: não encerre a organização nem exporte dados." Os textos inteiros estão no corpo do PR.

## Rodada 2 (t1104): as áreas que a t886 não cobriu

Mesma ferramenta, pilha e regras da t886. Partiu da branch do PR 707 com a `origin/main` de 12/11/2026 (`920392a3`) mesclada nela. Nenhum bug foi corrigido, nada mudou no CI nem na `main`, e **o PR continua em rascunho, com `segurar`**. Alvo: só a pilha local do e2e-real com dados fictícios (nunca o staging, o Google ou dados reais). O Admin ficou fora, como na t886 (exige o Cloudflare Access).

### Resumo

- **4 sessões de explore** (Sonnet 5.5, `--agent explorador`), uma por área, em sequência. **Total: 2.666.700 tokens**, 89% do teto de 3 milhões; o teste dos achados não chamou o modelo.
- **Passos: 3 na área 1 e 2 nas áreas 2 a 4**, e não 3 em cada uma como a tarefa pedia. Um passo custou em média 296 mil tokens, então 12 passos dariam cerca de 3,6 milhões, acima do teto. Escolhi gastar os 3 passos na confirmação da venda (a área com mais bug) e cobrir o que sobrou das outras com testes de locators, que custam 0 token.
- **Achados dos exploradores: 3** (2 na Venda, 0 em Produtos, 0 no custo desconhecido e 1 nos Primeiros passos). Com teste: **1 confirmado, 1 não reproduz e 1 falha por desenho**. Os testes extras trouxeram controles e os passos que as sessões não alcançaram.
- A suíte `tests/rodada2` fica vermelha de propósito: 4 dos 17 testes (contando as 7 sessões do setup e a fumaça) falham, e só um é bug. Não é para virar spec.

### Mudanças na pilha desde a t886

- **Lojas desta rodada:** `bb-r2-venda`, `bb-r2-produtos`, `bb-r2-estoque-semcusto`, `bb-r2-primeiros-vazia` (a loja nova, sem produto, estoque nem venda), `bb-r2-pix-vazia` e `bb-achados-1` a `bb-achados-7`, uma loja por teste que muda dados.
- **Sufixo `-semcusto`** em `pilha/preparar.ts`: a loja ganha o "Chaveiro de metal", com 10 unidades abertas por contagem a partir do zero (custo desconhecido, como manda `docs/business-rules/inventory.md`) e uma venda de 2 dele. O `-vazia` já existia.
- **PostgreSQL:** o mesmo esquema da t886, um cluster 18 descartável na porta 5442 (`initdb` em `/tmp`).

### Por área

| Área | Loja | Passos | Ações / chamadas | Tokens (cache) | Tempo do explore | Achados do explorador |
|---|---|---|---|---|---|---|
| 1. Confirmação da venda | `bb-r2-venda` | 3 de 3 | — / 46 chamadas | 912,3 mil (85%) | 2 min 49 s | 2 |
| 2. Produtos | `bb-r2-produtos` | 2 de 2 | 31 ações / 32 chamadas | 688,2 mil (86%) | 1 min 53 s | 0 |
| 3. Custo desconhecido | `bb-r2-estoque-semcusto` | 2 de 2 | 19 ações / 26 chamadas | 525,8 mil (69%) | 1 min 56 s | 0 |
| 4. Primeiros passos | `bb-r2-primeiros-vazia` | 2 de 2 | 26 ações / 28 chamadas | 540,4 mil (76%) | 2 min 20 s | 1 |
| **Total** | | 9 passos | | **2.666,7 mil** | 9 min | 3 |

Os testes (locators, sem `agent.act`) custaram 0 token. Cada execução da pilha (build, preview, semeadura, testes e explore) levou de 3 a 4 minutos.

### O que cada sessão cobriu e o que ficou de fora

- **Confirmação da venda:** montou uma venda de 2 itens, trocou um, confirmou em dinheiro, conferiu a venda no Histórico (uma vez só, total certo) e o estoque que baixou e voltou ao cancelar. **Ficou de fora:** a tela de confirmação com a hora (o explorador viu o botão "Confirmando venda…" por mais tempo que o esperado, mas a venda saiu; os testes confirmam a venda em todas as execuções, sem espera longa) e a remoção de um item.
  - **"Desfazer" da venda:** o explorador não achou, porque não existe. Uma venda confirmada só se corrige por **Cancelar venda** no Detalhe (a regra do AGENTS.md: "Corrigir por cancelamento ou devolução"). É o desenho; sem teste.
- **Produtos:** editou nome e preço da Meia (conferiu em Vender), arquivou o Boné e viu que a venda antiga manteve o Boné e o total. **Ficou de fora:** desfazer o arquivamento; coberto pelos 2 testes abaixo.
- **Custo desconhecido:** viu "Custo desconhecido" no Estoque e na venda, "Margem indeterminada" (sem NaN nem R$ 0,00) e "1 variante sem custo" no Início. **Ficou de fora:** comparar os valores em R$ entre Início e Resultado ("Esconder valores" ligado tirou as leituras), o valor em estoque e o efeito de "Informar custo" nas vendas antigas. Não coberto por teste.
- **Primeiros passos:** cadastrou a Caneca (10 unidades a R$ 10,00), vendeu 2 no Pix e leu Início e Resultado. **Ficou de fora:** se "Primeiros passos" some ou fecha 3 de 3 depois da venda, o botão Atualizar, a aba Metas e os demais links.

## Achados

Todos os testes estão em `apps/web/e2e-agent/tests/rodada2/`, com a tag `rodada2`, só com locators. Resultado da última execução, do zero, com banco novo: 17 testes, 13 passam, 4 falham.

| # | Área | Achado | Teste | Resultado | Veredito |
|---|---|---|---|---|---|
| 1 | 1 | Trocar uma variante por outra deixa os preços da anterior | `venda-trocar-preco.e2e.ts` | **Falha** (em todas as execuções): preço cobrado "49,90" no lugar de "12,50" | **Confirmado** |
| 2 | 1 | O Detalhe da venda abre com "Algo deu errado nesta tela" vindo do Histórico | `venda-detalhe-do-historico.e2e.ts` | **Passa** (em todas as execuções): confirma em dinheiro, abre o Histórico, toca a venda e o Detalhe abre | **Não reproduz** |
| 3 | 4 | Com o custo do produto informado, o Resultado diz "1 de 12 dias sem custo informado" depois de uma venda no Pix | `primeiros-passos-pix-caneca.e2e.ts`, `resultado-pix-dia-sem-custo.e2e.ts` | **Falha** (em todas as execuções com o sinal certo) | **Desenhado**, com a ressalva de texto abaixo |
| controle | 4 | A mesma venda em dinheiro | `resultado-dinheiro-dia-com-custo.e2e.ts` | **Falha** igual | mostra que a causa não é o Pix |
| controle | 3 | Venda de item sem custo diz "sem custo informado" e "Não inclui 1 item sem custo conhecido" | `resultado-custo-desconhecido-controle.e2e.ts` | Passa | prova que as duas buscas de texto enxergam o aviso |
| — | 2 | (passo não alcançado) arquivar e Desfazer; arquivar, sumir de Vender e Restaurar | `produto-arquivar-e-desfazer.e2e.ts` (2 testes) | **Passam** | Produtos sem achado |

### 1. Trocar a variante mantém o preço da anterior (confirmado)

- **Onde:** `/sales`, linha do item, "Trocar".
- **Passos do teste:** escolher a Camiseta básica (preço cobrado e de tabela "49,90"), tocar em "Trocar variante de Camiseta…", escolher a Meia cano alto (tabela R$ 12,50) e ler o preço cobrado.
- **Observado:** "49,90" nos dois campos; o explorador viu o mesmo com Boné (35,00) trocado pela Meia, antes da correção do teste. Uma Meia adicionada como item novo vem com "12,50".
- **Causa:** `handlePickVariant` (`apps/web/src/sales/sale-page.tsx:592`) aplica `withSuggestedPrices` (`apps/web/src/sales/last-prices-model.ts:165`), que só preenche o campo **vazio** ("fills only prices the operator has not typed yet"). O preço que o app mesmo sugeriu para a variante anterior já ocupa o campo, então a troca não o toca e a venda sai com o preço de outra variante.
- **Risco:** o total e o que se cobra saem com o preço errado, sem aviso. A tela diz "Trocar" sem mencionar preço, e o DESIGN.md (§ Venda) só promete que sair sem escolher volta à linha como estava.
- **Já conhecido?** Não achei registro em `ux-pendencias.md`, no DESIGN.md nem nos testes de `last-prices-model.test.ts`, que cobrem o preço digitado à mão.
- **Decisão pendente:** o que fazer com o preço que o operador digitou antes de trocar (manter? perguntar?). O que o app sugeriu e ninguém tocou deveria seguir a variante nova. É de produto e fica para a correção.

### 2. Detalhe da venda com tela de erro (não reproduz)

- **Observado pelo explorador:** "Algo deu errado nesta tela" ao tocar a venda recém confirmada no Histórico.
- **Evidência no log da pilha:** um único `client_error` com `errorClass: ChunkLoadError`, `routeId: sale-detail`, no instante do erro. O chunk da tela já tinha sido baixado (200) antes na mesma sessão. Era a primeira sessão da rodada, com a máquina em carga e o vídeo ligado.
- **Teste:** passa em todas as execuções. Sem reprodução, sem veredito de bug; o `ChunkLoadError` isolado pode ser do download perdido em carga, mas **não está provado**. Se voltar a aparecer, o primeiro lugar a olhar é o carregamento do chunk com o service worker.

### 3. "1 de 12 dias sem custo informado" com o custo do produto informado (desenhado)

- **Observado:** o Resultado diz "1 de 12 dias sem custo informado", a linha do dia 12/11 diz "sem custo informado" em Custos e no Resultado do dia, e a cadeia "Como chegamos a este resultado" mostra CMV R$ 20,00. O explorador leu isso como contradição.
- **Teste e controle:** a venda no Pix **e** a mesma venda em dinheiro, as duas em loja sem perfil de pagamento, deixam o dia como "sem custo informado". O aviso da própria tela diz o motivo: "Estimativa incompleta: 3 vendas sem taxa e nenhuma despesa registrada". Antes de afirmar a ausência do aviso do dia, os três testes esperam a linha do CMV na tela e afirmam que "Não inclui N item sem custo conhecido" **não** aparece: o custo do item é todo conhecido e o dia continua marcado. O controle da loja com o Chaveiro mostra que as duas frases aparecem quando o que falta é o custo do item.
- **Por que não é bug:** `docs/business-rules/expenses-and-results.md` diz que "custo, taxa de processamento ou taxa de antecipação desconhecidos numa venda da data deixam custos e resultado do dia nulos, nunca zero". Sem perfil de pagamento, nenhuma venda tem taxa conhecida, e o dia fica nulo (o ADR 0054 cita só a taxa desconhecida num "caso de canto"). O CMV de R$ 20,00 na cadeia é a parte conhecida.
- **Para UX, se quiser:** "sem custo informado" é o nome do dia nulo e cobre "Custos (CMV, taxas e despesas)", mas o lojista lê "custo" como o do produto. "Sem taxa informada" quando só a taxa falta tiraria a dúvida; é decisão de texto.
- **Falso passe que corrigi:** a primeira versão passou por esperar só o título "Como chegamos a este resultado", que aparece antes do gráfico, e `toBeHidden` passa sem nó. Agora espera o gráfico ("Vendas líquidas e custos por dia") antes de afirmar a ausência.

### Produtos: sem achado

A sessão não achou defeito. Como ela não chegou a desfazer o arquivamento, escrevi os testes dos dois caminhos: arquivar e **Desfazer** no próprio aviso devolve o produto à lista e a Vender; arquivar tira o produto de Vender e **Restaurar** pela aba Arquivados o devolve. Os dois passam.

## O que vazou ou poderia vazar (rodada 2)

- **Chave:** `E2E_ANTHROPIC_API_KEY` só no comando do e2e (`com-pilha.sh` já tira do build, do preview e do preparar), nunca impressa, gravada ou commitada. Instalação com `env -u`.
- **Antes do push:** `gitleaks detect --no-git --source apps/web/e2e-agent` (40,7 MB, com `.e2e/` e `node_modules`): nenhum vazamento. Varredura própria de 35 valores (a chave inteira e os últimos 12 caracteres, o segredo do run, as senhas dos logins e os cookies inteiros e só o token), sem imprimir nenhum, no worktree com `.e2e/`, nos logs desta rodada e no `git log -p` da branch: **0 ocorrências**.
- **Para a Anthropic:** a instrução, a árvore de acessibilidade e capturas de telas locais com dados fictícios (lojas `Loja bb-…`, `qa-bb-…@e2e.invalid`).

## Para a próxima rodada

- **Profundidade:** o limite foi o teto de 3 milhões, não a ferramenta: 296 mil tokens por passo.
- **Ainda sem cobertura:** "Informar custo" depois de uma venda sem custo e o valor em estoque; Remover item da venda; "Primeiros passos" depois da primeira venda; comparação de valores entre Início e Resultado (o explorador deve desligar "Esconder valores" antes).
- **Lojas:** uma loja por teste que muda dados (a Caneca já existe depois da primeira execução e o cadastro dá CONFLICT).

## Total de tokens da rodada 2: 2.666.700

## Rodada R4a (26/11): as telas que mudaram desde 12/11

Mesma ferramenta, pilha e regras da rodada 2. Partiu da branch do PR 707 com a `origin/main` de 26/11/2026 (`f63874de8`) mesclada nela (merge, não rebase; o único conflito foi a lista do relógio dos testes, resolvido a favor da `main`, mantendo só a entrada de `pilha/preparar.ts`). Nenhum bug foi corrigido, nada mudou no CI nem na `main`, e **o PR continua em rascunho, com `segurar`**. Alvo: só a pilha local do e2e-real com dados fictícios (PostgreSQL 18 descartável na porta 5444); nunca o staging, o Google ou dados reais. O Admin ficou fora. Entendimento em `~/tasks/t1944.entendimento.md`.

### Resumo

- **8 sessões de explore** (Sonnet 5.5, `--agent explorador`, 1 passo cada), 6 áreas. **Total: 2.961.800 tokens**, 98,7% do teto de 3 milhões; os testes de achado (só locators) custaram 0.
- **Passos: 1 por área, 2 nas áreas 1 e 5**, e não 3 em cada uma. Um passo custou entre 273 e 469 mil tokens (média 370 mil): 6 áreas × 3 passos dariam cerca de 6,7 milhões. Gastei o segundo passo na Nova venda dividida (o explorador parou no aviso de perfil, antes de confirmar) e na Conta (o primeiro passo tentou endereços que não existem). O que o passo não alcançou foi coberto por testes de locators.
- **Achados dos exploradores: 3** (1 no Catálogo, 2 na Conta e loja). Com teste: **1 confirmado, 2 desenhados** (a mesma causa). Nenhum falso positivo com bug e nenhum conhecido.
- O que os 11 testes (7 novos, mais as 4 sessões do setup, uma por loja que os testes consomem: `bb-r4a-achados-1` a `-4`) mostram: **9 passam, 2 falham de propósito** (os dois achados). Não é para virar spec.

### Mudanças na pilha desde a rodada 2

- **Lojas desta rodada:** `bb-r4a-venda`, `bb-r4a-historico`, `bb-r4a-catalogo`, `bb-r4a-despesas`, `bb-r4a-conta`, `bb-r4a-inicio` (uma por área, com a semeadura padrão) e `bb-r4a-achados-1` a `bb-r4a-achados-6`, semeadas (os testes usam da 1 a 4: uma por teste que muda dados; os de leitura dividem a sessão).
- **Sem mudança de código da pilha:** `pilha/preparar.ts`, `com-pilha.sh` e a config seguem os da rodada 2. Os testes novos estão em `tests/r4a/` (a suíte `tests/rodada2` e a `fumaca` consomem lojas `bb-achados-N` e não rodam junto: o e2e recusa sessão sem setup).
- **A pilha não liga o runtime offline nem o plano Pro**, e o motor do e2e não corta a rede: o fluxo sem internet (S5) não cabe nela. Rodei no lugar a jornada real do e2e-real, `e2e-real/jornadas/venda-dividida-sem-conexao.e2e.ts`, no projeto `runtime-ligado` com um segundo cluster PostgreSQL descartável: **2 passam** (guardar a venda dividida no aparelho sem conexão; recusa por `payment_profile_changed` e Refazer volta com as duas partes). O contorno do inotify (`CHOKIDAR_USEPOLLING` em `run-environment.ts`) ficou só local e foi revertido.

### Por área

| Área | Loja | Passos | Ações / chamadas | Tokens (cache) | Tempo do explore | Achados do explorador |
|---|---|---|---|---|---|---|
| 1. Nova venda com pagamento dividido | `bb-r4a-venda` | 2 de 2 (342,9 mil + 357,5 mil) | 18 + 18 chamadas | 700,4 mil (82% e 77%) | 1 min 15 s + 1 min 14 s | 0 |
| 2. Histórico e Detalhe da venda | `bb-r4a-historico` | 1 | 18 chamadas | 468,7 mil (84%) | 51 s | 0 |
| 3. Catálogo | `bb-r4a-catalogo` | 1 | 15 chamadas | 373,2 mil (89%) | 1 min 16 s | 1 |
| 4. Despesas, Clientes e Estoque | `bb-r4a-despesas` | 1 | 16 chamadas | 323,5 mil (86%) | 1 min 0 s | 0 |
| 5. Conta e loja | `bb-r4a-conta` | 2 de 2 (272,7 mil + 373,6 mil) | 14 + 15 chamadas | 646,3 mil (82% e 74%) | 1 min 5 s + 1 min 53 s | 2 (no 2º passo) |
| 6. Início, Resultado e Metas | `bb-r4a-inicio` | 1 | 18 chamadas | 449,7 mil (54%) | 2 min 7 s | 0 |
| **Total** | | 8 passos | | **2.961,8 mil** | 11 min | 3 |

Os testes (locators, sem `agent.act`) custaram 0 token. Cada execução da pilha (build, preview, semeadura, testes e explore) levou de 3 a 4 minutos.

### O que cada sessão cobriu e o que ficou de fora

- **Nova venda com pagamento dividido:** montou Camiseta e Meia (R$ 62,40), tocou em "Dividir pagamento", pôs Pix R$ 40,00 na Parte 1, viu o restante (R$ 22,40, Dinheiro) na Parte 2, conferiu o resumo e o total e, no 2º passo, confirmou a venda depois de escolher "Sem perfil de pagamento" e leu o comprovante com as 2 partes. **Ficou de fora:** Refazer, valor zero, vazio e com vírgula nas partes, estoque depois da venda (os dois passos pararam no limite). Coberto por teste: a venda dividida confirma, abre no Histórico e no Detalhe com as 2 partes e o cancelamento a marca como Cancelada (abaixo); a jornada real S5 cobre Refazer.
  - **"erro claro de perfil" na Parte 2:** o explorador viu um aviso até escolher o perfil. É o desenho: o perfil de cada parte é obrigatório para confirmar, e "Sem perfil de pagamento" é uma escolha (`e2e/sale-split-payment.e2e.ts`, `e2e-real/jornadas/venda-dividida.e2e.ts`). Sem achado.
- **Histórico e Detalhe:** lista, filtros de Situação, Cliente e Produto, totais e estados vazios, sem defeito. **Ficou de fora** (limite de 1 passo): atalhos e calendário do período, o Detalhe, cancelar e a venda em 2 partes; os dois últimos e o filtro sem resultado têm teste.
- **Catálogo:** criou e renomeou uma categoria (1 achado). **Ficou de fora:** produto novo com 2 variantes, editar produto (variantes, imagens), arquivar e restaurar, importação. Sem teste novo; a rodada 2 já cobre arquivar e restaurar.
- **Despesas, Clientes e Estoque:** só Despesas (cadastro, validações de valor, totais por mês e situação; o explorador não achou campo de busca em Despesas e não conferi se o desenho a prevê). **Ficou de fora:** Clientes, Estoque, Editar e Anular despesa e a persistência depois de recarregar. Não coberto por teste.
- **Conta e loja:** no 1º passo tentou `/assinatura` e `/aparelhos`, que não existem (os endereços são `/configuracoes?aba=assinatura` e a aba Aparelhos de Minha conta); leu Configurações (Formas de receber, Catálogo público, Seus dados), a tela de Ajuda e a versão no fim. No 2º passo, com os endereços certos, reportou Minha conta inalcançável (achado 2). **Ficou de fora:** troca de senha, Aparelhos, leitura da Assinatura.
- **Início, Resultado e Metas:** leu KPIs, gráficos e a cadeia "Como chegamos a este resultado"; os números do Início e do Resultado bateram. **Ficou de fora:** mudar o período do Resultado e criar meta (o passo foi todo de leitura, com o cache em 54%). Não coberto por teste.

## Achados R4a

Todos os testes estão em `apps/web/e2e-agent/tests/r4a/`, com a tag `r4a`, só com locators. Resultado da última execução, do zero (banco novo): 11 testes, 9 passam, 2 falham.

| # | Área | Achado | Teste | Resultado | Veredito |
|---|---|---|---|---|---|
| 1 | 3 | Renomear uma categoria e apagar o nome: Salvar não diz nada | `catalogo-renomear-categoria-vazia.e2e.ts` | **Falha** (em todas as execuções): `getByText("Informe o nome da categoria.")` sem nó | **Confirmado** (menor) |
| controle | 3 | Adicionar categoria com o nome vazio | mesmo arquivo | Passa | a mensagem existe na criação |
| 2 | 5 | O menu "Loja, conta e ajuda" não tem Minha conta, e `/conta` abre o Início | `conta-menu-minha-conta.e2e.ts` | **Falha** (em todas as execuções): `menuitem "Minha conta"` sem nó | **Desenhado** |
| controle | 5 | `/conta` abre o Início e o menu mostra "Ajuda e contato" | mesmo arquivo | Passa | prova que o menu abre e que a falta é de Minha conta |
| 3 | 5 | O menu da conta não tem "Sair" | `conta-menu-minha-conta.e2e.ts` (o controle confere `menuitem "Sair"` ausente) | Passa a ausência | **Desenhado** (mesma causa) |
| — | 1, 2 | Venda dividida em Pix R$ 20,00 e Dinheiro R$ 29,90: confirma, abre no Histórico e no Detalhe com "Pagamento em 2 partes", cancela e o Histórico mostra "Cancelada" | `venda-dividida-detalhe.e2e.ts` | **Passa** | sem achado |
| — | 2 | Filtro Canceladas sem venda cancelada: "Nenhuma venda encontrada com estes filtros." e "Limpar filtros" traz a lista | `historico-filtro-sem-vendas.e2e.ts` | **Passa** | sem achado |

### 1. Renomear categoria com o nome vazio (confirmado, menor)

- **Onde:** `/products?aba=categorias`, "Mais ações para {categoria}", Renomear.
- **Passos do teste:** criar "Acessórios QA", abrir Renomear, limpar o campo "Novo nome para Acessórios QA", tocar em Salvar e procurar "Informe o nome da categoria.".
- **Observado:** nada muda na tela: sem mensagem, só o contador "0/100 caracteres". O controle prova que a criação com o nome vazio mostra a frase.
- **Causa:** `RenameForm.handleSubmit` (`apps/web/src/catalog/category-list.tsx`) só chama `onSubmit` com `value.trim() !== ""` e não guarda nem mostra nada no caso vazio; o botão Salvar só desliga acima de 100 caracteres (ou com ação em curso), e o envio também exige conexão.
- **Já conhecido?** Não achei em `ux-pendencias.md`. O DESIGN.md (§ Categorias) promete "Informe o nome da categoria." para o campo "Nova categoria"; para Renomear diz só que o campo abre na linha com Salvar e Cancelar. É lacuna do desenho, não decisão.
- **Decisão pendente:** mostrar a frase (como na criação) ou desligar Salvar com o campo vazio. É de UX e fica para a correção.

### 2 e 3. Minha conta e Sair fora do menu (desenhado)

- **Observado pelo explorador:** `/conta` cai no Início, o menu não lista Minha conta nem Aparelhos nem Sair, e `/assinatura` e `/aparelhos` dão 404.
- **Teste e controle:** `menuitem "Minha conta"` não existe no menu, e o controle mostra o Início em `/conta` e "Ajuda e contato" no menu.
- **Por que não é bug:** Minha conta só tem as abas Senha (atrás da flag de senha, desligada até o domínio de e-mail de produção, `decisoes.md`) e Aparelhos (só com o runtime offline); sem nenhuma aba o endereço abre o Início e o item do menu não aparece (`.claude/skills/verify-polaris/features/conta.md`). "Sair" também só existe com o runtime offline ligado (DESIGN.md, § menu da conta). A pilha local do piloto liga nenhuma das duas coisas. `/assinatura` e `/aparelhos` não são endereços do app: a Assinatura é a aba de `/configuracoes?aba=assinatura`.
- **Para UX, se quiser:** nada além de a pilha do piloto ligar a senha e o runtime em uma rodada própria para ver essas telas.

## O que vazou ou poderia vazar (R4a)

- **Chave:** `E2E_ANTHROPIC_API_KEY` só no comando do e2e (`com-pilha.sh` já tira do build, do preview e do preparar), nunca impressa, gravada ou commitada. Instalação com `env -u`; o Playwright da jornada S5 e a criação do banco também rodaram com `env -u`.
- **Antes do push:** `gitleaks detect --no-git --source apps/web/e2e-agent` e varredura própria de valores (a chave inteira e os últimos 12 caracteres, o segredo do run, as senhas dos logins, os cookies): ver o corpo do PR.
- **Para a Anthropic:** a instrução, a árvore de acessibilidade e capturas de telas locais com dados fictícios (lojas `Loja bb-r4a-…`, `qa-bb-r4a-…@e2e.invalid`).

## Para a próxima rodada (R4b)

- **Profundidade:** o limite foi o teto de 3 milhões, não a ferramenta: 370 mil tokens por passo, 1 passo por área.
- **Sem cobertura:** Refazer da venda dividida, produto com 2 variantes e importação, Clientes e Estoque, Editar e Anular despesa, período do Resultado e Metas, troca de senha e Aparelhos (pedem a pilha com senha e runtime ligados) e o período sem vendas por intervalo de datas.
- **Passos curtos:** objetivos de uma tela só, com os endereços certos, em vez de uma área inteira por passo.

## Total de tokens da R4a: 2.961.800

## Rodada R4b (30/11): o que o R4a não cobriu e o que mudou de 26 a 30/11

Mesma ferramenta, pilha e regras da R4a. Partiu da branch do PR 707 (já fechado: a branch remota `piloto/e2e-bug-bash-fechamento` foi apagada, então saiu da ref `pull/707/head`, `e2c4d63f0`) com a `origin/main` em `f17cd9c5d10e0e6aeca6e7813a0dcba35b2ef080` mesclada (merge, não rebase; sem conflito). Nenhum bug foi corrigido, nada mudou no CI nem na `main`, e **o PR é rascunho, com `segurar`**. Alvo: só a pilha local do e2e-real com dados fictícios (PostgreSQL 18 descartável na porta 5446); nunca o staging, o Google ou dados reais. O Admin, a troca de senha e Aparelhos ficaram fora. Entendimento em `~/tasks/t2488.entendimento.md`.

### Resumo

- **8 sessões de explore** (Sonnet 5.5, `--agent explorador`, 1 passo cada; a Resultado usou o `cetico`), 6 áreas. **Total: 2.736.900 tokens**, 91,2% do teto de 3 milhões; os testes (só locators) custaram 0.
- **Passos: 1 por área, 2 nas áreas 1 e 6**, e não 3 em cada uma: um passo custou de 250 a 449 mil tokens (média 342 mil), então 6 × 3 passos dariam cerca de 6,2 milhões. A área 1 gastou o 2º passo porque o 1º só montou e dividiu a venda; a área 6 gastou o 2º porque o 1º não abriu as telas de aviso.
- **Achados dos exploradores: 3**, todos na área 6 (1 no 1º passo, 2 no 2º). Com teste: **3 desenhados, nenhum confirmado, nenhum que toque o servidor.** Mais 2 observações que o explorador fez sem marcar como achado, vistas como **falso positivo**.
- **19 testes** em `tests/r4b/` (mais 1 de fumaça e as sessões do setup, uma por loja `bb-r4b-achados-N`): **16 passam, 3 falham de propósito** (os 3 desenhados; os controles passam). Não é para virar spec.

### Mudanças na pilha desde a R4a

- **Lojas desta rodada:** `bb-r4b-venda`, `-catalogo`, `-clientes`, `-despesas`, `-inicio`, `-avisos` (uma por sessão de explore, semeadura padrão; a `-venda` serviu aos 2 passos da área 1 e a `-avisos` aos 2 da área 6) e `bb-r4b-achados-1` a `-8` (uma por teste que muda dados). Um teste que muda dados não roda duas vezes na mesma loja: a importação na `-2` deixou os produtos e o segundo `run` já via "0 vão entrar" (o teste ficou na `-7`).
- **Sem mudança de código da pilha:** `pilha/preparar.ts`, `com-pilha.sh` e a config seguem os da R4a. Entrou só `fixtures/produtos-r4b.csv` (3 linhas fictícias) e `tests/r4b/`.
- **A máquina estava com carga de 60 a 97 em 2 núcleos** durante a prova final: 3 testes passaram no limite de 5 s do `expect` nas execuções leves e estouraram na pesada. Ganharam `timeout` de 20 s no sinal que esperam (não é espera cega). A importação leva 7 s por linha, então espera até 40 s o "Importamos 2 produtos".

### Por área

| Área | Loja | Passos | Ações / chamadas | Tokens (cache) | Tempo do explore | Achados do explorador |
|---|---|---|---|---|---|---|
| 1. Fluxo da venda dividida | `bb-r4b-venda` | 2 (326,4 mil + 326,8 mil) | 16 + 16 ações, 18 + 18 chamadas | 653,2 mil (81% e 86%) | 1 min 15 s + 1 min 10 s | 0 |
| 2. Catálogo | `bb-r4b-catalogo` | 1 | 16 ações, 18 chamadas | 336,3 mil (77%) | 1 min 16 s | 0 |
| 3. Clientes e Estoque | `bb-r4b-clientes` | 1 | 16 ações, 18 chamadas | 409,5 mil (86%) | 1 min 3 s | 0 |
| 4. Despesas | `bb-r4b-despesas` | 1 | 17 ações, 16 chamadas | 295,5 mil (85%) | 58 s | 0 |
| 5. Início, Resultado e Metas | `bb-r4b-inicio` | 1 (`cetico`) | 14 ações, 18 chamadas | 448,6 mil (72%) | 1 min 53 s | 0 |
| 6. Avisos e shell | `bb-r4b-avisos` | 2 (344,2 mil + 249,6 mil) | 13 + 9 ações, 16 + 12 chamadas | 593,8 mil (68% e 75%) | 1 min 58 s + 1 min 17 s | 3 |
| **Total** | | 8 passos | | **2.736,9 mil** | 11 min | 3 |

Cada execução da pilha (build, preview, setup e explore) levou de 1,5 a 2,5 minutos, e a prova final dos 19 testes, 4 min 47 s mais a repetição de 3 arquivos que estouraram com a carga.

### O que cada sessão cobriu e o que ficou de fora

- **Fluxo da venda dividida:** montou Camiseta básica e Boné aba curva (R$ 84,90), dividiu em Pix e Dinheiro e testou 0, 10,50 ("Fechou") e 100 ("Passou R$ 15,10"); no 2º passo deixou a venda pronta (Pix R$ 40,00 e Dinheiro R$ 22,40, as duas "Sem perfil de pagamento") mas o limite de 16 ações veio antes de "Confirmar venda". **Cobertos por teste:** a venda dividida confirma e baixa o estoque da Camiseta (de 18 para 17, `venda-dividida-estoque.e2e.ts`); a R4a já provara o Histórico, o Detalhe com 2 partes e o cancelamento. **Ficou de fora:** valor vazio e com vírgula nas partes, troca de método, filtro de Pagamento do Histórico, calendário do período. **Refazer e S5 (sem internet)** não cabem na pilha: o motor do e2e não corta a rede, e o runtime offline e o plano Pro estão desligados; segue só a jornada real `e2e-real/jornadas/venda-dividida-sem-conexao.e2e.ts`, que não rodei nesta rodada (a R4a a rodou: 2 passam).
  - **Estoque 18 e 27 em Vender** (o explorador esperava 20 e 30): é a semeadura, que já vendeu 2 camisetas e 3 meias. Falso positivo.
- **Catálogo:** criou "Tênis corrida" com preço de tabela R$ 199,90 e as variantes 38 e 40, viu o preço herdado no diálogo e salvou R$ 189,90 na 40; sem achado. **Coberto por teste:** a planilha de 3 linhas (1 com nome de produto da loja, 1 sem preço) mostra "2 vão entrar" e "1 já existe (fica como está)", importa as 2 e elas chegam ao Estoque com 4 e 3 (`catalogo-importacao.e2e.ts`). **Ficou de fora:** o preço herdado das variantes em Vender (as variantes novas aparecem "Sem saldo" e não entram na venda), **fotos** (envio de imagem) e editar/arquivar a variante. A linha sem preço entrar na importação é como a prévia a conta; não conferi no desenho se o preço é opcional.
- **Clientes e Estoque:** só Clientes (dois cadastros de "Ana Souza", busca, edição do telefone); não chegou ao Estoque. **Coberto por teste:** dois clientes com o mesmo nome, telefones diferentes, mostram os dois telefones na lista (`clientes-mesmo-nome.e2e.ts`) e a busca "zzz" diz "Nenhum cliente…". **Ficou de fora:** busca e filtro de sem saldo no Estoque, **Contar** e ajuste (a R4a e a t886 já cobriram Receber, Baixar e Contar).
  - **"Dois cadastros idênticos na lista, sem telefone visível":** a observação do explorador, sem marcar como achado, é falso positivo: o teste vê os dois telefones na lista.
- **Despesas:** registrou "Aluguel" R$ 800,00, editou para R$ 850,00, anulou e conferiu o total do mês; o valor 0 foi recusado ("O valor precisa ser maior que zero."). **Coberto por teste:** editar para 850, Anular, a linha sai de Ativas e entra em Anuladas, e Reativar a devolve (`despesa-anular-reativar.e2e.ts`). **Ficou de fora:** a despesa com data de amanhã (a jornada real `despesa-editar-anular.e2e.ts` cobre o resto). O explorador notou que **Anular não pede confirmação**: é o desenho, porque a anulada se desfaz por Reativar (o teste prova a volta).
- **Início, Resultado e Metas:** leu os números do Início e do Resultado, trocou o período e criou "Meta de teste" de R$ 5.000,00 (R$ 172,30, 3,4%, "Atrasada"), coerente. **Cobertos por teste:** "Mês passado" mostra "Sem vendas nem despesas em …" e a meta criada continua na região Metas depois de recarregar a aba (`resultado-mes-passado-e-meta.e2e.ts`). **Ficou de fora:** 30 dias e Este ano (a rodada 2 e a jornada real `resultado-periodo.e2e.ts` os cobrem) e a comparação linha a linha do Início com o Resultado.
- **Avisos e shell:** leu o menu lateral e o do círculo da conta (sem defeito) e abriu `/attention`, `/loja-encerrada`, `/ajuda` e `/xyz` (todas com saída para o Início). **Ficou de fora:** o destaque do item ativo em cada tela, Recolher menu, Esconder valores, o menu no celular, as telas de **Pendências com registro recusado, loja encerrada de verdade e os avisos de offline** (precisam do runtime offline, que a pilha não liga).

## Achados R4b

Todos os testes estão em `apps/web/e2e-agent/tests/r4b/`, com a tag `r4b`, só com locators. Resultado: 19 testes, **16 passam e 3 falham de propósito**. A prova é a soma de 4 execuções sobre o mesmo banco novo, porque a carga da máquina estourou 3 testes na 1ª e uma loja só serve a um teste que muda dados: a suíte inteira (13 passam, 3 de propósito e 3 por tempo), depois os 3 arquivos que estouraram (passam), depois os 2 que mudei para passar no `biome` (passam, o de clientes numa loja nova). Nenhuma execução única reúne os 19.

| # | Área | Achado | Teste | Resultado | Veredito | Toca servidor? |
|---|---|---|---|---|---|---|
| 1 | 6 | "Vale depois que o servidor confirmar." sob Confirmar venda usa a palavra "servidor" | `avisos-textos.e2e.ts` (1º) | **Falha**: `getByText(/servidor/i)` visível | **Desenhado** | Não |
| controle | 6 | A nota existe com o texto do DESIGN.md | mesmo arquivo | Passa | — | — |
| 2 | 6 | `/loja-encerrada` numa loja ativa tem o título "Loja encerrada" e o texto "Não encontramos uma loja encerrada nesta conta." | `avisos-textos.e2e.ts` (3º) | **Falha**: `heading "Loja encerrada"` visível | **Desenhado** | Não |
| 3 | 6 | `/attention` sem registro recusado diz só "O modo offline não está ativo neste aparelho." e traz o subtítulo "O que o servidor recusou…" | `avisos-textos.e2e.ts` (4º) | **Falha**: o subtítulo está visível e o aviso "Sem modo offline neste aparelho" não | **Conhecido / desenhado** (build sem o runtime) | Não |
| controle | 6 | `/xyz` tem o link "Ir para o Início" | mesmo arquivo | Passa | — | — |
| — | 1 | Venda dividida (Pix R$ 20,00 e Dinheiro R$ 29,90 de 1 camiseta) confirma e o estoque da Camiseta cai de 18 para 17 | `venda-dividida-estoque.e2e.ts` | Passa | sem achado | — |
| — | 2 | Importação da planilha de 3 linhas | `catalogo-importacao.e2e.ts` | Passa | sem achado | — |
| — | 3 | Dois clientes "Ana Souza" mostram os dois telefones na lista | `clientes-mesmo-nome.e2e.ts` | Passa | falso positivo da observação do explorador | — |
| — | 4 | Editar, Anular, Anuladas e Reativar | `despesa-anular-reativar.e2e.ts` | Passa | sem achado | — |
| — | 5 | Mês passado sem vendas e meta persistida | `resultado-mes-passado-e-meta.e2e.ts` | Passa (2) | sem achado | — |

### 1. "servidor" no texto de Vender (desenhado)

- **Onde:** `/sales`, sob "Confirmar venda" e no Resumo (`apps/web/src/sales/sale-summary-panel.tsx:446`).
- **Por que não é bug:** o DESIGN.md (§ Nova venda) escreve a frase entre aspas: "A venda vale depois que o servidor confirmar ("Vale depois que o servidor confirmar."; sem conexão, "Fica guardada aqui e vai quando a conexão voltar.")". O explorador achou o termo técnico e a frase sem sujeito.
- **Para UX, se quiser:** trocar por uma frase sem "servidor" (a do offline já fala em "conexão"). Mudança só de texto no app web, com o DESIGN.md e o teste do componente no mesmo PR.

### 2. Título "Loja encerrada" numa loja ativa (desenhado)

- **Onde:** `/loja-encerrada` sem `?loja=` e sem loja encerrada na conta; só se chega digitando o endereço (ou por um e-mail de encerramento já desfeito).
- **Por que não é bug:** o DESIGN.md (§ Loja encerrada, "Estados") prevê "nada encontrado" com "Não encontramos uma loja encerrada nesta conta." e "Voltar ao início", e `.claude/skills/verify-polaris/features/outros-enderecos.md` registra que o `h1` é "Loja encerrada" nesse estado. A página é de fora do shell, sem menu, e tem "Abrir outra loja" e a volta.
- **Para UX, se quiser:** título neutro ou redirecionar ao Início quando a conta não tem loja encerrada. Decisão de UX; só app web.

### 3. `/attention` sem o runtime offline (conhecido, de ambiente)

- **Onde:** `/attention` na pilha local.
- **Observado:** o subtítulo "O que o servidor recusou e precisa da sua decisão." e um cartão com "O modo offline não está ativo neste aparelho.", sem dizer que nada foi recusado.
- **Por que não é bug da tela:** o build da pilha não liga `VITE_OFFLINE_RUNTIME_ENABLED` (`offline/runtime/enabled.ts`), então `useOfflineRuntime()` volta nulo e a página cai no ramo `!(runtime && snapshot)` de `attention-page.tsx`. O DESIGN.md descreve outro ramo, o do runtime existente mas indisponível: título "Pendências" e o aviso "Sem modo offline neste aparelho" com um motivo. A mesma causa já valia na R4a (Minha conta e Sair fora do menu).
- **Não confirmei** se algum build de produção chega nesse ramo; se o do staging liga o runtime, o ramo não aparece. Vale uma olhada de quem conhece o build de staging.

## O que vazou ou poderia vazar (R4b)

- **Chave:** `E2E_ANTHROPIC_API_KEY` só no comando do e2e (`com-pilha.sh` já tira do build, do preview e do preparar), nunca impressa, gravada ou commitada. Instalação, criação e limpeza do banco com `env -u`.
- **Antes do push:** `gitleaks detect --no-git --source apps/web/e2e-agent` e varredura própria de valores (a chave inteira e os últimos 12 caracteres, o segredo do run, as senhas dos logins, os cookies): ver o corpo do PR.
- **Para a Anthropic:** a instrução, a árvore de acessibilidade e capturas de telas locais com dados fictícios (lojas `Loja bb-r4b-…`, `qa-bb-r4b-…@e2e.invalid`). O `.e2e/` fica fora do git.

## Para a próxima rodada

- **Profundidade:** o limite foi o teto de 3 milhões, não a ferramenta: 342 mil tokens por passo, 1 passo por área.
- **Sem cobertura:** Refazer da venda dividida, S5, Pendências com registro recusado, loja encerrada de verdade e os avisos de offline (pedem a pilha com o runtime offline e o plano Pro ligados e um motor que corte a rede), fotos do produto, Estoque (busca, filtro, Contar), despesa com data futura, o menu no celular.
- **Passos curtos:** o explore pára em 16 ações; objetivos de uma tela só rendem mais que uma área inteira por passo.

## Total de tokens da R4b: 2.736.900
