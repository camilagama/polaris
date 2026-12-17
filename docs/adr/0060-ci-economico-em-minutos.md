---
status: accepted
---

# CI econômico em minutos do GitHub Actions

## Contexto

O repositório é privado, então cada job do CI consome minutos da conta dona e o GitHub cobra cada job **arredondado para cima ao minuto**. Em 6 a 15/10/2026 foram 201 execuções e 1.295 jobs: 1.146 minutos de tempo real, mas cerca de 1.890 minutos cobrados (perda de ~39% só com arredondamento, porque os checks leves duram de 20 a 90 segundos). O gate de navegador sozinho foi 30% (576 minutos, ~9 por execução: 468 s só no `test:offline-poc`, que roda dois projetos em série) e cada merge repetia na `main` tudo o que o pull request já tinha provado. Em 15/10 o Actions parou de iniciar jobs ("pagamentos recentes falharam ou o limite de gastos precisa aumentar"): a economia de minutos virou requisito, não otimização.

## Decisão

- **Os checks leves viram um job só** ("Checks"): lint, formato, fronteiras, drift de migration, tipos, knip, build e testes unitários compartilham checkout, instalação e cache. Cada passo roda mesmo se um anterior falhar (`!cancelled()` e instalação concluída), então uma execução continua mostrando todos os problemas, e o job falha se qualquer um falhar. Nenhum check foi removido nem afrouxado.
- **O gate de navegador só roda quando algo que ele exercita mudou.** Um job curto (`changes`, cerca de um minuto) compara o commit testado com seu primeiro pai (a base do merge do pull request) e classifica os arquivos em `scripts/ci-changed.mjs`, com testes: só prosa (`docs/`, `doc/`, `*.md`), só o pacote de banco (`packages/db/`) ou só o servidor, o Worker e os scripts de gate do app web (`apps/web/src/server/`, `apps/web/worker/`, `apps/web/scripts/`) ou só o app Admin (`apps/admin/`) ou só os scripts de operação listados um a um em `OPERATIONS_FILES` (smoke e isolamento do staging, verificadores de build, workflow e SHA implantado de produção, o verificador do workflow de backup e as listas de chaves públicas que ele confere (`ops/backup/recipients-production.txt` e `ops/backup/recipients-staging.txt`), a prova de que o build de produção não carrega laboratório, o guarda de produção do Admin e o módulo neutro de wrangler que eles usam, compatibilidade de migration, o teste de número de ADR repetido, relatório de testes instáveis, aparelhos reais e o workflow `deploy-staging.yml`; emenda de 24/10/2026, porque o gate custa 22 a 27 minutos; emenda de 17/11/2026: o verificador do workflow de backup, que lê só o arquivo do workflow e o cliente nunca importa, as duas listas de chaves de `ops/backup/` (só o workflow, o `scripts/backup/seal.sh` e o teste do verificador as leem) e a enumeração completa de `OPERATIONS_FILES`) não aciona o gate: ele serve o bundle estático do cliente e responde às chamadas `/rpc` com `page.route`, então nada disso roda nele e o cliente nunca os importa (para o Admin e para a lista de scripts, `scripts/ci-changed.test.mjs` lê o grafo de imports, as configs do Playwright e o código do gate e falha se `apps/web`, `apps/catalog` ou `packages/` passarem a usá-los; `scripts/workerd-*` ficam fora da lista porque as configs do Vitest dos apps importam o harness); qualquer outra coisa, inclusive o próprio workflow e o script, aciona. Se a classificação falhar, o gate roda mesmo assim.
- **O gate de navegador não se repete na `main`.** O pull request já o provou sobre o resultado do merge; a `main` roda os checks leves e os gates de banco. Uma execução completa sob demanda existe (`workflow_dispatch`, que também liga a auditoria e todo o resto; o PR com a etiqueta `suite-completa` faz o mesmo, e nas duas o agregado do gate de navegador só aceita `success`).
- **A auditoria de dependências só roda quando um manifesto ou o lockfile mudou** (qualquer `package.json`, `bun.lock`, `.bun-version`, `.node-version`) e continua consultiva.
- **Um cache só por lockfile.** A chave do cache de instalação deixa de incluir o nome do job (eram 55 caches somando 10,8 GB, acima do limite de 10 GB do repositório, que despejava caches o tempo todo), com `restore-keys` para aproveitar o do lockfile anterior.
- **Os gates de banco (PostgreSQL 18) continuam rodando em todo pull request**: são baratos (cerca de 1,5 minuto) e provam o que mais importa.

