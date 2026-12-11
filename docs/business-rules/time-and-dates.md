# Tempo e datas

Este arquivo é o **único lugar** onde vivem a janela retroativa, a tolerância de futuro e a definição das datas da venda. Outros documentos apenas linkam para cá. A razão das escolhas está no [ADR 0021](../adr/0021-datas-da-venda-e-janela-retroativa.md); o modelo de dados, em [sales-data-model.md](../architecture/sales-data-model.md).

## Fuso e instantes

- Cada organização tem um timezone IANA próprio, confirmado durante o onboarding e validado pelo servidor.
- Instantes técnicos usam UTC e são guardados em colunas com fuso (`timestamptz`) ([ADR 0024](../adr/0024-colunas-de-instante-timestamptz.md)). Datas de negócio são interpretadas no timezone da organização e guardadas como data de calendário.

## Datas da venda

- **Momento comercial (`occurred_at`):** o instante em que a venda aconteceu, informado pelo operador e editável.
- **Data comercial (`occurred_on`):** a data de `occurred_at` no calendário da organização, calculada pelo servidor. É a data dos movimentos de estoque da venda.
- **Evidência local (`recorded_at`):** o horário do dispositivo ao criar a venda. Opcional, é só evidência e não decide nenhuma regra.
- **Confirmação (`confirmed_at`):** o relógio do servidor no momento da confirmação, nunca informado pelo cliente. O relógio do servidor é a autoridade da confirmação.

## Janela retroativa e futuro

- **Retroativo:** o `owner`, único papel da V1, pode registrar venda de até **30 dias de calendário** atrás, contados no timezone da organização. A mesma data local de 30 dias atrás ainda vale; a data local anterior é recusada com o motivo `sale_occurred_too_old`. Papel desconhecido recebe 0 dias (falha fechada).
- **Futuro:** o servidor recusa `occurred_at` mais de **5 minutos** à frente do seu relógio (`sale_occurred_in_future`). A tolerância cobre a diferença de relógio do dispositivo.
- **Replay antes da janela:** repetir um comando já confirmado é respondido antes da checagem da janela; o replay nunca é recusado por a venda ter saído da janela.
- **Quem decide:** o limite retroativo é decidido só pelo servidor. O navegador pode validar o formato e o futuro com o relógio do dispositivo, mas não decide o retroativo.
- **Lease e janela:** o lease offline dura até 72 horas, e a janela de 30 dias da venda é medida contra a hora em que o servidor confirma a venda. Uma venda criada dentro do lease que chega depois da janela é recusada com `sale_occurred_too_old`, e a pessoa decide o que fazer com ela. A janela de validade do lease não é checada na assinatura nem no grant: o instante de criação do comando precisa estar em `[iat, exp]` do lease, com 5 minutos de tolerância, e não pode estar no futuro do relógio do servidor ([ADR 0033](../adr/0033-protocolo-sync-push.md)). Um aparelho offline por mais tempo que a janela precisa de decisão explícita da pessoa, descartar ou registrar de outra forma ([ADR 0037](../adr/0037-venda-offline.md)).

## Outras datas de negócio

- O recebimento, a baixa e a contagem de estoque informam uma data de ocorrência como data de calendário da organização. Uma data depois do "hoje" da organização, calculado no timezone dela, é recusada: a escrita do movimento lança `InventoryOccurredInFutureError` (erro do domínio, código `inventory_occurred_in_future`) e o sync responde ao aparelho com a recusa `inventory_date_in_future`. A data de hoje vale, e não há limite inferior além de ser uma data de calendário válida.
- A data do movimento de cancelamento é a data do momento do cancelamento no fuso da organização, e a da devolução segue a mesma regra.
- A venda retroativa é registrada na data comercial, mas usa o custo médio e o estoque vigentes na confirmação, não os da data comercial ([vendas](sales.md), [estoque](inventory.md)).
