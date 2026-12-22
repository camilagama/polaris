---
status: accepted
---

# Imagens da tela de entrada: bucket da plataforma, manifesto público e higiene sem transformação

> Segue o [ADR 0070](0070-admin-acesso-identidade-e-capacidades.md) (o Admin, a capacidade e o papel `polaris_admin_runtime`), o [ADR 0093](0093-funcoes-security-definer-e-privilegios-padrao.md) (funções `SECURITY DEFINER` e privilégios) e o [ADR 0096](0096-migrations-compativeis-com-a-versao-anterior-do-worker.md) (expand/contract). Este ADR traz a decisão inteira; a migration 0141 é a primeira entrega. O número do ADR e o da migration são provisórios até o merge.

## Contexto

A metade direita da tela de entrada (`/entrar` e as irmãs de duas colunas) mostra imagens cadastradas por um operador no Admin. Sem imagem cadastrada, a tela continua com o desenho de hoje. É conteúdo **da plataforma**, não de uma loja, escrito por um operador e lido por um **visitante anônimo**, com estas restrições: Workers Free (10 ms de CPU), sem transformação paga, sem EXIF, a entrada nunca espera por imagem, abaixo de 1024 px nada é baixado e a reserva é o desenho atual.

O usuário escolheu uma imagem por visita (a do índice `dia do ano mod N`, calculado no aparelho), sem rodízio.

## Decisão

1. **O banco é a verdade; um manifesto no R2 é a projeção pública.** O Admin grava no banco (ordem, teto, auditoria, concorrência) e depois publica `entry-art/v1/manifest.json`. A leitura pública lê só o manifesto: nenhum visitante anônimo toca o Neon, nem acorda o compute, nem precisa de papel ou Hyperdrive novo. O manifesto se reconcilia sozinho: antes de gravar, o Admin confere a versão que está lá e não grava por cima de uma maior.
2. **Duas tabelas de plataforma, sem organização.**
    - `platform_entry_art`: uma linha por imagem, com dois objetos de JPEG (o **grande**, 4:5 de 1200 a 1600 px de largura, e o **pequeno**, 800×1000 exatos, cada um com no máximo 1 MiB), o enquadre (`focus`: `center`, `top`, `bottom`, `left` ou `right`, que vira o `object-position` da tela e posiciona o recorte no navegador do operador), a posição entre as ativas e `content_type` (`image/jpeg`; `image/webp` já é aceito pela coluna para uma emenda futura, sem migration).
    - `platform_entry_art_state`: uma linha com a `version` do conjunto, que serializa os comandos e é o que o manifesto carrega.
