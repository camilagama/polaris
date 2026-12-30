# Medir o tempo do CI

`scripts/ci-timing.mjs` mostra onde os minutos do `ci.yml` vão. É Node puro, sem dependência, e usa a API REST do GitHub; mudança que mira o tempo do CI mede antes e depois com ele.

## Tempo por job

```sh
GITHUB_TOKEN=... node scripts/ci-timing.mjs [--runs N] [--json saida.json] [--repo dono/nome]
```

Lê as últimas N execuções **verdes** (padrão 25) de `pull_request` e, à parte, de `workflow_dispatch`, no último `attempt` de cada uma. Cada job se divide em:

- **espera**: `created_at` até `started_at`, a fila por um runner;
- **preparação**: do início do job ao fim da última etapa da sequência de abertura: puxar a imagem do contêiner (`Initialize containers`), checkout, Node, Bun, restaurar e salvar o cache do `node_modules` e do Bun (`actions/cache`, `/restore` e `/save`), o `bun install` condicional (passo `Install dependencies (cache miss)`, que roda mesmo no acerto do cache e então não faz nada), `playwright install`, o restaurar do cache do Chromium, a leitura da versão do Playwright e a conferência dela contra a tag da imagem. O `Post Run actions/cache` e uma instalação que vêm depois dos testes não contam: ficam na execução;
- **execução**: o resto.

A saída traz p50 e p95 de cada parte (interpolação linear entre postos), os minutos faturados somados (cada job arredondado para cima) e a parede da execução (início da execução, `run_started_at`, até o fim do último job). Os shards do gate de navegador entram num só grupo, "Offline browser gate", com uma tabela à parte por shard. Job pulado não entra nos percentis e custa 0 minuto.

A parede aparece duas vezes: com todas as execuções e só com as que rodaram o gate de navegador. Pull request que não o aciona (`scripts/ci-changed.mjs`) termina em bem menos tempo e puxa o p50 para baixo; a conta que importa para o tempo de espera de quem mexe no app é a segunda.

## Orçamento de tempo por job

Regra para fixar o `timeout-minutes` de cada job do `ci.yml`: o p95 da duração do job (do início ao fim, preparação mais execução, shards agrupados) × 1,3, arredondado para cima ao minuto, medido em 25 ou mais execuções verdes de `pull_request` e em 25 ou mais de `workflow_dispatch` (vale o maior p95 dos dois eventos); use a maior amostra disponível (o `--runs` do script lê no máximo 100 execuções por evento, 100 execuções são cerca de 0,7 dia de `pull_request` e até cerca de 1,5 dia de `workflow_dispatch`, no ritmo de dezembro de 2026). O `--budget` só confere os valores dos jobs da seção seguinte com `--runs 100`; sem `--runs`, a amostra é de 25 e o script não recusa: ele aceita um orçamento que 100 execuções reprovariam. Job com menos de 25 execuções em qualquer um dos dois eventos (o `Dependency audit` não roda em PR sem mudança de dependência) fica como estava, e o orçamento só desce: um aumento exige uma medida nova e a decisão de quem revisa. Com isso, uma lentidão nova derruba o job em vez de passar despercebida. A conta é feita à mão com o `--json` da medição acima; o script confere o resultado, não o calcula.

```sh
GITHUB_TOKEN=... node scripts/ci-timing.mjs --budget --runs 100 [--workflow caminho/do/ci.yml] [--repo dono/nome]
```

Lê o `timeout-minutes` de cada job (o grupo é o `name` do job sem o sufixo `(shard n/m)`; job sem `timeout-minutes` não tem orçamento) e, por evento, lista numa tabela o job cujo p95 passou de 1/1,3 do orçamento e que passou desse limite em 2 execuções ou mais (uma execução conta uma vez, mesmo com dois shards lentos; num job sem shards, com 25 execuções, o p95 só passa do limite quando as duas mais lentas passam, então as duas condições andam juntas; num job com shards, como o `Offline browser gate` (12 amostras por execução com a suíte toda, cerca de 300 com 25 execuções), o p95 só passa do limite com 15 amostras acima dele, o que já pede 2 execuções, e a segunda condição só segura o caso de uma amostra pequena (`--runs` baixo), em que os shards lentos de uma só execução bastariam para o p95). Sai com 1 se houver algum e com 0 se não; erro de leitura ou de API também sai com 1, mas com a mensagem no erro padrão e sem tabela. Grupo com orçamento e nenhuma execução na amostra do evento aparece numa linha "sem vigia" e não reprova. Quando acusar, a causa é uma lentidão a investigar (ou, se a carga cresceu de propósito, uma medida nova e uma decisão de subir o orçamento), não um motivo para subir o número sem olhar.

### Conta do job `Checks (lint, types, knip, build, tests)`: 13 min

