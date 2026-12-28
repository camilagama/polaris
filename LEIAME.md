# t5010: cor de perigo nas confirmações do Admin

- `antes/`: views e folha da `origin/main` (931692cec).
- `depois/`: head do PR (d1f45568e7e3683ad58a550110e2e1928b78ba0e).
- Página, folha e script reais do Admin (`createAdminApp`); login e `/api/*` simulados, sem banco; dados fictícios.
- Arquivos: `<tela>-revisao-<360|1280>-<claro|escuro>.png`, com tela = suspender, fechar, remover-imagem (mudam) e reativar (não muda).
- `medidas.json`: contraste (cores pintadas num canvas), estilos parado/foco/enviando, ordem de Tab e foco, antes e depois; `appParado`/`appComMouse` são as classes do `destructive` de `button.tsx` compiladas com o mesmo tema, sobre o mesmo fundo.
