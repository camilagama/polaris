# Outros endereços

Os endereços que o app abre fora dos 9 destinos da lateral: Pendências (no shell, só quando há registro recusado), as páginas de entrada, as páginas legais, o aceite e o painel da loja encerrada (fora do shell, sem menu), a página 404 e os endereços antigos que hoje abrem uma aba.

## Sub-features

- `pendencias` `/attention`: os registros deste aparelho que o servidor recusou; o item "Pendências" aparece no menu depois de "Histórico" só enquanto houver algum. O cartão de venda recusada traz a `list "Itens desta venda"` ("2 × Camiseta · Azul / M", ou "2 × produto que não está mais neste aparelho") entre o texto e "Detalhes". Na recusada por falta de estoque, antes das ações: `link` "Dar entrada no estoque de …" (venda de uma variante só, abre `/inventory?entrada=<variante>`) ou "Ver estoque" (duas ou mais, abre `/inventory`).
- `entrada` `/entrar`, `/criar-conta`, `/confirmar-email`, `/esqueci-a-senha`, `/redefinir-senha` e `/desbloquear`.
- `legais` `/termos` (Termos de Uso) e `/privacidade` (Política de Privacidade), públicas.
- `aceite` `/aceite`: "Termos de Uso e Política de Privacidade", caixa de aceite e "Aceitar e continuar".
- `loja-encerrada` `/loja-encerrada`: o painel da loja encerrada do dono ("{nome} está encerrada"), com a fase, as três datas, a renovação e a cópia dos dados. `?loja=<id>` abre uma loja (`organization.closedStatus`); sem ele, lista as encerradas do dono (`organization.listClosed`). O botão "Abrir o painel" dos e-mails do encerramento leva aqui. "Desfazer encerramento" abre o diálogo "Desfazer o encerramento?" ("Manter encerramento" / "Desfazer encerramento"); reaberta vai a `/?reaberta=1`. Com alterações não enviadas deste aparelho para a loja, o cartão `region "Neste aparelho"` entre o estado e "Cópia dos dados": na janela de desfazer só a frase; depois dela, o botão "Descartar o que não foi enviado…" abre o diálogo "Descartar {N} alterações deste aparelho?" ("Manter alterações" / "Descartar alterações"), com "Alterações descartadas neste aparelho." ao fim. O pé tem "Abrir outra loja" (`/?nova-loja=1`).
- `parar-dicas` `/api/parar-dicas?t=<token>`: a página do link do e-mail "Dicas para começar", fora do shell e sem sessão, servida pelo Worker em HTML sem script. Com token válido: "Parar de receber as dicas?" e o botão "Parar de receber" (um formulário que posta para o mesmo endereço); depois do POST, "Pronto. Você não recebe mais as dicas." e o link "Abrir o Polaris". Token adulterado ou de outra finalidade: "Não foi possível abrir este link." (400). Mais de 20 pedidos por minuto do mesmo endereço: "Muitos pedidos. Espere alguns minutos." (429, `role="status"`). Sem o segredo `UNSUBSCRIBE_TOKEN_SECRET` ou sem a conexão de cobrança: "Não foi possível concluir agora." (503).
- `nao-encontrada` qualquer outro endereço do shell: "Erro 404", "Página não encontrada".
- `enderecos-antigos` `/dashboard?aba=despesas` (abre `/expenses`), `/categories`, `/payment-profiles`, `/public-catalog`, `/devices`, `/subscription` e `/conta/seguranca` abrem a aba nova no lugar (Aparelhos e Senha, em Minha conta).

## How to get to it (user POV)

- Pendências: pelo menu, quando existe; ou `/attention`.
- Entrada: sem sessão, qualquer tela do shell manda para `/entrar?voltar=<endereço>` ("Entrar"). Com a senha desligada (padrão), `/entrar` só tem "Continuar com o Google"; as outras páginas de entrada são da senha.
- Legais: "Termos de Uso" e "Política de Privacidade" no menu "Loja, conta e ajuda" do cabeçalho (2 toques) e no rodapé da folha "Mais" do celular; nenhuma página do shell tem rodapé legal.
- Aceite: depois de entrar, quando falta o aceite da versão vigente.
- Loja encerrada: Configurações → Seus dados → "Encerrar a loja" (só o dono, com conexão e a fila do aparelho vazia); depois de encerrar, a tela vai sozinha para `/loja-encerrada?loja=<id>`. Também pelo botão "Abrir o painel" dos e-mails do encerramento.
- 404 e endereços antigos: só digitando ou por link salvo.
- Parar as dicas: só pelo link do rodapé do e-mail (ou o `List-Unsubscribe` do leitor de e-mail); nenhuma tela do app leva até ela.

## Driving it with verify.sh (Playwright)

Preconditions:

- Doctor OK. Entrada e páginas legais não precisam de loja; para ver a entrada sem sessão, limpe os cookies no drive (`await context.clearCookies()`).