3. **O limite do produto é 3; o teto de 5 é do banco.** *(Emenda de 22/12/2026, decisão do usuário; antes o limite era 5.)* Quem impõe as três é o servidor do Admin: recusa a quarta com 409 `entry_art_limit` antes de gravar no bucket e, se dois envios simultâneos passarem juntos por essa conferência, o que ficou além da terceira remove a própria imagem e responde o mesmo 409. Ele decide pelo número de ativas na versão da qual remove (relê e repete quando ela mudou), e não só pela posição, para que uma reordenação no meio do caminho não deixe quatro. A remoção de compensação fica na auditoria como as outras (`added` e `removed`). O manifesto nunca leva mais de três. O teto do banco continua em 5, como rede de segurança, sem migration nova: a posição vai de 0 a 4 e é única entre as ativas (`UNIQUE (position) DEFERRABLE INITIALLY DEFERRED`; o `NULL` das removidas não conflita), então uma sexta imagem ativa é recusada mesmo por SQL direto. É deferida porque reordenar troca posições num `UPDATE` só. A função dá a recusa legível (`entry_art_limit`) antes.
4. **O banco confere o que recebe.** Os `CHECK`s repetem o que o servidor já validou: largura e proporção do grande (com a tolerância de arredondamento de 5 na conta `|4·altura − 5·largura|`), 800×1000 no pequeno (a função recebe as duas dimensões do pequeno, calculadas pelo servidor, para que a regra seja do banco), de 1 byte a 1 MiB por arquivo, resumo SHA-256 de 32 bytes, padrão de chave dos dois objetos (`entry-art/v1/<id>/<tentativa>-large|small.<ext>`, com o id da própria linha e a extensão de acordo com o `content_type`), `focus` e `content_type`. **Dimensões, tamanhos e resumos gravados são sempre os que o servidor calculou do arquivo higienizado, nunca um cabeçalho do cliente**; a migration só guarda o que a função recebe.
5. **Remoção lógica.** A linha fica para a auditoria, sem posição; `removed_at` e `removed_by` dizem quando e quem; `object_deleted_at` marca que os dois objetos saíram do bucket. As demais ativas fecham o buraco das posições.
6. **Cinco funções `SECURITY DEFINER`** do dono `polaris_admin_owner`, com `search_path` fixo, no molde da 0105, **todas começando por `admin_require_principal(p_principal)`** (inclusive a leitura e a marca da limpeza), com `EXECUTE` só para `polaris_admin_runtime`:
    - `admin_entry_art_list`: as ativas em ordem, a `version` e as removidas com objeto ainda não apagado;
    - `admin_entry_art_add`: trava a linha de estado (`FOR UPDATE`); o mesmo `id` com os **dois** SHA-256 iguais é réplica (devolve a linha, sem versão nova nem auditoria); o mesmo `id` com outro resumo, ou uma chave já usada por outra linha, é `entry_art_conflict`; a sexta ativa é `entry_art_limit`;
    - `admin_entry_art_reorder`: versão diferente é `entry_art_stale` (conferida antes do conjunto); o conjunto tem de ser exatamente o das ativas, sem repetição, senão `entry_art_invalid_order`; a mesma ordem de novo não muda nada;
    - `admin_entry_art_remove`: remover a já removida devolve sem mudar nada, qualquer que seja a versão que o chamador traz (a repetição da própria remoção chega com a versão velha); id desconhecido é `entry_art_not_found`;
    - `admin_entry_art_mark_object_deleted`: só em removida (`entry_art_not_removed` numa ativa); não muda a versão nem audita, porque o que o visitante vê não mudou.

    O banco exige o operador ativo, não a capacidade: quem confere `platform_content:manage` é o Worker do Admin, como nos outros comandos do Admin (a T2 prova a recusa sem a capacidade em cada escrita). Uma violação de `CHECK` ou de `UNIQUE` chega ao Worker como erro cru do PostgreSQL, com a linha recusada: o Worker não repassa essa mensagem ao cliente.

    Os erros são mensagens legíveis (`entry_art_limit`, `entry_art_conflict`, `entry_art_stale`, `entry_art_invalid_order`, mais `entry_art_not_found` e `entry_art_not_removed`); os outros nomes seguem o molde do Admin (`invalid_entry_art`, 22023).
7. **Privilégios.** `ENABLE` e `FORCE ROW LEVEL SECURITY` nas duas tabelas; `REVOKE ALL` de `PUBLIC` e de todos os papéis de execução; nenhum papel de tenant (`polaris_pr11_runtime`), do catálogo, de cobrança ou de privacidade lê as tabelas nem executa as funções. O dono do Admin lê e insere imagens e **só atualiza por coluna** (`position`, `removed_at`, `removed_by`, `object_deleted_at`; na linha de estado, `version`): resumo, chave, enquadre e criador nunca mudam, nada se apaga e a linha de estado não se insere nem se apaga. O fim da migration confere isso e o gate `entry-art` prova.
8. **Auditoria.** `platform_audit_events` ganha `entry_art.added`, `entry_art.reordered` e `entry_art.removed` (`entity_type = 'entry_art'`, `entity_id` = a imagem; vazio na reordenação; sem loja, sem caso e sem detalhe).
9. **O bucket da plataforma guarda só `entry-art/` público.** O bucket é próprio (`polaris-platform-assets`, de staging e local), não o da mídia de produto: o Admin não tem privilégio sobre dado de tenant (ADR 0070) e "nenhum bucket ou URL de mídia é público" (ADR 0018) continua valendo para a mídia. O binding `PLATFORM_ASSETS` vai ao Admin (escreve) e ao web (só `get`, que o R2 não sabe impor: o web teria `put` e `delete` se quisesse). Isso só não cruza uma fronteira nova **enquanto o bucket nunca guardar nada privado**; por isso ele guarda só conteúdo já público de `entry-art/`, e qualquer outro uso pede novo ADR.
10. **Higiene do JPEG sem recodificar** (o que a T2 implementa; condições do Rodrigo, de 03/12/2026). O navegador do operador recorta, reduz e codifica os dois JPEG (qualidade 0,85); o servidor **reconstrói** cada arquivo a partir de segmentos validados, em vez de filtrar: um APP0 JFIF canônico gerado por ele (o do cliente nunca é copiado), DQT e DHT válidas, exatamente um SOF0 (baseline de 8 bits, 1 ou 3 componentes) e um SOS, entropia varrida até o EOI e nada depois. Largura, altura, bytes e SHA-256 saem do arquivo higienizado. O teto do corpo vale na leitura, não só no `Content-Length` (1 MiB por parte e 2 MiB no `multipart`). Só JPEG baseline: WebP, se vier, será gerado no servidor, nunca recebido do operador. Se o parser não couber nessas condições, o servidor recodifica pelo Images; o parser nunca é afrouxado. A recusa é 422 `entry_art_invalid_image` com o motivo: `not_jpeg`, `not_baseline`, `bad_dimensions`, `bad_ratio`, `truncated` ou `malformed` (tabela, amostragem, reinício ou segmento fora das regras).
    O bucket acompanha o banco: o manifesto é gravado só sobre a versão que o Admin acabou de ler (escrita condicional pela etag), então o mais velho nunca cobre o mais novo; se falhar, a resposta traz `published: false` e a próxima leitura da lista republica. A limpeza, de no máximo 10 objetos por pedido, só roda com o manifesto publicado: primeiro os objetos das removidas (e a marca no banco), depois os órfãos com mais de 1 hora.
