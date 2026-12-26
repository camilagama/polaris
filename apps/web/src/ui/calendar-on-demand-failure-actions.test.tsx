// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * What the calendar that did not open offers and asks for, in each browser. Chrome names the chunk in the message of
 * the failed download, so it can be asked for again in place (`/assets/calendar-teste.js?retry=N`); Safari does not,
 * and the only second try is a new page load. The module keeps its download state at module level, so each test loads
 * it anew.
 */
const CHUNK = "/assets/calendar-teste.js";
/** The first load of the real calendar module (date-fns, react-day-picker) is slow on a small machine. */
const SLOW_IMPORT = 10_000;
vi.setConfig({ testTimeout: 20_000 });

const WARNING = "apaga o que você preencheu";
const OFFLINE =
  "Sem conexão. Conecte-se e recarregue a página para abrir o calendário.";

let unmount: (() => void) | null = null;
let clearUnsent: (() => void) | null = null;
/** The second tries asked for, in order, and how to let each one through. */
let asked: { number: number; pass: () => void }[] = [];
/** The first download of Safari, which fails; counted so a test knows it was asked for. */
const firstDownload = vi.fn(() =>
  Promise.reject(new Error("Importing a module script failed."))
);

afterEach(() => {
  unmount?.();
  unmount = null;
  clearUnsent?.();
  clearUnsent = null;
  asked = [];
  firstDownload.mockClear();
  vi.restoreAllMocks();
  vi.doUnmock("./calendar");
  vi.resetModules();
  document.body.replaceChildren();
});

async function fresh(browser: "chrome" | "safari") {
  vi.resetModules();
  if (browser === "chrome") {
    // `__mocks__/calendar.tsx` fails with the message of Chrome, which names the chunk
    vi.doMock("./calendar");
  } else {
    vi.doMock("./calendar", firstDownload);
  }
  for (const number of [1, 2, 3]) {
    vi.doMock(
      `${CHUNK}?retry=${number}`,
      () =>
        new Promise((resolve) => {
          asked.push({
            number,
            pass: () => resolve(vi.importActual("./calendar")),
          });
        })
    );
  }
  const [react, client, onDemand, unsent] = await Promise.all([
    import("react"),
    import("react-dom/client"),
    import("./calendar-on-demand"),
    import("@/lib/unsent-work"),
  ]);
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = client.createRoot(host);
  unmount = () => {
    react.act(() => root.unmount());
    host.remove();
  };
  return {
    act: react.act,
    markUnsentWork: unsent.markUnsentWork,
    render: () =>
      react.act(() => root.render(<onDemand.OnDemandCalendar mode="single" />)),
    warm: onDemand.warmCalendar,
  };
}

type Fresh = Awaited<ReturnType<typeof fresh>>;

async function until(app: Fresh, check: () => unknown) {
  await vi.waitFor(
    async () => {
      await app.act(async () => undefined);
      if (!check()) {
        throw new Error("ainda não");
      }
    },
    { timeout: SLOW_IMPORT }
  );
}

const failure = () => document.querySelector('[role="alert"]');
const said = () => failure()?.querySelector("p")?.textContent ?? "";
const button = (name: string) =>
  [...document.querySelectorAll("button")].find(
    (element) => element.textContent?.trim() === name
  );

/** Draws the calendar and waits for the box that says it did not open. */
async function failed(app: Fresh) {
  app.render();
  await until(app, failure);
}

describe("OnDemandCalendar onde o navegador não diz o arquivo (Safari)", () => {
  it("oferece Recarregar a página, não Tentar novamente, e o toque recarrega", async () => {
    const app = await fresh("safari");
    const reload = vi
      .spyOn(window.location, "reload")
      .mockImplementation(() => undefined);
    await failed(app);
    expect(button("Tentar novamente")).toBeUndefined();
    expect(reload).not.toHaveBeenCalled();
    app.act(() => button("Recarregar a página")?.click());
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("com algo preenchido e não enviado na tela, avisa antes que recarregar apaga", async () => {
    const app = await fresh("safari");
    await failed(app);
    expect(said()).not.toContain(WARNING);
    app.act(() => {
      clearUnsent = app.markUnsentWork("venda");
    });
    expect(said()).toContain(WARNING);
    expect(button("Recarregar a página")).toBeDefined();
  });

  it("sem conexão pede para conectar e, quando ela volta, troca o texto pelo botão", async () => {
    const app = await fresh("safari");
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await failed(app);
    expect(said()).toBe(OFFLINE);
    expect(button("Recarregar a página")).toBeUndefined();

    online.mockReturnValue(true);
    app.act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(said()).not.toBe(OFFLINE);
    expect(button("Recarregar a página")).toBeDefined();
  });
});

describe("OnDemandCalendar, os pedidos do arquivo", () => {
  it("dois aquecimentos seguidos (ponteiro e foco no botão) pedem o arquivo uma vez só", async () => {
    const app = await fresh("chrome");
    await failed(app);
    app.warm();
    app.warm();
    await until(app, () => asked.length > 0);
    asked[0]?.pass();
    await until(app, () => document.querySelector("[data-day]"));
    expect(asked.map((attempt) => attempt.number)).toEqual([1]);
  });

  it("o aquecimento que falha fica calado: nada vira erro solto para o relato", async () => {
    const app = await fresh("safari");
    const loose = vi.fn();
    process.on("unhandledRejection", loose);
    try {
      // nothing is drawn: a calendar would take the same answer and hide whether the warm-up handled it
      app.warm();
      await until(app, () => firstDownload.mock.calls.length > 0);
      await vi.dynamicImportSettled();
      // a rejection with no handler is told after the microtasks drain
      await new Promise((resolve) => setImmediate(resolve));
      expect(loose).not.toHaveBeenCalled();
    } finally {
      process.off("unhandledRejection", loose);
    }
  });
});
