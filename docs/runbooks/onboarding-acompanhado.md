# Onboarding acompanhado dos lojistas da validação

Procedimento da primeira importação de produtos de um lojista da validação (e da entrada de estoque pela planilha, que corre o mesmo risco), enquanto o app roda no plano Free dos Workers ([ADR 0043](../adr/0043-runtime-offline-no-app.md), emenda de 28/10/2026 sobre o regime do plano Free).

## Por que existe

No Free, CPU somada sustentada liga um regime em que **todas** as chamadas do Worker morrem por 4 a 26 minutos, para todas as lojas. A importação é a maior fonte dessa CPU; a entrada de estoque pela planilha manda uma linha por vez no mesmo ritmo e pesa igual. O app já vai devagar (uma linha a cada 7 s) e sai do caminho quando o regime liga, mas o risco de uma importação derrubar o caixa de outra loja só some com a regra abaixo, que é de operação, não de código.

## Gatilho

Um lojista da validação vai cadastrar os produtos pela planilha (Produtos → "Importar planilha" → "Cadastrar produtos novos") ou dar entrada no estoque de produtos que a loja já tem (a mesma tela, modo "Dar entrada em produtos que já existem"). Os passos abaixo valem para os dois; onde o texto do modo entrada é outro, vem marcado com **Entrada:**.

## Pré-requisitos

- Conta e loja do lojista criadas; a pessoa acompanha a importação junto com ele (chamada ou presencial).
- Planilha em CSV, com até 500 linhas. Na entrada, os produtos já estão cadastrados e o nome na planilha é o do cadastro (o Polaris acha o produto pelo nome).

## Passos

1. **Importe fora do horário de vendas** das outras lojas da validação, e **uma loja por vez**: nunca duas importações ao mesmo tempo.
2. Acima de 200 linhas, divida a planilha em arquivos menores (a tela recomenda) e importe um de cada vez. **Entrada:** a tela não faz essa recomendação, mas o peso no servidor é o mesmo: divida por conta própria, antes de começar: um arquivo menor tem outro hash e, se for feito de linhas que já entraram, soma de novo no estoque. Depois de entrar em parte, envie só as linhas que faltam.
3. **Deixe a tela da importação aberta e em primeiro plano** até o resultado. No computador, uma aba escondida desacelera; no celular, o navegador suspende a página. A tela diz o tempo antes de começar (100 produtos: 15 a 30 minutos; 500: 1 a 2 horas). **Entrada:** a tela diz que leva "cerca de" N minutos, "uma linha por vez", e pede "Deixe esta tela aberta"; a regra de ficar com ela aberta é a mesma.
4. Se a tela disser "O Polaris está ocupado. A importação continua sozinha às HH:MM.", não faça nada: ela continua sozinha. Não recarregue nem tente de novo antes (tentar antes prolonga o regime). **Entrada:** o texto é "O Polaris está ocupado. A entrada continua sozinha às HH:MM." e o botão de parar é "Parar a entrada"; a regra é a mesma.
5. **Para continuar depois de fechar a tela, abra a mesma planilha de novo.** O app não guarda a importação no aparelho: a prévia marca como "já existe" o que entrou antes, e só as linhas restantes são enviadas. O resultado diz quantas já estavam na loja.
   **Entrada:** reabrir o mesmo arquivo só é seguro **no mesmo dia da loja** (passou da meia-noite do fuso da loja, é outro dia): a tela diz "Se fechar e abrir o mesmo arquivo no mesmo dia, o que já entrou não soma de novo." No dia seguinte (ou com qualquer linha do arquivo mudada) a entrada soma outra vez no estoque. Não há "já existe" na prévia da entrada; o resultado diz quantas linhas "já tinham entrado" com o mesmo arquivo. Se nada novo entrou, o título é "Nenhuma entrada nova: este arquivo já tinha entrado hoje." em vez de "Entrada em N produtos."

## Verificação

- O resultado diz "Importamos N produtos." e a lista de Produtos mostra os produtos.
- Linhas "não confirmadas" no resultado: confira na lista antes de enviar de novo (reenviar é seguro: nome que existe é pulado).
- **Entrada:** o resultado diz "Entrada em N produtos." e o saldo de cada produto está no Estoque. Linha "não foi confirmada": a tela diz "confira o saldo no Estoque antes de dar a entrada de novo." Reenviar o mesmo arquivo no mesmo dia é seguro, mas para corrigir linhas que não entraram corrija o arquivo que o resultado baixa ("Baixar as N linhas para enviar de novo (CSV)") e envie só ele: um arquivo com qualquer linha mudada dá entrada de novo em todas. Não monte esse arquivo à mão a partir da tabela: ela mostra também linhas que ficam fora dele. As não confirmadas se conferem no Estoque. Linha do mesmo produto de outra que ia entrar segue a outra, seja repetida ou com erro próprio: se a outra entrou ou ficou sem confirmação, ela fica na tabela e fora do arquivo (sem confirmação, confira o saldo no Estoque; se for outra compra, dê a entrada pelo Estoque, com a quantidade e o custo digitados lá); se a outra foi recusada pelo Polaris, as duas vão no arquivo. Sem linha para reenviar, não há texto de reenvio nem botão. Se cadastrou já com o estoque um produto "não encontrado", apague a linha dele do arquivo antes de enviar.

## Se algo der errado

- O caixa de outra loja mostra "Ocupado" no chip durante a importação: as vendas ficam guardadas no aparelho e vão sozinhas quando o servidor volta. Pare a importação ("Parar a importação") e retome depois do horário de vendas, abrindo a mesma planilha. **Entrada:** pare em "Parar a entrada" (ou "Parar depois desta linha", durante a execução) e retome no mesmo dia, com o mesmo arquivo; se só der no dia seguinte, confira antes o saldo no Estoque e envie só as linhas que faltam.
- Escalonamento: avise o Arrascaeta com a hora, a loja e quantas linhas faltavam.