11. **Leitura pública no Worker do web**, sem sessão, sem organização e sem banco: a lista (`max-age=300`, sem `stale-while-revalidate`) e a imagem (só o id presente no manifesto atual, chave sempre lida do manifesto e conferida por expressão regular, `Content-Type` fixo `image/jpeg`, CSP com `sandbox`). Uma imagem removida sai da tela em até 10 minutos. Limite por IP com namespace próprio; ao estourar ou falhar, responde "sem imagens", nunca 5xx.
12. **Capacidade e tela.** Nova `platform_content:manage` (separada de `platform:read`, para que um papel de leitura futuro não altere a vitrine pública), com as rotas na [emenda de 22/12/2026 do ADR 0070](0070-admin-acesso-identidade-e-capacidades.md); a tela "Imagens da entrada" do Admin e a CSP `img-src blob:` do documento do Admin (sem `'self'`) entram com a T4, em emenda do ADR 0070.

## Consequências

- A migration é só expand: tabelas novas, o `CHECK` da auditoria mais largo e funções novas; nada é apagado nem renomeado, e o Worker anterior não chama nada disso.
- Todo acesso do Admin às imagens passa por funções que exigem um operador ativo e deixam rastro; um papel de leitura não consegue mudar a vitrine pública.
- Duas tabelas sem coluna de organização entram na lista do purge como "sem dado de tenant"; não têm dado pessoal.
- Mudar o enquadre de uma imagem enviada fica fora da V1: remove e envia de novo.
- O custo de pedidos do Worker anônimo (100 mil por dia no Free, ADR 0076) é o teto; os 60 por minuto por IP e o corte de 1024 px do cliente são a proteção, e o FinOps acompanha quando houver tráfego.

## Alternativas consideradas

- **Bucket público com domínio próprio do R2.** Mais barato em pedidos, mas traz um nome novo na CSP, CORS e deixa tirar uma imagem do ar nas mãos do TTL da borda.
- **Leitura pública pelo banco.** Acorda o Neon a cada visita de robô e cria um papel público; o manifesto evita os dois.
- **Imagem no HTML ou no precache do PWA.** Exige deploy para trocar uma imagem e incha o precache.
- **Cloudflare Images hospedado.** Proibido (ADR 0018, emenda de 16/10).
- **Guardar o original e derivar.** Guarda EXIF e multiplica o armazenamento.
- **Um arquivo só (1200×1500).** Foi a primeira proposta; o grande mais o pequeno de 800×1000 deixam o navegador escolher pelo `srcset` sem baixar mais do que a tela usa.
- **Rodízio de imagens e pontos indicadores.** Fora: o usuário escolheu uma imagem por visita.
- **WebP enviado pelo operador.** O Safari não codifica WebP pelo canvas e um segundo formato dobraria a superfície a higienizar.
