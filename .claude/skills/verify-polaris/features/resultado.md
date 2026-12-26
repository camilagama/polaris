# Resultado

Resultado (`/dashboard`) é a estimativa do período com as vendas confirmadas e as despesas (não é lucro líquido nem dinheiro recebido), em duas abas: Resumo e Metas (`/dashboard?aba=metas`). As despesas são o destino [Despesas](despesas.md); o Resultado leva a elas pelo link "Ver despesas", sob a linha "(−) Despesas do período (sem venda)" de "Como chegamos a este resultado".

## Sub-features

- `resultado-periodo` aba Resumo: `button "Período: 01/10 a 31/10, editar"` (o seletor do projeto, igual no celular e no desktop; o botão abre um painel `dialog "Período"` com o `group "Atalhos do período"` ("Este mês", "Mês passado", "Últimos 30 dias", "Este ano"), o calendário e, sob ele, a linha do rodapé (sem "Limpar" no Resultado) com a frase "Início 10/10. Escolha o último dia." depois do primeiro toque, para o intervalo livre, escolhido em dois toques ou pelo teclado, até 366 dias (sem campo de data digitada; o painel mede o mesmo em todos os momentos); um atalho aplica e fecha o painel; acima de 62 dias o gráfico e a tabela invisível agrupam por mês), "Atualizar", "Qualidade dos dados" e as regiões "Resultado estimado", "Vendas em <mês>", "Ticket médio", "Margem". A partir de 1280 px as quatro regiões são colunas de uma faixa só (`[data-kpi-row]`); abaixo, cartões.
- `resultado-atualizar` aba Resumo: uma linha de controle, o período à esquerda e à direita o botão `button "Atualizar"` (só o ícone abaixo de 760 px), que lê de novo; o horário da leitura é o texto de apoio "Atualizado às 09:00" (hora da loja) ao lado do título "Resultado" (`status`, só com números do servidor); a leitura em curso e a cópia sem conexão ("Último resultado confirmado: dd/mm/aaaa HH:mm", sem o horário ao lado do título) vêm numa linha abaixo (`#dashboard-updated`), que só existe com texto.
- `resultado-vazio` período sem venda nem despesa: "Sem vendas nem despesas em <período>." com os links "Nova venda" (leva a `/sales`) e, só com `expense:create`, "Nova despesa" (leva a `/expenses`); loja `vazia`.
- `resultado-link-despesas` o link "Ver despesas", sob a linha "(−) Despesas do período (sem venda)" da cadeia "Como chegamos a este resultado" (só com `expense:create`), leva a `/expenses`; com o período em tela dentro de um mês diferente do corrente ("Mês passado"), a `/expenses?mes=AAAA-MM`.
- `metas` aba Metas: `region "Metas"`, "Nova meta"; vazio: "Nenhuma meta ainda." com a linha de apoio, sem botão (o "Nova meta" único fica na linha do título "Resultado", ao lado de "Atualizar metas", fora da `region "Metas"`, sempre).

## How to get to it (user POV)

- Desktop: link `Resultado` do menu "Principal" (grupo "Financeiro", com Despesas).
- Celular: "Mais" e o link `Resultado`.
- Início: o cartão "Resultado estimado" inteiro (o link dentro da região) e "Definir meta" (`/dashboard?meta=nova`; `/dashboard?meta=lista` também abre Metas).
- Período no endereço: `/dashboard?periodo=este-mes|mes-passado|30-dias|este-ano` ou `/dashboard?de=2026-10-01&ate=2026-10-14` abre o Resultado nesse período (o padrão, Este mês, não escreve nada; inválido abre o padrão e o endereço se corrige; a aba Metas guarda o período, mas só o Resultado o lê).
- Abas: `tablist "Resultado e metas"`; a primeira, "Resumo", em `/dashboard?aba=resultado` (o endereço não mudou), é o mesmo que `/dashboard`. `/dashboard?aba=despesas` não é aba: abre a tela [Despesas](despesas.md).

## Driving it with verify.sh (Playwright)

Preconditions:

- Doctor OK. `VERIFY_LOJA=vendas` para ver números; `vazia` para os vazios.
- Provado: `drives/receitas.verify.ts --grep resultado-periodo` e `--grep metas` (loja `vendas`; 360 claro e 1280 claro).