## Consequências

- Estimativa sobre o histórico real (classificando cada pull request pelos arquivos que mudou): ~18% menos minutos cobrados (cerca de 340 de 1.890). Quase todo pull request toca o app web, então o gate de navegador continua rodando na maioria deles e é o grosso do custo. Pull requests só de documentação ou só de banco custam cerca de 7 a 8 minutos em vez de 17.
- A execução fica mais longa no relógio (os checks leves deixam de rodar em paralelo: de ~1,5 para ~4 a 5 minutos), em troca de menos minutos.
- Uma mudança de banco que quebre o app web só seria vista pelo gate de navegador depois de acionada por outra mudança ou sob demanda. Aceito: o cliente web não importa o pacote de banco, e os gates de banco e os testes unitários continuam rodando.
- O que mais reduziria o consumo sem enfraquecer nada é acelerar o gate de navegador (hoje serial por causa do SQLite WASM) ou rodar menos execuções (agrupar commits antes do push); isso é decisão à parte.

## Alternativas rejeitadas

- **Pular o CI inteiro em pull requests de documentação:** o formato e as fronteiras também valem para arquivos Markdown e de configuração.
- **Rodar o gate de navegador só em um projeto (desktop):** reduziria o tempo pela metade, mas enfraquece a prova em tela de celular, que importa para um app offline-first.
- **Usar uma ação de terceiros para detectar caminhos:** mais uma dependência com pin de commit a manter, para algo que cabe em 70 linhas testadas.
- **Rodar tudo em `main` por segurança:** repete o que o pull request já provou sobre o mesmo código.

## Emenda (20/10/2026): o repositório está público

