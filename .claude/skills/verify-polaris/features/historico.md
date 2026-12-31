# Histórico e detalhe da venda

O Histórico (`/sales/history`) lista as vendas da loja com filtros por período, situação e cliente. Cada venda abre o detalhe (`/sales/detail?saleId=<id>`), onde se registra devolução, cancela a venda ou troca o cliente; a venda confirmada em si nunca muda.

## Sub-features

- `historico-lista` a lista `list "Vendas"` (`"Vendas do período"` só com o período escolhido), cada venda um link com o cliente como título, os selos ao lado dele, uma linha de apoio com data, hora, método e itens, e o total; a contagem do cabeçalho diz "N vendas, M canceladas".
- `historico-vazio` loja sem venda e sem filtro: só o `EmptyState` (sem moldura, sem o título "Vendas" e sem total), com "Nenhuma venda ainda.", o apoio "Registre a primeira venda para vê-la aqui." e o link "Registrar uma venda"; a busca e o filtro ficam acima
- `historico-filtros` o `search "Filtrar vendas"` com o botão "Filtrar"; sem resultado: "Nenhuma venda encontrada com estes filtros." e o botão "Limpar filtros". Vindo de "Ver compras" ([Clientes](clientes.md)), a pílula "Cliente: <nome>" filtra pelo cliente em si, não pelo pedaço do nome; editá-la ("Pronto", mesmo sem mudar o texto) volta à busca por nome
- `historico-total-periodo` com o período escolhido sozinho (as duas pontas, sem Situação, Cliente nem busca, com conexão, até 366 dias) o rodapé da lista é "Vendas líquidas do período" (o `netSales` do Resultado, com o (i) "Sobre Vendas líquidas do período"); em qualquer outro caso é "Total na tela". Sem conexão ou com a leitura falha, "Total na tela" com a frase calma na linha de nota. Com "Produto vendido" preenchido, com conexão e venda confirmada na lista, a linha de nota diz "O total soma a venda inteira, com os outros itens.".
- `historico-detalhe` o detalhe com as regiões "Venda" (com a linha "Cliente: …") e "Itens", e o botão "Ações" na linha do título (menu com as ações da venda).
- `historico-linha-do-tempo` no detalhe, o `region "Linha do tempo"` (lista de eventos, do mais novo ao mais velho) só existe com 2 eventos ou mais: uma devolução, o cancelamento ou "Confirmada no Polaris" (venda com dia retroativo, confirmada 60 s ou mais depois). Venda feita agora e sem devolução não tem a seção.
- `venda-devolver` devolução parcial, com o que volta ao estoque.
- `venda-cancelar` cancelamento inteiro (o estoque volta).
- `venda-cliente` associar, trocar ou remover o cliente da venda.

## How to get to it (user POV)

- Desktop: link `Histórico` do menu "Principal".
- Celular: link `Histórico` da barra "Destinos".
- Detalhe: um item da lista do Histórico. O endereço é `/sales/detail?saleId=<id>`; sem `saleId` válido a tela diz que falta a venda e leva de volta ao Histórico.

## Driving it with verify.sh (Playwright)

Preconditions:

- Doctor OK, `$V seed vendas`, `VERIFY_LOJA=vendas`.
- Provado: `drives/receitas.verify.ts --grep historico-detalhe`, `--grep venda-devolver` e `--grep venda-cancelar` (os dois últimos criam a venda que desfazem).

