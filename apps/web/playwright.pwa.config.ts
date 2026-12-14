import { defineConfig, devices } from "@playwright/test";
import {
  PWA_ORIGIN,
  PWA_PORT,
  reportersFor,
  reuseExistingServer,
  workersFrom,
} from "./e2e/run-settings";
import { VISUAL_PROJECT, visualConnectOptions } from "./scripts/visual-browser";

const inCI = Boolean(process.env.CI);
/** The checks that only make sense on a phone, run by the `chromium-celular` project alone. */
const PHONE_ONLY = ["**/motion-level.e2e.ts", "**/dialog-voltar.e2e.ts"];
/** The visual regression: only in its project, with the browser of the pinned image (`scripts/visual-browser.ts`). */
const VISUAL = ["**/ui-visual.e2e.ts"];
/**
 * The reloads with the worker in control: the worker is the same on a phone, and 300 reloads cost too much twice. The
 * `ui-*` files below set their own viewport and touch and skip the Pixel 5 project in `beforeEach`; a skipped test still
 * counts as listed and as run for the shard guard (`scripts/ci-shard-coverage.mjs`), so listing them here keeps the
 * phone count to the tests that check something.
 */
const DESKTOP_ONLY = [
  "**/recarga-com-worker.e2e.ts",
  "**/data-em-formulario-altura.e2e.ts",
  "**/ui-guardrails/*.e2e.ts",
  "**/ui-sem-caixa-alta.e2e.ts",
  "**/ui-icones.e2e.ts",
  "**/ui-botao-atualizar.e2e.ts",
  "**/ui-cabecalho-de-tela.e2e.ts",
  "**/ui-abas-padrao.e2e.ts",
  "**/ui-acao-no-titulo.e2e.ts",
  "**/ui-acoes-na-linha-do-titulo.e2e.ts",
  "**/ui-vao-contagem.e2e.ts",
  "**/ui-mesmo-botao.e2e.ts",
  "**/entrada-duas-metades.e2e.ts",
];

export default defineConfig({
  forbidOnly: inCI,
  fullyParallel: false,
  projects: [
    {
      name: "chromium-desktop",
      testIgnore: [...PHONE_ONLY, ...VISUAL],
      use: { ...devices["Desktop Chrome"], browserName: "chromium" },
    },
    {
      name: "chromium-mobile-emulated",
      testIgnore: [...PHONE_ONLY, ...VISUAL, ...DESKTOP_ONLY],
      use: { ...devices["Pixel 5"], browserName: "chromium" },
    },
    // The levels of motion on a phone: a touch screen of 360×740, the phone of the design. The file proves
    // `pointer: coarse` before anything else and fails loudly without it; its desktop and tablet controls open their own
    // contexts. The step back that closes the form dialog is a phone's too.
    {
      name: "chromium-celular",
      testMatch: PHONE_ONLY,
      use: {
        ...devices["Pixel 5"],
        browserName: "chromium",
        viewport: { height: 740, width: 360 },
      },
    },
    // Each test sets its width, touch and theme; the browser is the server of the image that `scripts/pwa-browser-tests.ts`
    // starts (`bun run test:pwa`, `test:visual`). Without it the spec fails before the first screenshot.
    {
      name: VISUAL_PROJECT,
      testMatch: VISUAL,
      // no device descriptor: its user agent (Windows) would hide the platform of the image from the spec
      use: { browserName: "chromium", connectOptions: visualConnectOptions() },
    },
  ],
  reporter: reportersFor("pwa"),
  retries: inCI ? 1 : 0,
  testDir: "./e2e-pwa",
  testMatch: "**/*.e2e.ts",
  timeout: 45_000,
  use: {
    baseURL: PWA_ORIGIN,
    trace: "retain-on-failure",
  },
  webServer: {
    command: `bunx vite build --config vite.pwa.config.ts --mode pwa-e2e && node scripts/serve-static.mjs dist/pwa-e2e ${PWA_PORT}`,
    // the line of version of Configurações names the build by its time of publication, which is the commit's unless
    // given: fixed, the baselines that show the line do not change with each commit
    env: { POLARIS_BUILD_TIME: "2026-10-23T15:00:00.000Z" },
    reuseExistingServer,
    timeout: 120_000,
    url: PWA_ORIGIN,
  },
  // the checks are independent: the update ones build and serve a directory of their own (support.ts); the others
  // only read `dist/pwa-e2e`. In the CI, one worker per core (up to 4); `E2E_WORKERS` sets the number.
  workers: workersFrom(2, 4),
});
