---
status: accepted
---

# Sair com operações pendentes: enviar primeiro, descartar só de propósito, apagar depois

## Contexto

A fila de comandos do aparelho é a única cópia do trabalho que o servidor ainda não viu. Sair da conta (ou trocar de usuário no mesmo navegador) apaga os dados locais do usuário (ADR 0015), então uma saída descuidada perderia vendas feitas no balcão. O PR59 do plano pede: com pendências, tentar sincronizar ou pedir descarte explícito; depois da saída, apagar os dados locais do tenant.

## Decisão

- **Quatro passos, nessa ordem, por organização no aparelho** (`attemptLogout`, `offline/logout-guard.ts`): (1) fila vazia: apagar os dados locais e liberar a saída; (2) fila com comandos: tentar enviar primeiro; se esvaziar, apagar e liberar; (3) caso contrário, a saída é **bloqueada** (`blocked`), com a razão (`offline`, `refused`, `still_pending`), as contagens (inclusive os comandos `sending`, cuja resposta é desconhecida) e o resumo de atenção (ADR 0038) das recusas; (4) nada é apagado em nenhuma organização enquanto qualquer uma ainda tiver trabalho: a pessoa decide antes.
- **`blocked: offline` só depois da tentativa real.** O passo (2) sempre tenta o envio de verdade, qualquer que seja o estado de conexão do app (emenda do ADR 0043); só sem rede no navegador (`navigator.onLine=false`) ele não sai, e só um envio que ficou sem resposta do Worker bloqueia como `offline`; um envio que o Worker respondeu sem esvaziar a fila é `still_pending` ou `refused`. Uma linha cujo envio não começou também leva a razão `offline`, sem tentativa. Em toda linha com `unsent` (abaixo), o texto vem de `unsent`, qualquer que seja a razão.
- **Não dá para enviar daqui** (29/12/2026). O painel só promete o envio da loja da tela. A linha de outra loja, ou de qualquer loja quando não há loja na tela, diz que daqui não dá para enviar (`unsent: other_store`), sem falar em conexão. Se a loja da tela não terminou de abrir e o navegador tem rede, o envio nem começa (`unsent: not_started`) e a linha pede para recarregar. Nos dois casos nada foi tentado. Sem fila da loja da tela, não há "Tentar enviar novamente" e "Ficar conectado" é o principal.
- **Recarregar não resolve** (29/12/2026). Há dois casos em que o app já sabe por que a fila não sai e não manda recarregar. Loja encerrada (`closed`, ou `closed_see` quando há conexão e a pessoa não está no painel da loja encerrada, com o link para ele): a da tela ou outra, pelo que o runtime ouviu do servidor ou pela lista de lojas encerradas do aparelho, menos a que a lista de ativas traz de volta (fora do painel da loja encerrada, que relê só as encerradas). Plano sem uso sem conexão (`plan`, ou `plan_manager` com o link da Assinatura para quem passa em `canManageBilling`): só a loja da tela, quando o envio não começa com rede; sem rede a linha segue dizendo que não há conexão. Nenhum pedido novo ao servidor. Uma linha dessas não conta como enviável: não traz "Tentar enviar novamente" nem "Ver Pendências". Descartar continua disponível.
- **Descartar é sempre uma escolha explícita.** `discardAndLogout` exige a confirmação como argumento (`confirmed: true`) e informa quantas operações foram descartadas. Não existe "sair assim mesmo" para a fila e não há caminho que descarte por omissão. A janela de diálogo (`LogoutDialog`) tem até quatro saídas: tentar enviar de novo (só com fila da loja da tela), ver Pendências (só quando o servidor recusou algo dessa loja), ficar conectado e "Descartar e sair…", que é de duas etapas e diz quanto será perdido e, se houver comandos já enviados, que o servidor pode tê-los recebido.
- **Venda sem resposta também se pergunta.** Uma venda enviada sem resposta não entra sozinha na fila: o que impede registrá-la duas vezes é a marca da tentativa, guardada na aba, que a saída apaga. Com essa marca viva na loja atual, "Sair" para com a fila já vazia e antes de qualquer limpeza (`hold` de `attemptLogout`) e pergunta; a resposta sim refaz a saída inteira, fila incluída. Fila bloqueada mostra só o diálogo dela. Os textos estão em [DESIGN.md](../../DESIGN.md).
- **Apagar os dados locais protege a si mesmo.** `purgeNamespace` remove primeiro o outbox (com os leases assinados dentro), que se recusa a apagar comandos a menos que receba `discardPending`, e só depois as coleções locais e o cache de miniaturas do namespace (emenda de 05/11/2026, corte de miniaturas); uma recusa deixa as coleções intactas. Mesmo um erro neste código não perde comandos em silêncio.
- **Ordem para quem chama:** primeiro `attemptLogout` ou `discardAndLogout`; encerrar a sessão no servidor só quando o resultado for `ready`. Se a limpeza falhar, a pessoa continua conectada e com os dados, em vez de desconectada com sobras no aparelho.
- **Prova em navegador real.** O laboratório `/offline-logout-lab` (só no modo offline-poc) usa o guarda, a janela e a limpeza reais sobre o outbox em IndexedDB e o banco em OPFS, com rede e servidor simulados. Os cenários (Chromium desktop e Pixel 5 emulado) cobrem: fila vazia apaga na hora; com rede, envia e só então apaga; sem rede, bloqueia sem perder nada, inclusive após recarregar; voltando a rede, tentar de novo conclui; recusa do servidor bloqueia e oferece ver Pendências; descarte em duas etapas.

## Consequências

- Quando o app tiver tela de conta, o botão "Sair" chama `attemptLogout` com um `LogoutWorkspace` por organização (outbox, `syncOutbox` como `trySync`, `purgeNamespace`) e só então o `signOut` do servidor. Desde 22/10/2026, entre os dois, com conexão, o Sair revoga este aparelho (`device.revokeCurrent`); o purge deixa de apagar o id do aparelho, que só é esquecido no fim, e uma falha da revogação não impede sair nem toca a fila ([ADR 0048](0048-tela-de-aparelhos.md), emenda de 22/10/2026).
- Sem rede, a pessoa que precisa mesmo sair tem o caminho explícito do descarte; o texto avisa o que se perde.
- Trocar de usuário no mesmo navegador usa o mesmo guarda, porque cada usuário e organização tem seu próprio namespace (ADR 0015).

## Alternativas rejeitadas

- **Apagar sempre e avisar depois:** perde trabalho que não existe em outro lugar.
- **Manter os dados ao sair e só trancar a interface:** deixa dados do tenant e leases em um aparelho sem sessão, que é o que a limpeza existe para evitar.
- **"Sair assim mesmo" com um clique sobre a fila:** é o descarte silencioso disfarçado.