- **Lista.** `await page.goto("/sales/history")`. `getByRole("heading", { level: 1, name: "Histórico de vendas" })`; `getByRole("list", { name: "Vendas" })` tem os 8 links semeados, com o selo "Retroativa" nas de dias anteriores; "Confirmada" não tem selo na lista e só aparece no nome acessível do link.
- **Abrir o detalhe.** `getByRole("list", { name: "Vendas" }).getByRole("link").first().click()`. Aparece `getByRole("heading", { level: 1, name: "Detalhe da venda" })` e `getByRole("region", { name: "Itens" })`.
- **Devolução.** `getByRole("button", { exact: true, name: "Ações" }).click()` e `getByRole("menuitem", { name: "Registrar devolução" }).click()`; no `dialog "Registrar devolução"`: `getByLabel(/^Devolver agora: /).first().fill("1")` e `getByLabel(/^Volta ao estoque: /).first().fill("1")`, depois "Revisar devolução" e "Confirmar devolução". Aparece o texto `/^Devolução registrada: /`, e a região "Devoluções" lista "Caneca esmaltada: devolvidas 1 · voltaram ao estoque 1".
- **Devolver a mais.** Quantidade acima do vendido: o painel mostra um `alert` com o limite, "Informe de 1 a <o que resta>, sem vírgula." ("Informe de 1 a 3, sem vírgula." no e2e-real, `apps/web/e2e-real/jornadas/devolucao.e2e.ts`); quando resta 1, o texto é outro ("Só resta 1…").
- **Cancelar.** "Ações", `menuitem "Cancelar venda"` (o último, separado), no `dialog "Cancelar venda"`: "Revisar cancelamento" e "Confirmar cancelamento" (motivo opcional no combobox "Motivo Opcional"). Provado em `venda-cancelar`: o drive confirma uma venda sua (1 Vela aromática a R$ 45,00, em Vender), confere no Estoque que o saldo da Vela caiu 1, abre essa venda (a primeira da lista, a última registrada), cancela e confere no Estoque que o saldo voltou ao de antes. Como cria a própria venda e a desfaz, o saldo da Vela fica como estava e o drive roda de novo sem semear. Aparece o `status` "Venda cancelada. O estoque foi devolvido item a item (1 item). No Resultado, o valor sai na data da venda, não na de hoje.", e o detalhe passa a dizer "Cancelada" com o `note` "Venda cancelada". Segundo jeito: `$V sql "SELECT count(*) FROM sale_cancellations c JOIN organizations o ON o.id = c.organization_id WHERE o.name LIKE 'qa-verify-vendas%'"` sobe 1 por execução.
- **Cliente da venda.** A linha "Cliente: …" no comprovante (`[data-sale-customer]`) e, no menu "Ações", os itens "Associar cliente" ou "Trocar cliente" e "Remover cliente", que abrem o diálogo do mesmo nome (`apps/web/e2e-pwa/sale-detail-operations.e2e.ts`). Em "Associar" e "Trocar", `combobox "Cliente"` é um campo de busca (exemplo "Nome, telefone ou e-mail"): clique ou digite e escolha a `option` "<nome> <telefone ou e-mail>"; sem resultado, "Nenhum cliente com “<texto>”.". Abaixo do campo, `button "Novo cliente"` abre sobre o diálogo o formulário "Novo cliente" ("Cadastrar cliente", "Cancelar"; "Já existe cliente parecido" com "Usar existente" e "Criar mesmo assim"); salvo, o diálogo da escolha diz "Cliente “<nome>” cadastrado." e ainda falta tocar em "Associar cliente". Com a lista de sugestões aberta esse botão fica coberto: toque no título do diálogo (`[data-slot="dialog-title"]`) antes; sem resultado, a própria lista traz outro `button "Novo cliente"` embaixo da frase (Tab a partir do campo). Sem cliente para escolher: "Você ainda não tem cliente ativo." ou "Nenhum outro cliente ativo para escolher.". Sem conexão os itens ficam desligados com "Precisa de conexão"; sem nenhum item que valha (venda cancelada sem leitura do cliente), o botão não aparece.
- **Filtros.** O botão "Período" é o primeiro controle do `search "Filtrar vendas"`, na mesma linha de "Filtrar" (`search[aria-label="Filtrar vendas"] button[aria-label^="Período"]`); "Filtrar" abre o menu "Filtrar por"; atalhos do período (`group "Atalhos do período"`, "7 dias"), a situação ("Confirmadas", "Canceladas"), "Limpar tudo"; no celular o filtro abre num Dialog com "Aplicar" (`apps/web/e2e/history-period.e2e.ts`).
- **Efeito colateral.** Depois da devolução com volta ao estoque, o saldo da variante sobe no [Estoque](estoque.md).
- **Prova.** `evidence.shot("devolucao-revisar", …)` e `evidence.shot("devolucao-registrada", …)`; no cancelamento, `venda-cancelar-estoque-baixou`, `venda-cancelar-revisar`, `venda-cancelada` e `venda-cancelar-estoque-voltou`.

## Gotchas

- O primeiro link da lista da loja `vendas` recém-semeada é a venda de 6 dias atrás (2 Canecas): ela foi a última registrada. O drive `venda-devolver` não usa essa: confirma uma venda sua (2 Canecas a R$ 35,00, em Vender), abre a primeira da lista, que é ela, e devolve 1; por isso roda de novo sem semear, também depois de `venda-cancelar`, e a que ele abre nunca está cancelada nem já devolvida. O que ele consome é saldo: 2 Canecas vendidas e 1 devolvida, líquido -1 por execução (ver o limite em [Estoque](estoque.md)). Quem abre "a primeira da lista" à mão pode cair numa venda cancelada ou com devolução: confira a situação antes.
- Venda com devolução não se cancela por inteiro: o item "Cancelar venda" do menu Ações fica desligado, com "A venda já tem devoluções" na linha de apoio dele (não há aviso solto na página).
- O detalhe só funciona com conexão (é uma tela só do servidor).
- `/sales/customer` não existe: abre a página 404 do shell (ver [outros endereços](outros-enderecos.md)).