- **Legais.** `$V snap /termos` e `$V snap /privacidade`: o `h1` é "Termos de Uso" e "Política de Privacidade" (provado; estados em `apps/web/e2e-pwa/legal-pages.e2e.ts`).
- **Entrada.** `await context.clearCookies(); await page.goto("/")` termina em `/entrar?voltar=/` com `getByRole("heading", { level: 1, name: "Entrar" })` (provado nesta skill). Os estados da tela estão em `apps/web/e2e/sign-in.e2e.ts`.
- **Aceite.** `apps/web/e2e/legal-acceptance.e2e.ts` cobre a tela (`getByRole("checkbox")`, "Aceitar e continuar", `alert`). As lojas desta skill abrem direto no shell, sem passar por `/aceite`.
- **404.** `$V snap /sales/customer`: `h1` "Página não encontrada", com "Erro 404" e links para Início e Histórico (provado; `apps/web/e2e/app-shell.e2e.ts`).
- **Endereço antigo.** `await page.goto("/categories")` termina em `/products?aba=categorias`; `/dashboard?aba=despesas&ver=categorias` em `/expenses?ver=categorias`; `/subscription` em `/configuracoes?aba=assinatura`; `/public-catalog` em `/configuracoes?aba=catalogo-publico`; `/devices` em `/conta?aba=aparelhos`; `/payment-profiles` em `/configuracoes`; `/conta/seguranca` e `/configuracoes?aba=senha` em `/conta` (com a senha desligada e sem o runtime, `/conta` volta ao Início). Provado nesta skill.
- **Loja encerrada.** Encerrar apaga o acesso à loja de teste: use uma loja que não vai mais servir (`seed vazia` numa loja própria) e confirme pelo nome no diálogo. Depois, `$V snap /loja-encerrada`: o `h1` é "{nome} está encerrada". Sem loja encerrada, o `h1` é "Loja encerrada" com "Não encontramos uma loja encerrada nesta conta.". Os estados de cada fase, com a API simulada, estão em `apps/web/e2e/closed-store.e2e.ts`; o diálogo de encerrar em `apps/web/e2e/close-store.e2e.ts`.
- **Parar as dicas.** O preview do e2e-real leva `UNSUBSCRIBE_TOKEN_SECRET` derivado do segredo do run (`unsubscribeTokenSecretOf` em `apps/web/e2e-real/run-environment.ts`). Num drive em `drives/local/`, leia `run.secret` de `/tmp/polaris-verify/<id>/state.json`, derive o segredo do mesmo jeito, pegue o `user.id` de `page.request.get("/api/auth/get-session")` e monte o token com `createUnsubscribeToken` (`apps/web/src/server/tips-stop/unsubscribe-token.ts`). `page.goto("/api/parar-dicas?t=<token>")` mostra `getByRole("heading", { level: 1, name: "Parar de receber as dicas?" })`; o clique em "Parar de receber" grava uma linha em `email_opt_outs` (`$V sql "SELECT count(*) FROM email_opt_outs"`, que não cresce ao repetir). Provado nesta skill; os estados e o reflow em `apps/web/e2e/parar-dicas-reflow.e2e.ts`. Os 21 pedidos que dão 429 seguram o endereço da loja por um minuto: deixe para o fim.
- **Pendências.** Precisa de um registro recusado no aparelho, o que a pilha real com loja Free não produz: os estados estão no laboratório (`apps/web/e2e-pwa/ui-device-states.ts`, `attentionStates`). Na pilha real, com `launch --runtime` e a loja `pro`: guarde uma venda sem conexão, baixe o saldo de um item por outro contexto do navegador e devolva a rede; a venda volta recusada por estoque.

## Gotchas

- Aqui `/entrar` diz "A entrada com o Google não está disponível agora. Tente novamente em instantes." com "Tentar novamente": o Google não está configurado na pilha local, e não deve estar. Não prove a entrada de verdade aqui.
- O painel da loja encerrada só fica no ar com a sessão: sem ela, vai a `/entrar?motivo=sessao&voltar=/loja-encerrada…`. O pedido de cópia da encerrada exige entrada de até 15 minutos; numa sessão mais velha, a recusa diz para sair e entrar de novo.
- Conta sem loja ativa: `/` lê `organization.listClosed` e, com loja encerrada do dono, vai sozinha para `/loja-encerrada?loja=<id>`; para ver "Abra a sua loja" de uma conta assim, abra `/?nova-loja=1`. A linha "Você também tem uma loja encerrada" do Início só aparece num navegador que já abriu o painel daquela loja (fica em `localStorage`, `polaris.closedStores`). Os estados do aparelho com a loja encerrada, com a API simulada, estão em `apps/web/e2e/closed-store-device.e2e.ts`; o roteamento em `apps/web/e2e/closed-store-routing.e2e.ts`.
- A barra no fim (`/entrar/`) é redirecionada para o endereço sem barra.
- O snap espera um `h1`: a 404 tem o seu ("Página não encontrada"); se um endereço não tiver, escreva um drive em `drives/local/`.
