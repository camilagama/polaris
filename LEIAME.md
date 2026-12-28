# t5011: cor de perigo nas demais confirmações do Admin

- antes/: views da origin/main (f15187828).
- depois/: head do PR (c79df39e044ff2ec7fa7f844791a9aed59e574cb). O último commit só mexe em teste e DESIGN.md; o código de tela é o do commit anterior.
- Página, folha e script reais do Admin (createAdminApp); login e /api/* simulados, sem banco; dados fictícios.
- Arquivos: <tela>-revisao-<360|1280>-<claro|escuro>.png.
  - Mudam: reembolsar, reembolsar-tentar-de-novo, cancelar-renovacao, agendar-apagamento, encerrar-liberacao, dispensar-aviso.
  - Não muda (controle): reemitir-aviso.
- medidas.json: contraste do texto, rótulo, ordem de Tab a partir do título e pedido enviado, antes e depois.