- **Abrir.** `await page.goto("/dashboard")`. `getByRole("heading", { level: 1, name: "Resultado" })`; na loja `vendas`, `region "Qualidade dos dados"` diz "Estimativa incompleta" (vendas sem taxa conhecida, nenhuma despesa). Drive `resultado-periodo`: `getByRole("tab", { name: "Resumo", selected: true })`, `region "Resultado estimado"`, depois `getByRole("button", { name: /^Período: .+, editar$/ }).click()` e, no `dialog "Período"`, `getByRole("group", { name: "Atalhos do período" }).getByRole("button", { exact: true, name: "Últimos 30 dias" }).click()` (igual no celular e no desktop). O cartão "Vendas em outubro" dá lugar à `region "Vendas líquidas"`, que é o sinal de que o período novo foi lido. Só lê; roda sempre.
- **Metas.** Cada meta em andamento, depois do 1º dia do período, tem o traço do esperado até hoje sobre a barra (`[data-slot=progress-marker]`) e a palavra "Adiantada", "No ritmo" ou "Atrasada" sob ela (`[data-pace]`, vazia quando não há palavra); o `aria-valuetext` da barra termina com "… Atrasada: o esperado até hoje era 67%.". `getByRole("tab", { name: "Metas" })` ou `/dashboard?aba=metas`; `getByRole("region", { exact: true, name: "Metas" })` e o botão "Nova meta", que está na linha do título e não dentro da região (`apps/web/e2e/goals.e2e.ts`). Drive `metas`: sem meta ("Nenhuma meta ainda"), `getByRole("button", { name: "Nova meta" })`, no `dialog "Nova meta"` `getByLabel("Nome")` "Meta verify" e `getByLabel("Valor da meta")` "50.000,00" (acima das vendas do mês: uma meta que já bateu o valor fecha na hora, vira "Concluída" e não se edita), `getByRole("button", { name: "Criar meta" })` e o texto "Meta criada.". Depois edita: `getByRole("button", { name: /^Editar meta / })`, o `dialog` de edição (o mesmo da "Nova meta"), nele `getByLabel("Valor da meta")` com um valor novo (de R$ 50.000 a R$ 58.999, um a cada execução), "Salvar alterações" e "Meta atualizada."; a região mostra "R$ <valor novo>,00". Idempotente: o Free tem 1 meta em andamento, então com uma meta de execução anterior o drive só edita; sem ela, cria e edita. Segundo jeito: `$V sql "SELECT g.status, g.target::text FROM goals g JOIN organizations o ON o.id = g.organization_id WHERE o.name LIKE 'qa-verify-vendas%'"`.
- **Aviso de estimativa.** Na aba Resumo, a `region "Qualidade dos dados"` vem logo abaixo dos cartões: uma frase ("Estimativa incompleta: N itens sem custo e M vendas sem taxa.") e o botão "Ver o que falta", que abre a lista. Com item sem custo, conexão e números do servidor (não a cópia do aparelho), o painel aberto traz ainda "Custo informado agora vale só para as próximas vendas." e o `link "Ver estoque sem custo"`, que leva a [Estoque](estoque.md) em `/inventory?filtro=sem-custo` sem recarregar; `context.setOffline(true)` com a tela aberta tira os dois. Os chips dizem a base à vista ("vs. setembro", ou "vs. 27/10 a 30/10" num período que não é mês).
- **Prova.** `$V snap "/dashboard" --project desktop-claro` para o estado; uma despesa nova (tela [Despesas](despesas.md)) se prova abrindo o Resultado de novo. Capturas do drive: `resultado-mes`, `resultado-30-dias`, `meta-preenchida`, `meta-criada`, `meta-editando`, `meta-editada`.

## Gotchas

- A aba Metas carrega depois do shell: um drive que lê "Nova meta" antes do fim do carregamento acha o botão com a lista ainda vazia e tenta criar uma segunda meta; espere "Nenhuma meta ainda" ou o botão "Editar meta …".
- O Free permite 1 meta em andamento: a segunda dá "Seu plano chegou ao limite de metas em andamento. Nada foi criado."
- Os nomes das regiões levam o mês corrente ("Vendas em outubro").
