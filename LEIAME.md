# t4695: tela "Imagens da tela de entrada"

SHA das capturas: `2695deef087084ad1e9c86b6d9752634eb958db8` (branch `feat/admin-imagens-entrada-tela`).
O head do PR é posterior: acrescenta as entradas aceitas em `ui-guard.test.ts` e traz a `main` (só testes em
`packages/domain`). O código das telas é o mesmo.

## Como foram feitas
`server.ts` + `shots.mjs`, com o app Admin real (HTML, CSP, script, folha e rotas), as rotas públicas reais das
imagens e o build do app web. **Simulados:** login do Access, banco (lista em memória) e bucket (em memória).
As fotos são desenhos abstratos feitos no próprio roteiro. O fluxo foi dirigido por teclado.
Resultado das checagens em `resultado.txt`: 101 passam. As 13 linhas `FALHA` são só o `region` do axe na faixa
"STAGING · dados de teste" do celular, que é da casca do Admin e não foi mudada.

## Arquivos (`<estado>-<tamanho>-<tema>.png`)
| Estado | Conteúdo | Tamanhos e temas |
| --- | --- | --- |
| `vazio` | nenhuma imagem | 360 e 1280, claro e escuro |
| `previa` | recorte 4:5 com "Enquadrar" | 360 e 1280, claro e escuro |
| `revisao-publicar` | revisão do envio | 360 e 1280, claro e escuro |
| `uma` | 1 imagem | 360 e 1280, claro e escuro |
| `tres` | 3 imagens, envio desativado com a frase do limite | 360 e 1280, claro e escuro |
| `remover` | revisão de remover | 360 e 1280, claro e escuro |
| `removida` | depois de remover | 360 e 1280, claro e escuro |
| `duas` | 2 imagens a 320 px | 320, claro |
| `carregando` | lista sendo lida | 360 claro, 1280 escuro |
| `sem-conexao` | falha de leitura | 360 claro, 1280 escuro |
| `erro-formato`, `erro-tamanho`, `erro-minimo` | recusas no navegador | 360 claro, 1280 escuro |
| `erro-409-limite` | o servidor recusa porque outra aba encheu a lista | 360 claro, 1280 escuro |
| `entrar` | `/entrar` com a imagem enviada no Admin (1023 px: sem ela) | 1023, 1024 claro; 1280 claro e escuro |
