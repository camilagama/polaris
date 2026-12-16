// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Where the focus is when the box of the calendar that did not open loses its "Tentar novamente". Chromium hands the
 * focus of a removed control to the popup of the picker (Base UI listens for the `focusout` that Chromium fires on a
 * removal); Firefox and Safari fire none, and neither does happy-dom: the focus falls on the body. The box therefore
 * takes it itself, and a calendar that arrives takes it to the day, as when the popover opens with the calendar there.
 *
 * The module of the calendar keeps its download state at module level, so each test loads the modules anew. The first
 * download fails with the message Chrome writes, which names the chunk (`__mocks__/calendar.tsx`); each second try asks
 * for `/assets/calendar-teste.js?retry=N`, whose module the test holds and then lets through or fails.
 */
const CHUNK = "/assets/calendar-teste.js";
const TODAY = "2026-10-24";
/** The first load of the real calendar module (date-fns, react-day-picker) is slow on a small machine. */
const SLOW_IMPORT = 10_000;
const TEST_TIMEOUT = 20_000;

interface Attempt {
  fail: () => void;
  pass: () => void;
}

let attempts: Attempt[] = [];
let unmount: (() => void) | null = null;

function holdAttempt(number: number) {
  vi.doMock(
    `${CHUNK}?retry=${number}`,
    () =>
      new Promise((resolve, reject) => {
        attempts.push({
          fail: () => reject(new Error("falha")),
          pass: () => resolve(vi.importActual("./calendar")),
        });
      })
  );
}