Medida de 16/12/2026 (a `main` na `a4139091f`), com a API de jobs do GitHub (`filter=all`, todas as tentativas de cada execução): duração do job (`started_at` a `completed_at`), p95 por interpolação linear. O `timeout-minutes` do job único era 13 (veio de 9, que veio de 8 e de 6), e esta conta é a medida que a regra exigiu para o aumento. Depois dela o job foi dividido ([os testes unitários em 6 shards](#os-testes-unitários-em-6-shards)): o `Checks` virou o agregador, com 3 min, e esta conta fica como a base de antes da divisão.

| Amostra | Evento | n | p50 | p95 | p95 × 1,3 |
| --- | --- | ---: | ---: | ---: | ---: |
| 369 verdes e 45 cortadas, a maior amostra | `pull_request` | 414 | 6,50 | 9,27 | 12,05 → **13** |
| 386 verdes e 10 cortadas, a maior amostra | `workflow_dispatch` | 396 | 5,83 | 8,15 | 10,60 → **11** |
| 369 verdes, sem as cortadas | `pull_request` | 369 | 6,37 | 8,48 | 11,03 → 12 |
| 386 verdes, sem as cortadas | `workflow_dispatch` | 386 | 5,78 | 7,80 | 10,14 → 11 |
| 25 verdes, o mínimo da regra acima | `pull_request` | 25 | 6,85 | 8,64 | 11,23 → 12 |
| 25 verdes, o mínimo da regra acima | `workflow_dispatch` | 25 | 6,75 | 8,81 | 11,46 → 12 |

Decide a maior amostra, com as cortadas como piso: o maior p95 dos dois eventos dá **13 min** (`pull_request`). As cortadas pesam: sem elas o mesmo evento dá 12, e hoje o maior job verde levou 8,92 min, a 5 s do teto de 9. A amostra de `workflow_dispatch` cobre 10 dias (de 06/12 17:00Z a 16/12 20:45Z) e a de `pull_request`, 2,3 dias (de 14/12 12:20Z a 16/12 20:39Z): a de `workflow_dispatch` mistura dias mais rápidos, e as 43 amostras dela desde 16/12 00:00Z (9 cortadas) dão p95 9,27 e 13 também. Só `pull_request` desde 16/12 00:00Z (161 amostras, 39 cortadas) também dá 13 (p95 9,28).

As 55 amostras cortadas (conclusão `cancelled` com o job entre 9,03 e 9,30 min, o corte dos 9 min) são amostras truncadas: a duração real é maior que a medida, e a conta as trata como piso (9,0 a 9,3 min). Se elas tivessem levado 10 min, o `pull_request` daria 13 do mesmo jeito (p95 10,00); com 12 min, 16. Ou seja, 13 é o menor valor que a regra aceita e pode ficar curto se a carga seguir crescendo; o `--budget` acusa o `Checks` de novo quando isso acontecer. Amostra cancelada em outro ponto (concorrência: 4 de `pull_request`, de 9 s a 238 s, e 2 de `workflow_dispatch`, de 59 s e 236 s) não é amostra de duração e fica fora, assim como as 45 e as 17 que falharam por teste ou verificação vermelha. Cada ID abaixo é `execução/tentativa`. O `Re-run failed jobs` copia para a tentativa nova o job que já tinha passado, com o mesmo início e a mesma duração: a conta conta cada medida uma vez (a da tentativa mais antiga), e sem esse desconto o resultado é o mesmo (`pull_request` 436 amostras, p95 9,27 → 13; `workflow_dispatch` 436, p95 8,15 → 11).

- 25 verdes de `pull_request`, de 16/12 17:30Z a 20:39Z: 49899515049/1, 49899497896/1, 49896599578/2, 49876192118/4, 49898212020/1, 49894200488/1, 49892807952/1, 49891446474/1, 49889864145/1, 49885175472/1, 49884626342/1, 49882426095/1, 49876919051/1, 49876203261/1, 49876192118/1, 49872431228/2, 49871660496/2, 49872704713/1, 49864086984/3, 49869549788/1, 49867153563/1, 49865947365/1, 49860715571/2, 49861528662/1, 49859919359/1.
- 25 verdes de `workflow_dispatch`, de 16/12 04:51Z a 20:15Z: 49894587193/1, 49888368558/1, 49882216992/1, 49875808026/1, 49867371978/2, 49861126294/1, 49853527407/1, 49842639566/2, 49819464654/2, 49810365680/2, 49805420096/1, 49800675736/1, 49797892204/1, 49789028467/1, 49774823754/1, 49767359280/2, 49761853316/1, 49755674379/1, 49749011287/1, 49744362678/1, 49738446699/2, 49734723513/1, 49730381247/1, 49727008196/1, 49721522101/1.
- Cortadas de `pull_request`, tratadas como truncadas (min): 49876192118/3 (9,27), 49896599578/1 (9,25), 49876192118/2 (9,25), 49890953606/2 (9,03), 49890953606/1 (9,25), 49872431228/1 (9,28), 49871660496/1 (9,27), 49864086984/2 (9,28), 49864086984/1 (9,27), 49860715571/1 (9,30), 49849743298/4 (9,28), 49849743298/1 (9,27), 49842365071/1 (9,27), 49828268958/1 (9,28), 49824294641/2 (9,27), 49826982294/1 (9,28), 49819219477/2 (9,25), 49820395115/1 (9,28), 49818157375/1 (9,27), 49797886328/2 (9,28), 49797886328/1 (9,27), 49791186331/2 (9,25), 49791186331/1 (9,27), 49787135067/2 (9,25), 49787135067/1 (9,25), 49785250435/1 (9,28), 49776507612/1 (9,27), 49774955279/1 (9,27), 49753633967/2 (9,28), 49753633967/1 (9,22), 49743346494/2 (9,28), 49743346494/1 (9,30), 49727936141/1 (9,27), 49724346573/1 (9,28), 49716800736/1 (9,17), 49711298236/2 (9,25), 49711298236/1 (9,28), 49709919353/1 (9,13), 49709063441/1 (9,18), 49671501355/1 (9,17), 49657555100/1 (9,03), 49641366709/1 (9,05), 49620252742/2 (9,03), 49620252742/1 (9,07), 49567469729/1 (9,05).
- Cortadas de `workflow_dispatch` (min): 49900691787/1 (9,25), 49867371978/1 (9,27), 49833454179/1 (9,27), 49819464654/1 (9,07), 49781898623/2 (9,28), 49767359280/1 (9,25), 49738446699/1 (9,25), 49708489885/1 (9,20), 49698420132/1 (9,28), 49612831890/1 (9,28).
- As linhas de 414, 369, 396 e 386 amostras usam tudo o que a coleta trouxe: as 400 execuções mais recentes de cada evento, das quais 393 de `pull_request` (de 49284765199 a 49899515049) e 400 de `workflow_dispatch` (de 47676449232 a 49900691787) têm o job `Checks`, todas as tentativas de cada uma; as 25 verdes de cada evento estão nessas amostras.

`node scripts/ci-timing.mjs --budget --runs 100` (rodado em 16/12, que lê as 100 últimas execuções verdes de cada evento, sobre um `ci.yml` de teste com 9 e outro com 13) acusava o `Checks` com 9 nos dois eventos (p95 8,5 e 8,7 min contra o limite de 6,9, em 23 e 33 execuções) e deixa de acusá-lo com 13. Na mesma saída seguiam acusados, com 9 e com 13, `e2e journeys on the real local stack` (nos dois eventos) e `Offline browser gate` (só em `workflow_dispatch`): a conta deles está na seção seguinte e não muda aqui.

**Por que o job cresceu desde 03/12.** O passo `Unit tests` é o que cresceu. Os números lidos do log do passo e da API de jobs:

| | 03/12 (`92821c98c`, execução 47115663572) | 16/12 (`a4139091f`, execução 49899515049) |
| --- | ---: | ---: |
| Arquivos de teste do `vitest` (rodados + pulados) | 1086 | 1726 (+59%) |
| Testes (rodados + pulados) | 26 002 | 32 603 (+25%) |
| Duração medida pelo `vitest` | 249 s | 323 s |
| Duração do passo `Unit tests` (p50) | 3,2 min | 5,1 min (`pull_request`, 369 amostras verdes) e 4,5 min (`workflow_dispatch`, 386) |
| Duração do passo `Unit tests` (p95) | 4,7 min | 6,8 min (`pull_request`) e 6,2 min (`workflow_dispatch`) |
| Duração do job (p50) | 4,47 min (`pull_request`) | 6,50 min (`pull_request`, com as cortadas) |

O número de arquivos cresceu mais que o de testes (+59% contra +25%): vieram muitos arquivos pequenos, e cada arquivo paga a importação e o ambiente (no log de 16/12, importação 46%, testes 36%, ambiente 13% do tempo somado; em 03/12, 51%, 33% e 9%). Segue um crescimento difuso (cerca de 640 arquivos novos em 13 dias), não um arquivo lento, e nenhum teste foi mudado, apagado ou pulado. Ganho de verdade pede reduzir o custo de importação e de render por arquivo ou dividir o passo em jobs; esta conta só devolveu ao teto a folga que a regra pede, e a divisão veio depois, na seção seguinte.

### Os testes unitários em 6 shards

O job único `Checks` virou três peças ([ADR 0060](../adr/0060-ci-economico-em-minutos.md), emenda de 16/12/2026):

| Job (grupo do `ci-timing`) | O que roda | `timeout-minutes` |
| --- | --- | ---: |
| `Static checks (lint, types, knip, build)` | os passos do job antigo menos `Unit tests`, na mesma ordem e condição; depois do build, `Tests that read the build` e `List every unit test file` | 3 |
| `Unit tests` (cada shard, `Unit tests (shard n/6)`) | `bun run test --shard=n/6` com os relatores padrão do GitHub Actions e o `json` em `unit-tests-report/report.json`, artefato `unit-tests-report-shard-n` | 5 |
| `Checks (lint, types, knip, build, tests)` | o agregador: exige `success` nas duas peças e roda a guarda de cobertura | 3 |

Os tetos do `Static checks` e do `Unit tests` saem da [conta dos três jobs](#conta-dos-três-jobs-depois-da-divisão), pela regra do p95 × 1,3; o do agregador fica em 3 min, acima da conta, pelo motivo escrito lá. Meta: p95 do shard até 3,5 min. Se o p95 do shard passar de 4 min, a saída é mais um shard (trocar o número na matriz, no nome, no comando e no `--shards` da guarda; o teste confere que os quatro andam juntos), não subir o teto. Foi assim que os shards passaram de 3 para 4 ([medida de 24 e 25/12](#medida-de-24-e-2512-e-a-passagem-para-4-shards)), de 4 para 5 ([medida de 25 e 26/12](#medida-de-25-e-2612-e-a-passagem-para-5-shards)) e de 5 para 6 ([medida de 29/12](#medida-de-2912-e-a-passagem-para-6-shards)).

O `--budget` passa a medir no grupo `Checks (lint, types, knip, build, tests)` só o agregador, que espera as duas peças; não compare essa série com a do job único acima. As séries novas são `Static checks (lint, types, knip, build)` e `Unit tests` (os 6 shards num grupo, com a tabela por shard).

O agregador roda com `always()`, então numa execução cancelada (um push novo no mesmo PR, `cancel-in-progress`) ele roda uns segundos e fica vermelho, porque os `needs` foram cancelados. É esperado: com `!cancelled()` ou sem condição ele ficaria pulado, e pulado passa no automerge e no deploy.

**A guarda de cobertura.** O agregador baixa a lista (`unit-tests-list/list.json`, de `vitest list --filesOnly --json`, que ignora `--shard`) e os 6 relatórios e roda:

```sh
node scripts/ci-unit-coverage.mjs --list unit-tests-list/list.json --reports unit-tests-reports --shards 6
```

Ela imprime arquivos, testes e pulados por shard, a linha `total da lista N, união dos shards N, faltando 0, repetidos 0, testes T, apps/admin/src/worker.workerd.test.ts presente` e a lista dos testes pulados. Reprova relatório ausente, ilegível ou vazio, arquivo da lista que nenhum shard rodou, arquivo em dois shards (ou duas vezes no mesmo), arquivo rodado que a lista não tem, shard além do número esperado e a lista ou a união sem o arquivo do `admin-workerd` (ou com ele sem nenhum teste aprovado), cujo projeto some em silêncio se não casar nenhum arquivo. `scripts/ci-unit-coverage.test.mjs` planta cada uma dessas quebras, e também confere no `ci.yml` a matriz exatamente 1..n, o mesmo n no nome, no comando e na guarda, o comando sem filtro, nenhum `continue-on-error`, os passos do job antigo e os dois passos novos no `static-checks` com o mesmo comando, condição e ordem, e o agregador com o nome exigido, os dois `needs` e `always()`.

**O que só roda no job estático.** Sem build, `apps/admin/src/access-mock-confinement.test.ts` pula, `scripts/workerd-db-confinement.test.mjs` pula os dois testes de pacote (`has a web build without the simulation` e `has a catalog build without the simulation`) e `apps/web/e2e-real/confinement.test.ts` lê uma lista vazia de pacotes. Nos shards eles continuam rodando assim (3 testes pulados a mais que no job único); o passo `Tests that read the build` roda os três de novo depois do `Build`, falha com `::error::` antes do vitest se não houver `.js` em `apps/admin/dist` (nível raiz), em `apps/web/dist` ou em `apps/catalog/dist` (em qualquer nível) e passa `E2E_REQUIRE_BUNDLES=1`, que reprova a falta de `apps/web/dist/polaris_web_local`. Teste novo que pule ou leia lista vazia sem o build entra na lista `BUILT_TEST_FILES` de `scripts/ci-unit-coverage.mjs` e no comando do passo: a guarda reprova o arquivo que sair do comando do passo, e o teste dela (`BUILT_TEST_FILES` literal) reprova o que sair da lista.

**Ordem aleatória.** O corte vem antes do embaralhamento: o `vitest` ordena os arquivos pelo sha1 do caminho e corta em partes iguais, sem a semente. Para repetir a ordem de um shard: `bun run test --shard=n/6 --sequence.seed=<semente>`.

### Conta dos três jobs depois da divisão

Medida de 17/12/2026 (coleta às 19:50Z), com a API de jobs do GitHub (`filter=all`, todas as tentativas de cada execução): duração do job (`started_at` a `completed_at`), p95 por interpolação linear, sobre toda execução do `ci.yml` que já tem o job `Static checks (lint, types, knip, build)`, isto é, as execuções posteriores à divisão. O grupo `Unit tests` junta os 3 shards (uma amostra por shard). A amostra é a maior disponível: de `pull_request`, 114 execuções/tentativas de 01:42Z a 19:45Z de 17/12; de `workflow_dispatch`, 29 de 03:50Z a 19:44Z do mesmo dia (as duas passam do mínimo de 25 da regra).

| Job | Evento | n | p50 | p95 | p95 × 1,3 | `timeout-minutes` antes → depois |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `Static checks (lint, types, knip, build)` | `pull_request` | 112 | 1,43 | 1,82 | 2,36 → 3 | 4 → **3** |
| `Static checks (lint, types, knip, build)` | `workflow_dispatch` | 29 | 1,40 | 1,63 | 2,12 → 3 | 4 → **3** |
| `Unit tests` (3 shards) | `pull_request` | 334 | 2,56 | 3,45 | 4,49 → 5 | 5 → **5** |
| `Unit tests` (3 shards) | `workflow_dispatch` | 87 | 2,60 | 3,63 | 4,72 → 5 | 5 → **5** |
| `Checks (lint, types, knip, build, tests)` | `pull_request` | 111 | 0,15 | 0,30 | 0,39 → 1 | 3 → **3** (exceção) |
| `Checks (lint, types, knip, build, tests)` | `workflow_dispatch` | 29 | 0,15 | 0,28 | 0,37 → 1 | 3 → **3** (exceção) |

Nenhuma das 143 execuções/tentativas coletadas do `Static checks` perdeu o cache de `node_modules` (as 141 da conta, mais a de conclusão `failure`, que parou no `Typecheck` depois da restauração, e a tentativa 2 da 50002484989, cópia da 1): em todas o passo `actions/cache` do cache do bun, que só roda quando o `node_modules` não é restaurado, ficou `skipped`. O p95 do `Static checks` acima, portanto, não inclui o `bun install --frozen-lockfile` de um PR que muda o `.bun-version`, o `bun.lock`, o `bunfig.toml` ou algum `package.json` (a chave `node-modules-…` do `.github/workflows/ci.yml` usa o hash deles), e a amostra não diz quanto esse job leva nesse caso nem se o teto de 3 min cobre.

Vale o maior dos dois eventos: a conta dá 3, 5 e 1 min. O teto do `Static checks` desce de 4 para 3 e o do `Unit tests` fica em 5, porque a conta dá o mesmo valor. **O do agregador fica em 3, uma exceção à conta:** ele baixa artefatos como o `shard-coverage`, que com 1 min foi cancelado duas vezes com todos os passos verdes (o comentário do job no `ci.yml`), e aqui o corte deixaria vermelho um check obrigatório. O maior job verde levou 1,87, 3,80 e 0,38 min.

Ficaram fora, por não serem amostra de duração: 5 shards de `pull_request` com conclusão `cancelled` bem abaixo do teto de 5 (de 2,30 a 2,78 min, o que é cancelamento por concorrência e não corte por tempo), e, em `pull_request`, 1 `Static checks` e 1 shard de `Unit tests` com conclusão `failure` e 3 agregadores vermelhos. Nenhum job foi cortado pelo teto, então não há piso a somar. Tentativa que o `Re-run failed jobs` copiou da anterior (mesmo início e mesma duração) conta uma vez.

p95 por shard (verdes): `pull_request` 3,43 (1/3), 3,58 (2/3) e 3,30 (3/3); `workflow_dispatch` 3,44, 3,70 e 3,20. **A meta de 3,5 min do shard não se cumpre em nenhum dos dois eventos: o shard 2/3 dá 3,58 e 3,70.** O p95 dos 3 shards juntos (3,45 em `pull_request` e 3,63 em `workflow_dispatch`) não é a métrica da meta. Nenhum p95 passa de 4 min, então o número de shards não muda; vale remedir quando houver mais amostra.

`node scripts/ci-timing.mjs --budget --runs 100 --workflow <ci.yml com o teto novo>` não acusa `Static checks (lint, types, knip, build)` nem `Unit tests` em nenhum evento. Acusa o grupo `Checks (lint, types, knip, build, tests)` em `workflow_dispatch` (n 100, p95 8,8 min contra o limite de 2,3, em 73 execuções): as 100 últimas execuções verdes desse evento ainda incluem as de antes da divisão, com o `Checks` como job único, e o grupo mistura as duas séries. O acuse só some quando as 100 execuções forem posteriores à divisão. Seguem acusados também, como antes, `e2e journeys on the real local stack` (nos dois eventos) e `Offline browser gate` (só em `workflow_dispatch`).

- Execução/tentativa de cada amostra de `pull_request` (114): 49952941660/1, 49957517490/1, 49957891184/1, 49963296180/1, 49967485497/1, 49974223978/1, 49974935205/1, 49975191403/1, 49975348063/1, 49976060144/1, 49979474850/1, 49980483225/1, 49981583787/1, 49981693909/1, 49981893109/1, 49983846076/1, 49984532728/1, 49984956043/1, 49985153777/1, 49989958217/1, 49990471227/1, 49990594912/1, 49990839259/1, 49991849672/1, 49995090921/1, 49995401449/1, 49996518210/1, 49996610939/1, 49998136827/1, 49998187949/1, 49998907080/1, 49999695764/1, 50001311527/1, 50002286419/1, 50002484989/1, 50002484989/2, 50002958753/1, 50003445906/1, 50003609465/1, 50006680330/1, 50007163620/1, 50010687787/1, 50012283153/1, 50012933305/1, 50013226899/1, 50014861385/1, 50016484472/1, 50019032258/1, 50019571574/1, 50019932625/1, 50021762974/1, 50022467019/1, 50022848550/1, 50024522745/1, 50024973876/1, 50027829146/1, 50031427580/1, 50031512948/1, 50031710015/1, 50033466624/1, 50034128987/1, 50035007736/1, 50037370230/1, 50037841055/1, 50037877201/1, 50042847680/1, 50043704262/1, 50044082423/1, 50044593678/1, 50046225924/1, 50047359447/1, 50049542646/1, 50050585214/1, 50051309269/1, 50058482571/1, 50058652823/1, 50058969429/1, 50063973370/1, 50064759033/1, 50065662175/1, 50066156167/1, 50069433681/1, 50075583739/1, 50076227237/1, 50076836846/1, 50077427415/1, 50082025888/1, 50082046132/1, 50089123628/1, 50091160181/1, 50093020129/1, 50094414943/1, 50098290545/1, 50102824313/1, 50104929684/1, 50106093344/1, 50106613092/1, 50107717698/1, 50108231349/1, 50112586401/1, 50114844965/1, 50116820923/1, 50123495945/1, 50123740026/1, 50123758275/1, 50124637569/1, 50130861488/1, 50131392848/1, 50132129003/1, 50133830582/1, 50133861057/1, 50138660037/1, 50140092653/1, 50141183797/1.
- Execução/tentativa de cada amostra de `workflow_dispatch` (29): 49970852445/1, 49975018642/1, 49982848125/1, 49984296524/1, 49986304903/1, 49990544881/1, 49994895745/1, 49999257013/1, 50003634383/1, 50011707262/1, 50021179944/1, 50026720493/1, 50033878751/1, 50039177802/1, 50044456119/1, 50049647864/1, 50056066070/1, 50063506211/1, 50069224217/1, 50075443504/1, 50081659308/1, 50097244604/1, 50098476688/1, 50110239912/1, 50116782879/1, 50122906551/1, 50128933529/1, 50134868466/1, 50140934206/1.
- Cada ID está em pelo menos um dos três grupos, e cada grupo usou as suas execuções verdes: `Static checks` 112 e 29, `Unit tests` 113 e 29 (com pelo menos um shard verde), `Checks` 111 e 29.

### Medida de 24 e 25/12 e a passagem para 4 shards

Medida de 25/12/2026 (coleta às 07:52Z), com a mesma regra de amostra da seção anterior: API de jobs do GitHub (`filter=all`, todas as tentativas), duração do job (`started_at` a `completed_at`), p95 por interpolação linear, p95 por shard sobre os verdes, tentativa copiada pelo `Re-run failed jobs` contada uma vez. A amostra são as execuções do `ci.yml` criadas desde 24/12 00:00Z (o último shard começou em 25/12 07:50Z), com 3 shards. Em minutos:

| Evento | Shard | n | p50 | p95 | p95 × 1,3 | maior verde | p95 com as cortadas como piso |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `pull_request` | 1/3 | 99 | 3,73 | 4,88 | 6,35 | 4,97 | 4,90 |
| `pull_request` | 2/3 | 101 | 3,58 | 4,72 | 6,13 | 4,78 | 4,72 |
| `pull_request` | 3/3 | 101 | 3,40 | 4,48 | 5,83 | 4,90 | 4,48 |
| `pull_request` | os 3 juntos | 301 | 3,55 | 4,75 | 6,17 | 4,97 | 4,78 |
| `workflow_dispatch` | 1/3 | 39 | 3,60 | 4,74 | 6,16 | 4,95 | 5,04 |
| `workflow_dispatch` | 2/3 | 40 | 3,54 | 4,77 | 6,20 | 4,97 | 4,77 |
| `workflow_dispatch` | 3/3 | 41 | 3,43 | 4,53 | 5,89 | 4,80 | 4,53 |
| `workflow_dispatch` | os 3 juntos | 120 | 3,50 | 4,73 | 6,15 | 4,97 | 4,78 |

O p95 de cada shard passa dos 4 min nos dois eventos, então a regra pede 4 shards. 5 shards foram cortados pelo teto de 5 min: 51709751100/1 (shard 1/3, 5,05), 51711005148/1 (shard 1/3, 5,00), 51735414996/1 (shard 1/3, 5,07), 51738616962/1 (shard 1/3, 5,17), 51738616962/2 (shard 1/3, 5,27). Ficaram fora, por não serem amostra de duração, os shards com `failure` e os cancelados por concorrência.

O passo `Unit tests` leva quase todo o shard: p50 3,10 e p95 4,30 min, contra p50 0,40 e p95 0,55 min do resto do job (nos 421 shards verdes). Se o passo encolher na proporção de 3 para 4, o shard fica em cerca de 3,67 min no p95: abaixo dos 4, mas ainda acima da meta de 3,5. É uma projeção, não uma medida; com 25 execuções verdes por evento em 4 shards, remeça.

- Execução/tentativa com ao menos um shard verde, `pull_request` (104): 51474230457/1, 51484971185/1, 51485419044/1, 51487841463/1, 51489780001/1, 51491367216/1, 51496096523/1, 51496365766/1, 51501914626/1, 51502101283/1, 51502929793/1, 51503847812/1, 51513130126/1, 51516057606/1, 51519858857/1, 51523232547/1, 51524699149/1, 51530966272/1, 51536183524/1, 51536500868/1, 51538975371/1, 51540192138/1, 51540415797/1, 51540967809/1, 51549494399/1, 51558219534/1, 51562995364/1, 51571339122/1, 51571695314/1, 51572882210/1, 51582393912/1, 51585330086/1, 51585351885/1, 51588428740/1, 51589954732/1, 51590985167/1, 51594437104/1, 51594581593/1, 51597571254/1, 51598487287/1, 51599282012/1, 51605124755/1, 51605853338/1, 51605853338/2, 51612015940/1, 51622475674/1, 51623294909/1, 51624034488/1, 51624275725/1, 51628277754/1, 51628394093/1, 51630608522/1, 51631801712/1, 51632570178/1, 51635645352/1, 51639270314/1, 51643707365/1, 51644211797/1, 51644867843/1, 51648260835/1, 51648650784/1, 51649990220/1, 51651210518/1, 51653208898/1, 51654139059/1, 51662265253/1, 51666120401/1, 51666318773/1, 51669225059/1, 51671653777/1, 51671727739/1, 51673771571/1, 51673824927/1, 51677051122/1, 51680880136/1, 51682057068/1, 51687219912/1, 51694043495/1, 51696724015/1, 51698074438/1, 51698449064/1, 51698918785/1, 51700831161/1, 51706244970/1, 51707193082/1, 51711005148/1, 51711795811/2, 51713216965/1, 51714216712/1, 51715514550/1, 51717926014/1, 51721051308/1, 51724764911/1, 51727896694/1, 51735414996/1, 51735414996/2, 51738831717/1, 51738863571/1, 51739040730/1, 51740913954/1, 51746847147/1, 51748227069/1, 51748390638/1, 51748660485/1.
- Execução/tentativa com ao menos um shard verde, `workflow_dispatch` (41): 51478374198/1, 51489067075/1, 51494425629/1, 51499533566/1, 51505306467/1, 51516759935/1, 51521961254/1, 51528010614/1, 51538901610/1, 51543726279/1, 51558498653/1, 51578916669/1, 51580489211/1, 51583528730/1, 51589375658/1, 51592879629/1, 51601678935/1, 51607820241/1, 51613637833/1, 51624491099/1, 51627713209/1, 51632560876/1, 51644678601/1, 51647992099/1, 51654039485/1, 51658439014/1, 51668263088/1, 51675503652/1, 51680760497/1, 51685431837/1, 51700814498/1, 51702823876/1, 51707033525/1, 51709751100/1, 51711788933/1, 51717503101/1, 51723575779/1, 51728714677/1, 51738616962/1, 51744966214/1, 51750408291/1.

### Medida de 25 e 26/12 e a passagem para 5 shards

Medida de 26/12/2026 (coleta às 12:10Z), com a mesma regra de amostra das seções anteriores: API de jobs do GitHub (`filter=all`, todas as tentativas), duração do job (`started_at` a `completed_at`), p95 por interpolação linear, p95 por shard sobre os verdes, tentativa copiada pelo `Re-run failed jobs` contada uma vez. A amostra é a maior disponível com 4 shards: todo job `Unit tests (shard n/4)`, do primeiro (25/12 08:08Z) ao último iniciado antes da coleta (26/12 11:55Z). As linhas de `push` entram porque passam do mínimo de 25; não mudam a conclusão. Em minutos:

| Evento | Shard | n | p50 | p95 | p95 × 1,3 | maior verde | p95 com as cortadas como piso |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `pull_request` | 1/4 | 88 | 3,43 | 4,41 | 5,73 | 4,62 | 4,43 |
| `pull_request` | 2/4 | 89 | 3,20 | 4,29 | 5,58 | 4,43 | 4,29 |
| `pull_request` | 3/4 | 88 | 3,30 | 4,24 | 5,51 | 4,42 | 4,25 |
| `pull_request` | 4/4 | 88 | 2,88 | 3,90 | 5,07 | 4,17 | 3,90 |
| `pull_request` | os 4 juntos | 353 | 3,20 | 4,29 | 5,58 | 4,62 | 4,32 |
| `workflow_dispatch` | 1/4 | 39 | 3,27 | 4,42 | 5,74 | 4,45 | 4,42 |
| `workflow_dispatch` | 2/4 | 39 | 3,13 | 4,21 | 5,47 | 4,40 | 4,21 |
| `workflow_dispatch` | 3/4 | 39 | 3,20 | 4,22 | 5,48 | 4,27 | 4,22 |
| `workflow_dispatch` | 4/4 | 39 | 2,83 | 3,77 | 4,90 | 4,00 | 3,77 |
| `workflow_dispatch` | os 4 juntos | 156 | 3,09 | 4,23 | 5,50 | 4,45 | 4,23 |
| `push` | 1/4 | 28 | 3,23 | 4,27 | 5,55 | 4,43 | 4,27 |
| `push` | 2/4 | 28 | 3,14 | 4,22 | 5,49 | 4,27 | 4,22 |
| `push` | 3/4 | 28 | 3,45 | 4,44 | 5,77 | 4,52 | 4,44 |
| `push` | 4/4 | 28 | 2,95 | 3,82 | 4,96 | 4,00 | 3,82 |
| `push` | os 4 juntos | 112 | 3,24 | 4,26 | 5,53 | 4,52 | 4,26 |

O p95 passa dos 4 min nos shards 1/4 a 3/4 de `pull_request` e `workflow_dispatch`, então a regra pede 5 shards; o teto fica em 5 min. Dois shards foram cortados pelo teto: 51871319867/1 (shard 3/4, 5,27) e 51939278371/1 (shard 1/4, 5,25). Ficaram fora, por não serem amostra de duração, os 103 shards cancelados abaixo do teto (concorrência). Nenhum shard de 4 terminou em `failure`.

**Por que a projeção de 3,67 min não se cumpriu.** Os números abaixo saem da API de jobs, do log de cada shard verde (linhas `Test Files` e `Duration` do `vitest`) e, onde diz "por arquivo", dos relatórios `json` dos shards.

- **A base já estava velha.** A janela de 24 e 25/12 pegava uma suíte em crescimento (a `main` foi de 2517 para 2681 arquivos `*.test.{ts,tsx,mjs}` ao longo de 24/12): o passo `Unit tests` dava p95 4,30 min nela, e 4,50 só nas execuções de 3 shards de 25/12 (143 verdes).
- **A suíte cresceu.** Por execução com todos os shards verdes (medianas):

  | Período | Execuções | Arquivos | Soma do passo nos shards (s) |
  | --- | ---: | ---: | ---: |
  | 25/12, 3 shards | 44 | 2696 | 610 |
  | 25/12 até 18:00Z, 4 shards | 50 | 2743 | 646 |
  | 25/12 das 18:00Z em diante | 31 | 2786 | 697 |
  | 26/12 | 73 | 2844 | 711 |

  Um run de cada dia, os dois de `push`: 51771401362 (25/12 10:35Z, `0ec30df41`) e 51930646357 (26/12 09:51Z, `d445db809`). Arquivos 2728 → 2861 (+4,9%); soma do passo 659 → 720 s (+9%); passo por shard 140, 144, 186 e 189 s → 192, 144, 246 e 138 s. Por arquivo, os 2728 comuns somam 541 → 534 s de teste e os 133 novos, 110 s: 4,9% mais arquivos, cerca de 20% mais tempo de teste.
- **Máquina mais lenta: não dá para separar.** A imagem do runner é a mesma (`ubuntu-24.04` 20261129.29.1) nas 198 execuções da tabela, e no par os arquivos comuns não ficaram mais lentos. Em amostras de 8 execuções por período, porém, os mesmos arquivos somaram 5,3% a mais nas de 4 shards de 25/12 (até 18:00Z) que nas de 3 shards, e mais 2,1% nas de 26/12. A variação entre runners é maior que isso: nos 8 shards do par, o tempo por arquivo foi de 0,79 a 1,36 vez o dos mesmos arquivos em outras execuções (mediana das razões de cada shard).
- **Preparação do job: não mudou.** O job fora do passo `Unit tests` deu p95 0,53 min com 3 shards (25/12) e 0,52 com 4.
- **Cortar em 4: sem custo extra visível.** Em execuções de tamanho igual (2701 a 2729 arquivos), a soma do `vitest` deu 652 s na mediana com 3 shards (21 execuções, 544 a 720) e 618 s com 4 (11, 553 a 674).
- **O que não deu para separar.** O relatório por arquivo só traz o tempo dos testes; `import` (mediana por período de 42% a 46% do tempo somado) e `environment` (14%) vêm do `vitest` como percentual do shard, então não se sabe quanto cada arquivo novo custa neles. O log não diz o processador do runner.

**Para 5 shards (projeção, não medida).** Se o passo de cada job encolher na proporção de 4 para 5 e o resto ficar igual, o p95 por shard de `pull_request` de 26/12 (42 verdes por shard) fica entre 3,32 e 3,67 min: abaixo dos 4, mas o mais lento acima da meta de 3,5. A folga é pequena perto do crescimento de um dia (a soma do passo subiu 9% no par acima); com 25 execuções verdes por evento em 5 shards, remeça.

- Execução/tentativa com ao menos um shard verde, `pull_request` (91): 51752694560/1, 51761071642/1, 51765176298/1, 51772431754/1, 51772872235/1, 51776305958/1, 51776718243/1, 51778452350/1, 51778617290/1, 51782905978/1, 51783155288/1, 51784707656/1, 51789464133/1, 51790645751/1, 51792040358/1, 51792487258/1, 51793347701/2, 51793432442/1, 51798665308/1, 51798747503/1, 51801154149/1, 51803115304/1, 51803787961/1, 51803915074/1, 51812958387/1, 51813094922/1, 51813205500/1, 51814081804/1, 51814745341/1, 51821591075/1, 51824044307/1, 51824441362/1, 51828668662/1, 51828895923/1, 51829154792/1, 51836438565/1, 51837834406/1, 51838777340/1, 51839475083/1, 51843674212/1, 51847360653/1, 51855746774/1, 51856442726/1, 51857599821/1, 51859957386/1, 51862021947/1, 51864317802/1, 51870954284/1, 51871319867/1, 51871319867/2, 51872033225/1, 51874853544/1, 51875993912/1, 51876684708/1, 51885325915/1, 51888058219/1, 51890034773/1, 51890161482/1, 51891757412/1, 51892384971/1, 51895380725/1, 51896317805/1, 51900230763/1, 51900864762/1, 51901899962/1, 51903574100/1, 51905731198/1, 51909417843/1, 51910044601/1, 51912585881/1, 51913880358/1, 51915320272/1, 51915564906/1, 51920047356/1, 51920910214/1, 51922597832/1, 51924234911/1, 51925041969/1, 51925922821/1, 51927301095/1, 51932288575/1, 51933402539/1, 51935498283/1, 51938213679/1, 51938835944/1, 51939278371/1, 51939278371/2, 51941434802/1, 51942603811/1, 51943155450/1, 51944071285/1.
- Execução/tentativa com ao menos um shard verde, `workflow_dispatch` (39): 51768262487/1, 51778730054/1, 51779310108/1, 51781145849/1, 51787747168/1, 51793340780/1, 51795046097/1, 51801185700/1, 51805667233/1, 51816051174/1, 51817994882/1, 51824601910/1, 51829615350/1, 51833281940/1, 51837428533/1, 51841489679/1, 51846236923/1, 51850372124/1, 51860026233/1, 51863385237/1, 51863401267/1, 51864598881/1, 51869031341/1, 51875079245/1, 51878982927/1, 51887396520/1, 51893867247/1, 51897557084/1, 51901189321/1, 51905823707/1, 51909553157/1, 51915244408/1, 51917419239/1, 51924159835/1, 51928146165/1, 51931356799/1, 51936652062/1, 51939234473/1, 51940944450/1.
- Execução/tentativa com ao menos um shard verde, `push` (28): 51771401362/1, 51784101663/1, 51790803899/1, 51797504300/1, 51804249461/1, 51808700959/1, 51820972873/1, 51827649240/1, 51832518173/1, 51836171475/1, 51840844716/1, 51844980255/1, 51849061224/1, 51853694640/1, 51867786466/1, 51871687656/1, 51878326341/1, 51882068050/1, 51890656799/1, 51896968056/1, 51900602788/1, 51903743060/1, 51908962231/1, 51922043976/1, 51926854968/1, 51930646357/1, 51933873518/1, 51943542560/1.

### Medida de 29/12 e a passagem para 6 shards

Medida de 29/12/2026 com a API de jobs do GitHub, nas 60 últimas execuções completas do `ci.yml` com 5 shards (desde 28/12 19:55Z): 248 jobs `Unit tests` verdes, p95 por shard de 240 a 278 s (4,00 a 4,63 min) e de 264 s (4,40 min) no conjunto, com o teto em 300 s. Pelo menos três jobs foram cortados pelo teto, fora dos 248 verdes: 52383705984 (parte 2/5, 322 s), 52403498328 (parte 1/5, 318 s) e 52453759758 (parte 4/5, 314 s). Ao contrário das medidas anteriores, esta não separa por evento nem lista as execuções da amostra. Uma segunda leitura, sobre 14 execuções da mesma janela (28/12 20:55Z a 29/12 05:11Z, 70 jobs verdes), deu p50 189 s e p95 262 s, com 10 jobs acima de 240 s: o passo `Unit tests` com p95 de cerca de 235 s e o resto do job com p95 de 30 s. No job cortado aos 322 s, 83 s foram fora do passo de testes (só restaurar o cache levou 31 s e o `setup-node`, 20 s). O p95 do conjunto passa dos 4 min, então a regra pede 6 shards; o teto fica em 5 min.

**Para 6 shards (projeção, não medida).** Se o passo de testes encolher na proporção de 5 para 6 e o resto do job ficar igual, o p95 do conjunto fica em cerca de 225 s (3,75 min): abaixo dos 4, mas acima da meta de 3,5. Pela mesma conta, a parte mais lenta (278 s) iria a cerca de 237 s (3,95 min), quase no gatilho. A projeção de 5 shards não se cumpriu (3,32 a 3,67 min projetados contra 4,40 medidos no conjunto), então, com 25 execuções verdes por evento em 6 shards, remeça.

**`maxWorkers: 4` no shard, medido em 29/12/2026 e não adotado.** O padrão do Vitest no runner de 4 vCPU são 3 processos. Com `maxWorkers: 4`, 18 jobs `Unit tests` verdes em 3 execuções (52592413981, 52596384767 e 52600103233) deram p50 165 s e p95 207 s na duração do job; as outras branches na mesma janela, 36 jobs verdes, p50 154 s e p95 235 s. O p50 não caiu, então ficou o padrão. A amostra é pequena e o runner varia: a medida não mostra que 4 processos são piores. Esses percentis são o valor na posição da lista ordenada; por interpolação linear, como no resto deste runbook, são p50 162,5 s e p95 207 s nos 18 jobs e p50 153,5 s e p95 221,5 s nos 36. A medida não gravou as execuções das outras branches; estas seis reproduzem os números: 52595182081, 52596865790, 52597085894, 52600415981, 52601341554 e 52603192315 (desta, os jobs são os da tentativa 2, iniciada depois das execuções com 4 processos).

### Orçamento dos jobs `e2e journeys on the real local stack` e `Offline browser gate`

Mesma regra (p95 do job × 1,3, arredondado para cima ao minuto, o maior dos dois eventos; no `Offline browser gate` a amostra é cada shard), sobre as 100 últimas execuções verdes de cada evento, o teto de `--runs`, a maior amostra disponível. Com 40 execuções, o p95 × 1,3 do `Offline browser gate` dá 24; com 100, dá 25, e um orçamento de 24 deixaria o p95 das 100 acima de 24 ÷ 1,3 (18,46 min). Por isso o `--budget` só acusa esse caso com `--runs 100`: com 40 execuções ele aceitaria o 24. O orçamento só sobe com a decisão de quem revisa (regra acima); o `timeout-minutes` do `ci.yml` é o da tabela abaixo.

| Job | `timeout-minutes` |
| --- | ---: |
| `e2e journeys on the real local stack` | 21 |
| `Offline browser gate` (cada shard) | 25 |

`e2e journeys on the real local stack` roda só em `pull_request` e `workflow_dispatch` e não tem shards.

## Tempo por arquivo de teste

Com `CI` definido, as duas configs do Playwright (`playwright.pwa.config.ts` e `playwright.offline-poc.config.ts`) acrescentam o reporter `json`, que grava `apps/web/test-timings/timings-<nome>.json`. A pasta não é `test-results/`: o Playwright a esvazia no começo de cada execução, e o segundo comando do shard apagaria o arquivo do primeiro. Cada shard do gate de navegador sobe a pasta como o artefato `playwright-timings-shard-<n>` (retenção de 3 dias), pelo passo `upload-artifact` do job `offline-poc-browser-part`, e o job `shard-coverage` baixa os mesmos artefatos (`pattern: playwright-timings-shard-*`) para conferir a cobertura dos shards. Uma execução anterior ao passo não tem o artefato, e `--durations <id>` não acha nada nela.

```sh
node scripts/ci-timing.mjs --durations <id-da-execucao | pasta> [--out ci/test-durations.json]
```

Com um id, baixa os artefatos da execução (precisa de `GITHUB_TOKEN`); com uma pasta, lê os `timings-*.json` dela. Soma a duração por arquivo, projeto e suíte (`pwa` ou `offline-poc`), contando todas as tentativas e dando cada teste ao arquivo da suíte de topo do relatório, a unidade que o plano dos shards reparte, e não ao `spec.file` onde o `test()` foi chamado (um auxiliar como `e2e/reflow.ts` cria testes de ~20 specs), e grava `ci/test-durations.json` ordenado e sem relógio, de modo que os mesmos relatórios dão sempre o mesmo arquivo. Use os relatórios de uma execução só: somar execuções diferentes soma o tempo delas.

O `ci/test-durations.json` versionado vem da execução 52495993322 do CI (`workflow_dispatch`, head 30d628a7, verde, com a suíte toda e os 10 artefatos `playwright-timings-shard-N`; 392 linhas arquivo × projeto, 214 arquivos, contados por suíte). A anterior, de 46752651749 (02/12), ficou velha: `ui-visual.e2e.ts` passou de 8,1 para 24,3 min de teste somado, `ui-sem-caixa-alta.e2e.ts` de 10,7 para 14,8, e 39 arquivos listados não tinham tempo. O plano estimava as 10 partes iguais, mas em 4 suítes completas verdes de 29/12 os testes das partes levaram de 12,3 a 22,4 min, e na execução 52512005627 a parte 7 de 10 foi cortada no teto de 25 min nas 2 tentativas. Regere-o com o comando acima sobre uma execução verde mais recente quando a distribuição dos testes mudar: o plano dos shards lê esse arquivo.

## Reparto dos shards por tempo

O gate de navegador não usa mais o `--shard` do Playwright, que corta a lista de testes em fatias contíguas sem olhar o tempo (e põe o mesmo arquivo em dois shards). O job `shard-plan` (`Offline browser gate (plan)`) lista os testes de cada config com os mesmos projetos que os shards rodam e chama `scripts/ci-shard-plan.mjs`:

```sh
node scripts/ci-shard-plan.mjs --shards 12 --list offline-poc=list-offline-poc.json --list pwa=list-pwa.json [--durations ci/test-durations.json] [--workers <suíte>=<n>] [--out plan.json]
node scripts/ci-shard-plan.mjs --filters plan.json --shard 2 --suite pwa
```

A unidade é o arquivo, com todos os projetos dele. O peso de um arquivo é a soma dos seus tempos nos projetos em que ele está listado, dividida pelos workers da sua config (`config.workers` do `--list`, que no CI é o mesmo número dos shards: 3 no `offline-poc`, 4 no `pwa`): no run 44835784977 a parede de cada suíte num shard foi a soma dos testes dividida por 2,85 a 2,91 com 3 workers e por 3,6 a 3,94 com 4. Os arquivos vão do mais pesado ao mais leve, cada um para o shard com menos peso até ali (LPT; no empate de peso, vai para o shard com menos arquivos e, se ainda empatar, para o de número menor). Arquivo listado sem tempo entra com a mediana dos tempos conhecidos e aparece em `untimed` no plano; arquivo do `test-durations.json` que a lista não tem mais fica de fora. A segunda forma imprime, uma por linha, os argumentos do `playwright test` do shard e da suíte: o CLI lê cada argumento como expressão regular sobre o caminho absoluto, então o filtro é ancorado na pasta de testes e no fim (`//e2e-pwa/home\.e2e\.ts$/`), e um `home.e2e.ts` solto pegaria também `dashboard-home.e2e.ts`. Suíte sem arquivo num shard não roda nele.

Para simular o plano fora do CI, rode o `--list` das duas configs com `CI=true` e passe `--workers offline-poc=3 --workers pwa=4` (a máquina local tem outro número de núcleos). O número de shards é o `SHARDS` do job `shard-plan` no `ci.yml` (12; eram 10 até 29/12/2026); o script não fixa o K. Com o `test-durations.json` acima e 10 shards, a parede estimada era a mesma em todos (diferença de 0,1% da mediana): 15,7 min, sobre 157,3 min de testes divididos pelos workers. O medido no run 52526079356 (29/12/2026, com esses tempos e 10 shards) foi de 14,7 a 21,7 min por parte, na duração do job inteiro, que inclui o preparo. A preparação e o pé do job (checkout, cache, Chromium, envio dos artefatos, cerca de 1,5 min por shard) não entram na estimativa e se somam em cada shard. Passou-se de 8 para 10 porque o ganho do shard mais lento foi de 2,2 min (limite combinado: 1,5 min); a estimativa por K e os minutos faturados estão na descrição do PR que fez a troca. Regra para mexer no K de novo: compare o ganho do shard mais lento com o custo de 1,5 min a mais por shard nos minutos somados. No run 44835784977, com o `--shard`, a soma das duas suítes por shard foi de 17,8 a 29,3 min.

**De 10 para 12 shards (29/12/2026).** Medida, pela API de jobs: nas suítes completas de 28/12 23:20Z a 29/12 12:52Z a parte mais longa levou em geral de 19 a 24 min, com o `timeout-minutes` em 25; no run 52512005627 a parte 7 foi cortada no teto em 2 tentativas. Com os tempos renovados (run 52526079356) a mais longa ainda levou 21,7 min: renovar os tempos melhora o reparto, mas a variação das máquinas do GitHub não deixa folga. Numa simulação sobre 4 suítes de 29/12, a pior parte, em teste dividido pelos workers, cai de 15,6 a 16,9 min com 10 shards para 13,1 a 14,1 com 12: ganho de 2,3 a 2,8 min, acima do 1,5 min da regra acima. **O efeito com 12 é projeção, não medida.** No plano da suíte toda gerado em 29/12 (215 arquivos, um ainda sem tempo, contado pela mediana), a parede estimada por shard vai de 15,8 min com 10 (o arquivo a mais explica a diferença para os 15,7) para 13,1 a 13,2 min com 12. Remeça depois das primeiras suítes completas com 12.

O job `shard-coverage` (`Offline browser gate (shard coverage)`) roda `scripts/ci-shard-coverage.mjs` depois dos shards, mesmo quando um deles falhou, e entra no agregado `Offline persistence browser gate`:

```sh
node scripts/ci-shard-coverage.mjs --plan plan.json --list offline-poc=list-offline-poc.json --list pwa=list-pwa.json --reports <pasta com playwright-timings-shard-<n>/timings-<suíte>.json>
```

Se o plano tem um shard só (PR que seleciona um spec), o `download-artifact` por padrão grava o `timings-<suíte>.json` direto na pasta, sem o nível `playwright-timings-shard-<n>/`: a guarda lê esses arquivos soltos como o shard único do plano. Com mais de um shard, arquivo solto não diz de qual é e fica de fora (o relatório que falta é acusado).

Ele reprova, com uma linha que diz o arquivo ou a contagem (num PR com seleção, compara com os arquivos selecionados: [o PR roda só o selecionado](#o-pr-roda-só-o-selecionado)): arquivo do `--list` fora do plano, arquivo do plano fora do `--list`, arquivo em dois shards, shard sem o `timings-<suíte>.json` de uma suíte que tinha arquivos, shard que rodou arquivo de outro, e diferença entre os testes executados (com ao menos um resultado no relatório; o pulado por modificador conta, o que a execução não alcançou não) e os do `--list`, por suíte, arquivo e projeto. O plano, as listas e os relatórios ficam nos artefatos `shard-plan` e `playwright-timings-shard-<n>` do run.

## Mapa de cobertura dos e2e e seletor de specs

`e2e/coverage-map.mjs` diz que specs um diff pode quebrar; `scripts/ci-select-specs.mjs` lê a lista de arquivos do diff (argumentos ou entrada padrão) e imprime `{ "full": boolean, "specs": [...], "motivo": "..." }`. O job `shard-plan` o chama em todo pull request ([o PR roda só o selecionado](#o-pr-roda-só-o-selecionado)).

```sh
git diff --name-only origin/main...HEAD | node scripts/ci-select-specs.mjs
node scripts/ci-select-specs.mjs --diff HEAD^1 HEAD --out selection.json
```

A segunda forma é a do CI: lê o diff no git e sai sempre com 0 e uma seleção. `CI_FULL=true`, `workflow_dispatch`, `push`, falha do `git diff` e falha do seletor dão `full: true`.

Como decide, na ordem:

1. Diff vazio, ou qualquer arquivo que força a suíte toda, ou qualquer arquivo que nenhum par do mapa nomeia: `full: true` (falha segura). Forçam: `package.json`, `bun.lock`, os configs do Playwright, do Vite, do TypeScript e do Biome, `.github/`, `apps/web/src/{app-shell,lib,ui,offline,styles}/`, `apps/web/worker/`, `packages/{contracts,domain}/` e os helpers e fixtures das pastas `e2e*/` (um spec e a baseline do `ui-visual` não são helper).
2. Senão, cada arquivo escolhe os specs do primeiro par do mapa cujo glob o casa; um spec alterado entra na própria lista. Texto (`.md` de `docs/` e `doc/`, `*.md` da raiz, `.md` das skills), teste unitário de `src/` fora dos diretórios que forçam e spec apagado selecionam nenhum spec.

O mapa tem duas metades que o teste `scripts/ci-select-specs.test.mjs` confere contra o código: `SPEC_SCREENS` (as telas que cada spec abre, conferidas só contra os endereços escritos no arquivo e nos helpers dele: uma tela alcançada só por clique precisa ser declarada à mão) e `FILE_SCREENS` e `DIRECTORY_SCREENS` (as telas cujos imports alcançam o arquivo ou o diretório, conferidas contra o grafo de imports). O mesmo teste exige que todo spec que o `playwright test --list` dos três configs mostra esteja no mapa, que todo glob case um arquivo versionado e que todo spec citado exista. Spec novo: acrescente-o a `SPEC_SCREENS`. Arquivo de tela novo: sem entrada em `FILE_SCREENS` ele usa as telas do diretório, que é o lado seguro.

## O PR roda só o selecionado

No pull request, o job `shard-plan` faz o checkout com `fetch-depth: 2`, roda `node scripts/ci-select-specs.mjs --diff HEAD^1 HEAD --out apps/web/shard-plan/selection.json` (o commit testado contra o primeiro pai, a base do merge) e passa o arquivo ao plano: `scripts/ci-shard-plan.mjs --selection selection.json`. O plano reparte pelo tempo (LPT) só os arquivos que a seleção nomeia, pelo caminho do repositório (`apps/web/e2e/…`, `apps/web/e2e-pwa/…`), e usa no máximo um shard por arquivo, para nenhum shard subir só para não rodar nada. Os specs do `e2e-real` não entram no gate de navegador: o job `e2e-real` segue as suas próprias regras.

| Situação | O que roda no gate de navegador |
| --- | --- |
| PR cujo diff o mapa alcança | só os specs da seleção, repartidos em até 12 shards |
| PR que força a suíte toda (código compartilhado, helper de e2e, `.github/`, dependências) ou que toca caminho fora do mapa | tudo, como antes |
| `workflow_dispatch`, `inputs.full` ou etiqueta `suite-completa` (`CI_FULL=true`) | tudo |
| push na `main` | o gate não roda (como antes) |
| seleção ilegível, `git diff` ou seletor com falha | tudo (falha segura: arquivo ausente, quebrado ou de formato desconhecido é `full`) |
| seleção sem nenhum arquivo do gate (só texto, teste unitário, spec do `e2e-real` ou spec apagado) | os shards pulam de propósito |

O plano guarda a seleção (`selection`) e a pasta de cada suíte no repositório (`repoDirs`). A guarda `shard-coverage` compara com isso: todo arquivo selecionado está em exatamente um shard e todo teste dele executou; arquivo planejado que a seleção não pede, ou que o `--list` não tem, reprova; spec selecionado numa pasta de suíte que nenhuma lista tem (caminho que o plano não soube pôr, ou arquivo sem nenhum teste) reprova em vez de a seleção encolher para nada: o conserto é do spec ou do mapa. Com a etiqueta `suite-completa` (`CI_FULL=true`) a seleção é `full`, o plano leva todos os arquivos e `unlisted` fica vazio, então a guarda passa: a execução completa não tem seleção a conferir. O agregado `Offline persistence browser gate` aceita os shards pulados só quando o evento é `pull_request`, `CI_FULL` não é `true`, o plano e o `shard-coverage` passaram e o plano selecionou 0 arquivos; a regra de `CI_FULL` (só `success`) vem antes e continua valendo.

**A suíte completa antes do merge é do automerge, não do workflow.** Nada no `ci.yml` a dispara sozinho. Com a chave ligada, o PR parcial verde não basta para mesclar: o automerge dispara o `workflow_dispatch` com `full` no head atualizado com a `main` e só mescla com ele verde (a chave `SUITE-COMPLETA` do script do automerge, fora do repositório). Sem a chave ligada, o PR mescla só com a suíte parcial: não aplique o `ci.yml` desta mudança com a chave desligada.

**Forçar tudo num PR.** Ponha a etiqueta `suite-completa` antes do push (o `CI_FULL` é lido do evento do run; um run já feito não relê a etiqueta) ou dispare `Actions › CI › Run workflow` com `full` marcado.

**Guarda por endereço literal.** O mapa só sabe que um spec abre uma tela pelos endereços escritos nele (`SCREEN_ROUTES`); uma tela alcançada só por clique, sem endereço escrito, passa sem guarda. Nenhum spec está assim hoje, e não há guarda por `page.url()`: quem mescla pelo automerge é a suíte completa (fora dele, ver [ADR 0060](../adr/0060-ci-economico-em-minutos.md)), então uma seleção que erra custa uma rodada vermelha no dispatch (o tempo de uma suíte completa), e não um defeito na `main`. Se aparecer spec assim, declare a tela à mão em `SPEC_SCREENS`.

**Medida (execução local, `ci/test-durations.json`, 10 shards, o mapa e as listas da `main` de 21/11).** A "parede" é a soma dos testes de cada arquivo dividida pelos workers da suíte, somada nos shards, sem os ~1,5 min de preparo por shard.

| PR mesclado em 20/11 | Diff | Arquivos de spec | Soma das paredes | Shard mais lento |
| --- | --- | ---: | ---: | ---: |
| suíte toda | | 151 | 228,1 min | 22,8 min |
| #1218, foco do Tentar novamente (Histórico, Estoque) | 4 arquivos de `inventory/` e `sales/` | 70 | 120,0 min | 12,0 min |
| #1139, faixa sem conexão de Formas de receber | `payment-profiles/` e `DESIGN.md` | 61 | 104,1 min | 10,5 min |
| #1206, aviso de venda de ontem | `sales/sale-draft-bar` | 56 | 101,7 min | 10,4 min |

Uma tela só alcança metade da suíte: os specs que andam por todas as telas (guardas de interface, reflow, regressão visual) entram em qualquer mudança de tela. Reduzir isso é mudar o mapa, não a ligação.

## O job de gates de PostgreSQL pula quando o PR não alcança o banco

`scripts/ci-changed.mjs` imprime também `database=true|false`, a saída `database` do job `changes`. É falsa só quando todo caminho do diff está na lista `DATABASE_IRRELEVANT`: prosa (`docs/`, `doc/`, `*.md`, menos os de `.github/`) e o código de cliente de `apps/web/src/` que nenhum gate importa (fora de `server/`, `offline/`, `lib/`, `home/home-inventory.ts`, `catalog/thumbnail-*`, `pwa/update-model.ts` e `ui/date-values.ts`, que os gates, o Worker e o servidor importam; o teste `scripts/ci-changed.test.mjs` lê o grafo de imports desses pontos de partida, os `*.workerd-db.test.*` incluídos, e reprova se um deles alcançar um arquivo da lista). Todo o resto roda: `packages/db/**`, `packages/domain/**`, `apps/*/src/server/**`, `apps/web/worker/**`, `package.json`, `bun.lock`, `.github/**` e **qualquer caminho que o script não classifica** (desconhecido = roda). Lista de arquivos desconhecida (`git diff` falhou), `workflow_dispatch` e `CI_FULL=true` (etiqueta `suite-completa` ou `full` marcado) imprimem `database=true`.

Os jobs `PostgreSQL 18 gates (main)`, `PostgreSQL 18 gates (definer-hardening)` e o coletor `PostgreSQL 18 gates` (ver [os gates em dois jobs](#os-gates-de-postgresql-em-dois-jobs)) só pulam com `event_name == 'pull_request'` e `database == 'false'` (qualquer outro valor, inclusive vazio, roda); em `push` na `main`, `workflow_dispatch` e `full=true` roda sempre, e a suíte completa antes do merge roda todos os jobs. Job pulado por condição aparece como `skipped` e o GitHub o conta como satisfeito num check obrigatório: o pulo é a decisão do `changes`, não uma aprovação do job. O motivo fica no resumo do run (o passo `Why the PostgreSQL gates were skipped` do job `changes`, com o motivo e a lista de arquivos lidos) e no log do `ci-changed`. O `changes` falhar não pula o job (`needs.changes.result != 'success'` roda), como nos outros jobs condicionados.

Ensaio sem CI: com a lista de arquivos de um PR (`gh pr view <n> --json files -q '.files[].path'`), importe `classifyChanges` de `scripts/ci-changed.mjs` e leia `.database`; `CI_FULL=true node scripts/ci-changed.mjs` mostra o caso da suíte completa.

## Os gates de PostgreSQL em dois jobs

O piso do job de gates era a série: o fuzz de 240 grafos do `definer-hardening` (~45 s mais 16 a 60 s) depois da fase paralela. O `definer-hardening` roda agora no job `PostgreSQL 18 gates (definer-hardening)`, com um PostgreSQL 18 próprio e em paralelo ao `PostgreSQL 18 gates (main)`, que fica com o resto da suíte `ci` (a fase paralela em 4 cópias e as outras séries). O job `PostgreSQL 18 gates` é o coletor: verde só com os dois, e é o nome que os deploys exigem. Nada saiu: o fuzz tem os mesmos 240 grafos, nenhum timeout subiu (hoje, pela regra do `timeout-minutes` acima, `PostgreSQL 18 gates (definer-hardening)` tem 4 min e `PostgreSQL 18 gates (main)` tem 6 min) e nenhum teste foi pulado.

```sh
bun run --filter @polaris/db gates:ci                    # a suíte inteira, num job só (local e a prova de liberação em Neon; o CI roda as duas metades abaixo)
bun run --filter @polaris/db gates:ci-database           # o job principal
bun run --filter @polaris/db gates:ci-definer-hardening  # o job do definer-hardening
```

As suítes saem de `CI_SEPARATE_JOBS` (`packages/db/scripts/gate-runs.ts`): um gate entra ali para sair do job principal; gate novo em `ci` cai no principal. A guarda de `gate-runs.test.ts` lê os comandos `gates:ci*` do `ci.yml` e reprova se a união dos jobs não for exatamente a lista `ci` (gate sem job ou em dois). A primeira linha da saída do executor, `--- N gates selected (<suítes>): <nomes>`, e o resumo final listam o que cada job rodou: a união das duas listas é a lista da `ci`.

**Parede dos gates de PostgreSQL.** `node scripts/ci-timing.mjs` imprime `Parede dos gates de PostgreSQL`: do início do primeiro job `PostgreSQL 18 gates (...)` ao fim do último, sem a espera do primeiro job (a espera do segundo entra na parede; antes da divisão, o tempo do job único). Uma execução com um dos jobs cancelado entra só com o outro e subestima a parede. A espera por runner aparece na coluna `Espera` de cada job: num pull request que aciona tudo, o `ci.yml` pede até 25 jobs ao mesmo tempo (12 shards do `Offline browser gate`, 6 de `Unit tests`, os 2 jobs de gates de PostgreSQL, `Static checks`, `e2e journeys on the real local stack`, `Catalog CSP browser test`, `Lighthouse` e, quando há mudança de dependência, `Dependency audit`), acima dos 20 jobs simultâneos do plano Free. O segundo job de gates entra nessa conta (o coletor pede runner depois), então com a fila cheia o segundo job começa mais tarde e o ganho some.