O repositório está público (o [ADR 0076](0076-teto-de-custo-e-free-tier-primeiro.md) registra 15/10/2026; a data exata fica para o responsável confirmar), e o CI não cobra mais por minuto (o Actions é gratuito em repositório público). A economia de minutos deixou de ser requisito urgente, mas a decisão acima não muda: as otimizações seguem valendo, porque o contexto original (repositório privado, minutos cobrados) volta quando o repositório voltar a ser privado. Essa volta a privado é item do go-live, a ser tratado no [checklist de go-live](../runbooks/README.md#checklist-de-go-live-cloudflare-e-neon); até lá, o tempo de execução do CI é custo de espera, e não de dinheiro.

## Emenda (21/11/2026): o PR roda só o que o diff alcança; a suíte completa fica para o automerge

O gate de navegador de um pull request deixa de rodar sempre os 151 arquivos de spec: o job `shard-plan` pergunta ao seletor (`scripts/ci-select-specs.mjs`, `e2e/coverage-map.mjs`) quais specs o diff pode quebrar e reparte só esses pelo tempo, em até 10 shards ([medir-o-ci](../runbooks/medir-o-ci.md#o-pr-roda-só-o-selecionado)). Mudança de código compartilhado, de helper de e2e, de dependência, de `.github/` e de qualquer caminho fora do mapa continua rodando tudo, e o `workflow_dispatch` com `full`, a etiqueta `suite-completa` e qualquer falha do git ou do seletor também (falha segura). O agregado `Offline persistence browser gate` só aceita os shards pulados num pull request cujo plano selecionou 0 arquivos; a regra de `CI_FULL`, em que só `success` vale, vem antes.

**Por que não enfraquece a prova.** Com a chave `SUITE-COMPLETA` ligada, o pull request parcial verde não libera o merge: o automerge (fora do repositório; nada no `ci.yml` dispara a suíte completa sozinho) a dispara no head atualizado com a `main` e só mescla com ela verde. O que o parcial perde é o aviso cedo de um spec que o mapa não ligou à mudança; o que a `main` recebe pelo automerge continua sendo provado por inteiro, e a suíte completa pode ser a de um lote cujo resultado tem a mesma árvore da `main` após o merge. Uma seleção errada custa uma rodada vermelha no dispatch, não um defeito mesclado. Até a chave do automerge estar ligada, o parcial é a única prova do PR. Merge fora do automerge (feito pela API ou pela interface do GitHub, sem CI no head atualizado, ou à mão depois de um PR parcial verde) leva à `main` código provado só pela seleção, e o push na `main` não roda o gate de navegador (`github.event_name != 'push'`): nesse caso, dispare a suíte completa na `main` pelo `workflow_dispatch` com `full=true`. Dentro do automerge isso já acontece sozinho quando a árvore do lote difere da `main`: ele dispara a suíte completa na `main`.

**Alternativas rejeitadas.** Guarda nova por `page.url()` gravado na execução, para as telas que um spec só alcança por clique (a guarda por endereço literal basta enquanto a suíte completa for obrigatória e nenhum spec tem essa forma); reparto por teste em vez de por arquivo; cortar shards pelo tempo estimado em vez de um por arquivo.

## Emenda (16/12/2026): os testes unitários saem do job único

A junção num job só para poupar minutos deixa de valer para os testes unitários. O passo `Unit tests` cresceu com os arquivos de teste (1.086 em 03/12, 1.726 em 16/12) e levava o job `Checks` a 6,5 min no p50 e a mais de 9 min no runner lento ([medir-o-ci](../runbooks/medir-o-ci.md#os-testes-unitários-em-3-shards)), sempre no caminho de quem espera o PR. O CI passa a ter três peças:

- `static-checks` (`Static checks (lint, types, knip, build)`): todos os passos do job antigo menos os testes, na mesma ordem e com as mesmas condições, mais os testes que leem o build (`access-mock-confinement` e o confinamento do Worker, que sem build passariam sem conferir nada) e a lista completa dos arquivos de teste (`vitest list --filesOnly`);
- `unit-tests` (`Unit tests (shard n/3)`): o `vitest` cortado em 3 partes pelo hash do caminho de cada arquivo, cada uma com o relatório `json` como artefato;
- `checks`, com o nome de antes, `Checks (lint, types, knip, build, tests)`, que o deploy e o automerge exigem: roda com `always()` (sem isso um job vermelho o deixaria pulado, e pulado passa no automerge), exige `success` nas duas peças e roda `scripts/ci-unit-coverage.mjs`, que compara a lista com a união dos 3 relatórios (nenhum arquivo faltando nem repetido, o do projeto `admin-workerd` presente).

**Por quê.** O custo em dinheiro é zero enquanto o repositório for público (emenda de 20/10/2026); a espera de quem abre um PR cai de ~6,6 para ~3 min no dia normal e de ~8,5 para ~3,5 min no runner lento (estimativa do desenho, a conferir com 25 execuções por evento). Em repositório privado, a divisão custa ~4 a 5 minutos cobrados a mais por execução (cinco jobs arredondados no lugar de um); a volta a privado, item do go-live, revê esta emenda junto com a de 20/10.

**Alternativas rejeitadas.** Só separar os testes num job (tira ~75 a 87 s; no runner lento ainda ~7,5 min num job só); só subir o teto do job (alívio sem tirar a espera); `isolate: false` no `vitest` (frente própria: o estado vazaria entre ~1.700 arquivos em ordem aleatória); repartir os arquivos por tempo medido, como o gate de navegador (o maior arquivo leva ~6 s e o corte por hash já deixa cada parte com 33,1% a 33,6% do tempo).