async function fresh() {
  vi.resetModules();
  vi.doMock("./calendar");
  for (const number of [1, 2, 3, 4]) {
    holdAttempt(number);
  }
  const [react, client, picker, range, onDemand] = await Promise.all([
    import("react"),
    import("react-dom/client"),
    import("./date-picker"),
    import("./date-range-picker"),
    import("./calendar-on-demand"),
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
    DatePicker: picker.DatePicker,
    DateRangePicker: range.DateRangePicker,
    render: (node: React.ReactNode) => react.act(() => root.render(node)),
    warmCalendar: onDemand.warmCalendar,
  };
}

type Fresh = Awaited<ReturnType<typeof fresh>>;

const noop = () => undefined;

const PICKERS = [
  {
    label: "Data da despesa",
    mount: ({ DatePicker, render }: Fresh) =>
      render(
        <DatePicker
          label="Data da despesa"
          onValueChange={noop}
          today={TODAY}
          value={null}
        />
      ),
    name: "a data única",
  },
  {
    label: "Período das vendas",
    mount: ({ DateRangePicker, render }: Fresh) =>
      render(
        <DateRangePicker
          label="Período das vendas"
          onValueChange={noop}
          today={TODAY}
          value={null}
        />
      ),
    name: "o período",
  },
] as const;

const buttons = () => [...document.querySelectorAll("button")];
const buttonNamed = (text: string) =>
  buttons().find((button) => button.textContent?.trim() === text);
const retryButton = () => buttonNamed("Tentar novamente");
const box = (role: "alert" | "status") =>
  document.querySelector<HTMLElement>(`[role="${role}"]`);
const onDay = () =>
  (document.activeElement as HTMLElement | null)?.getAttribute("data-day");

/** Waits for what a settled promise will draw: each poll flushes React's work first. */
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

/** The second try the calendar asked for (its module is requested a moment after the box draws the reading). */
async function takeAttempt(app: Fresh): Promise<Attempt> {
  await until(app, () => attempts.length > 0);
  return attempts.shift() as Attempt;
}

/** The click of the person on a button already holding the focus: it keeps the focus where it was, as a key press does. */
function activate(app: Fresh, button: HTMLElement) {
  app.act(() => button.click());
}

/**
 * The person moves the focus to a control (Tab or a touch). A browser names the control that gains the focus in the
 * `focusout` of the one that loses it, which the popover reads to tell a move inside it from a move out of it;
 * happy-dom leaves it empty, so the test names it.
 */
async function focusOn(element: HTMLElement | undefined): Promise<HTMLElement> {
  if (!element) {
    throw new Error("o controle não está na tela");
  }
  const name = (event: FocusEvent) =>
    Object.defineProperty(event, "relatedTarget", { value: element });
  document.addEventListener("focusout", name, true);
  element.focus();
  document.removeEventListener("focusout", name, true);
  // the popover reads the `focusout` in a microtask, so a click in the same tick would find the button already gone
  await Promise.resolve();
  return element;
}

const popupOpen = () => document.querySelector('[role="dialog"]') !== null;

/**
 * What Chromium does when the node that holds the focus leaves (happy-dom does nothing): a `focusout` that the popover
 * answers by taking the focus itself, a frame later. Here, for the box that leaves with the focus on it.
 */
function popoverTakesFocusOfBoxThatLeaves() {
  let last: Node | null = document.activeElement;
  let waiting = 0;
  const remember = (event: Event) => {
    last = event.target as Node;
  };
  document.addEventListener("focusin", remember, true);
  const observer = new MutationObserver((records) => {
    const left = records.some((record) =>
      [...record.removedNodes].some(
        (node) => last !== null && node.contains(last)
      )
    );
    const popup = document.querySelector<HTMLElement>('[role="dialog"]');
    if (left && popup) {
      waiting += 1;
      requestAnimationFrame(() => {
        popup.focus();
        waiting -= 1;
      });
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  return {
    settled: () => waiting === 0,
    stop: () => {
      observer.disconnect();
      document.removeEventListener("focusin", remember, true);
    },
  };
}

async function openFailed(app: Fresh, picker: (typeof PICKERS)[number]) {
  picker.mount(app);
  const trigger = buttons().find((button) =>
    button.getAttribute("aria-label")?.startsWith(`${picker.label},`)
  );
  if (!trigger) {
    throw new Error("o seletor não desenhou o botão");
  }
  // a plain click: the pointer and focus events of the button would also start the warm-up, a second download that
  // the test would have to hold
  app.act(() => trigger.click());
  await until(app, () => box("alert"));
  return trigger;
}

afterEach(() => {
  vi.restoreAllMocks();
  unmount?.();
  unmount = null;
  attempts = [];
  vi.doUnmock("./calendar");
  vi.resetModules();
  document.body.replaceChildren();
});

describe.each(PICKERS)(
  "o foco do calendário que não abriu em $name",
  (picker) => {
    it(
      "o toque em Tentar novamente leva o foco à caixa durante a leitura e depois de uma nova falha, e o calendário que chega leva ao dia",
      async () => {
        const app = await fresh();
        await openFailed(app, picker);
        expect(document.activeElement).not.toBe(box("alert"));
        const retry = await focusOn(retryButton());
        expect(document.activeElement).toBe(retry);

        activate(app, retry);
        await until(app, () => box("status"));
        expect(retryButton()).toBeUndefined();
        expect(document.activeElement).toBe(box("status"));
        expect(popupOpen()).toBe(true);

        (await takeAttempt(app)).fail();
        await until(app, retryButton);
        expect(document.activeElement).toBe(box("alert"));
        expect(popupOpen()).toBe(true);

        activate(app, await focusOn(retryButton()));
        await until(app, () => box("status"));
        expect(document.activeElement).toBe(box("status"));
        expect(popupOpen()).toBe(true);

        const chromium = popoverTakesFocusOfBoxThatLeaves();
        (await takeAttempt(app)).pass();
        await until(app, () => onDay() && chromium.settled());
        chromium.stop();
        expect(onDay()).toBe(TODAY);
      },
      TEST_TIMEOUT
    );

    it("quem já foi a outro controle do popover antes de o aviso sair fica nele, na leitura e na nova falha", async () => {
      const app = await fresh();
      await openFailed(app, picker);
      const retry = await focusOn(retryButton());
      const today = await focusOn(buttonNamed("Hoje"));
      activate(app, retry);
      await until(app, () => box("status"));
      expect(document.activeElement).toBe(today);
      expect(popupOpen()).toBe(true);

      (await takeAttempt(app)).fail();
      await until(app, retryButton);
      expect(document.activeElement).toBe(today);
      expect(popupOpen()).toBe(true);
    });

    it(
      "o calendário que chega por outro caminho, sem toque em Tentar novamente, leva o foco ao dia",
      async () => {
        const app = await fresh();
        await openFailed(app, picker);
        expect(await focusOn(retryButton())).toBe(document.activeElement);

        app.warmCalendar();
        const arriving = await takeAttempt(app);
        const chromium = popoverTakesFocusOfBoxThatLeaves();
        arriving.pass();
        await until(app, () => onDay() && chromium.settled());
        chromium.stop();
        expect(retryButton()).toBeUndefined();
        expect(onDay()).toBe(TODAY);
      },
      TEST_TIMEOUT
    );

    it(
      "o calendário que chega por outro caminho não leva o foco ao popover de quem já foi a outro controle",
      async () => {
        const app = await fresh();
        await openFailed(app, picker);
        await focusOn(retryButton());
        await focusOn(buttonNamed("Hoje"));
        const popup = document.querySelector<HTMLElement>('[role="dialog"]');
        if (!popup) {
          throw new Error("o popover não está aberto");
        }
        const handedTo = vi.spyOn(popup, "focus");

        app.warmCalendar();
        (await takeAttempt(app)).pass();
        await until(app, () => document.querySelector("[data-day]"));
        expect(retryButton()).toBeUndefined();
        expect(handedTo).not.toHaveBeenCalled();
      },
      TEST_TIMEOUT
    );

    it("a releitura sozinha, quando a conexão volta, não leva o foco à caixa", async () => {
      const app = await fresh();
      const online = vi
        .spyOn(navigator, "onLine", "get")
        .mockReturnValue(false);
      await openFailed(app, picker);
      expect(retryButton()).toBeUndefined();
      const today = await focusOn(buttonNamed("Hoje"));

      online.mockReturnValue(true);
      app.act(() => {
        window.dispatchEvent(new Event("online"));
      });
      await until(app, () => box("status"));
      expect(document.activeElement).toBe(today);
      expect(popupOpen()).toBe(true);

      (await takeAttempt(app)).fail();
      await until(app, () => box("alert"));
      expect(document.activeElement).toBe(today);
      expect(popupOpen()).toBe(true);
    });

    it("Esc fecha o popover e devolve o foco ao botão da data", async () => {
      const app = await fresh();
      const trigger = await openFailed(app, picker);
      app.act(() => {
        document.activeElement?.dispatchEvent(
          new KeyboardEvent("keydown", { bubbles: true, key: "Escape" })
        );
      });
      await until(app, () => !document.querySelector('[role="dialog"]'));
      expect(document.activeElement).toBe(trigger);
    });
  }
);
