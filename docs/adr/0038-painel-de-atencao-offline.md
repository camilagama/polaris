---
status: accepted
---

# Painel de atenção: o que o servidor recusou, dito com clareza e sem "forçar"

## Contexto

Os PR54 a PR57 enfileiram cliente, produto, estoque e venda offline e deixam o servidor recusar o que não cabe. Uma recusa não é um erro técnico: é um fato sobre os dados do servidor (o estoque que o aparelho não conhecia, o SKU que outro aparelho cadastrou primeiro, um acesso que mudou). O PR58 do plano pede o painel das operações que precisam de atenção, para os casos de estoque insuficiente, conflito de versão, mudança de direito, acesso revogado e conflito de SKU, e proíbe o botão genérico de "forçar sincronização".

## Decisão

- **O modelo é puro e testável** (`offline/attention.ts`): `buildAttention` transforma o snapshot do outbox em itens, um por comando recusado, cada um com a causa (`insufficient_stock`, `version_conflict`, `sku_conflict`, `id_conflict`, `unavailable`, `sale_too_old`, `entitlement_changed`, `session_changed`, `authorization_revoked`, `wrong_clock`, `other`), o código do servidor, um título que identifica a operação (cliente, produto, venda de N itens, entrada/baixa/contagem), uma explicação em português do que aconteceu e do que fazer, se o item está parando a fila, e as ações permitidas. `waitingBehind` conta o que espera atrás de uma recusa (e é zero quando nada foi recusado).
- **Só as ações honestas para cada causa.** Nada aplica uma operação recusada, então não existe "forçar":
  - `resubmit` (reenviar como comando novo, ADR 0037) só para uma venda cuja causa pode ter sido corrigida (estoque insuficiente, produto indisponível);
  - `discard` para o que precisa ser refeito com dados atuais (baixa maior que o saldo, contagem obsoleta, SKU em uso, ID colidido, venda mais antiga que a janela);
  - `open_subscription` (link para a Assinatura) mais `retry` para mudança de direito, sem descartar (quando a aba Assinatura não existe para a pessoa, com a cobrança self-service desligada (ADR 0104) ou sem o papel que a vê, o cartão traz só `retry` e manda regularizar o plano com o suporte (com o endereço de `lib/support-contact`), pela opção `subscriptionAvailable` de `buildAttention`): o que está na fila é enviado quando o plano for regularizado, nada se perde; e `sign_in_again` ("Sair e entrar de novo", pelo logout que protege a fila) mais `discard` para acesso revogado, porque se o acesso não voltar o registro nunca poderá ser enviado;
  - `discard` sozinho (na venda, `redo_sale` antes dele, [ADR 0043](0043-runtime-offline-no-app.md)) para `wrong_clock`, a recusa pela data e hora do aparelho (`invalid_creation_time`), sem `sign_in_again`: entrar de novo não acerta o relógio.
- **Sem saída no painel para `session_changed` quando a conta dona não volta.** O item só oferece `sign_in_again` e `retry`, nunca `discard`: o comando é de outra conta, e quem está no aparelho agora não pode apagar o trabalho dela. Se essa conta não voltar ao aparelho (pessoa que saiu, conta removida), o comando fica na fila sem opção de descartar, e, se for a cabeça da fila, o que veio depois dele também espera. O painel não resolve isso, e o descarte explícito do logout não ajuda: ele atua nos espaços locais da conta que está logada (um por usuário e organização), não nos da conta dona. O servidor não gravou nada, então não há o que corrigir lá. O suporte pode orientar a pessoa a entrar com a conta que criou o comando; se ela não existir mais, o último recurso é limpar os dados do site no navegador do aparelho, que apaga o outbox de todas as contas nele, inclusive o que ainda não foi enviado. Antes disso, o suporte confere com a organização o que estava pendente.
- **Descartar é uma ação de duas etapas** na interface: o primeiro clique mostra o que será perdido (a venda e os itens dela, o produto e o estoque de abertura, etc.) e o segundo confirma. A execução passa pelo módulo dono de cada comando, que remove o comando e as linhas locais e se recusa quando uma operação posterior depende dele ou quando o comando está em envio. Por isso `discardPendingCustomer` passou a existir (o PR54 não tinha o descarte do cliente).
- **O painel é só apresentação** (`attention-panel.tsx`): recebe o resumo e os tratadores, não guarda dados e desabilita os botões do item em resolução. O erro de uma tentativa aparece dentro do cartão do item tocado, e o que o "Sair e entrar de novo" tem a dizer (a falha, o trabalho que o logout perderia) entra abaixo da lista, pelo mesmo logout protegido do menu. Os testes renderizam o HTML (sem DOM) e verificam que cada item mostra só as suas ações, que não há nenhum controle que force a sincronização e que a ausência de recusas é dita com clareza.
- **Prova em navegador real.** O laboratório `/offline-attention-lab` (só no modo offline-poc) monta o painel sobre o outbox real em IndexedDB com comandos sintéticos recusados; o gate de navegador (Chromium desktop e Pixel 5 emulado) cobre: a venda recusada aparece, bloqueia a fila e sobrevive a recarregar; reenviar a troca por um comando novo; descartar pede confirmação, diz o que se perde e remove; uma mudança de direito leva à Assinatura por um link, sem descartar; e o acesso revogado oferece "Sair e entrar de novo" em vez de "Reenviar".

## Consequências

- Quando a interface offline for montada no app, ela passa o `Outbox` e o `LocalWriter` ao painel e liga `open_subscription` à aba Assinatura e `sign_in_again` ao logout protegido; nada no modelo muda.
- Uma recusa sem código conhecido cai em `other` (descartar), nunca em uma ação que aplique algo.
- A resolução de um conflito de SKU é refazer o cadastro com outro SKU: o painel descreve, mas a edição guiada do SKU fica para quando houver tela de cadastro offline.

## Alternativas rejeitadas

- **Botão "Forçar sincronização":** proibido pelo plano; esconde a causa e não faria o servidor aceitar o que recusou.
- **Reenviar qualquer comando recusado:** o servidor repetiria a recusa gravada para o mesmo `commandId`; só a venda, que tem sentido de negócio em ser reenviada depois de corrigir a causa, é reenviada (como comando novo).
- **Descartar sem confirmação:** o descarte apaga trabalho que a pessoa já fez no balcão.
