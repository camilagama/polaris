// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Where the focus is when the calendar arrives after the person already went to another control of the popover. The
 * day takes the focus only when nothing else of the popover holds it (the box, the popover itself, the button that
 * opens the picker or the page), as when the calendar opens already downloaded.
 *
 * The module of the calendar keeps its download state at module level, so each test loads the modules anew. The first
 * download of `./calendar` is held by the test and then let through (the plain arrival) or failed with the message
 * Chrome writes, which names the chunk; each second try asks for `/assets/calendar-teste.js?retry=N` (the `arrived`
 * path: the box shows the failure when another calendar's download finishes).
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

function hold(module: string, failure: () => Error) {
  vi.doMock(
    module,
    () =>
      new Promise((resolve, reject) => {
        attempts.push({
          fail: () => reject(failure()),
          pass: () => resolve(vi.importActual("./calendar")),
        });
      })
  );
}

const chunkError = () =>
  new Error(
    `Failed to fetch dynamically imported module: ${window.location.origin}${CHUNK}`
  );

async function fresh() {
  vi.resetModules();
  hold("./calendar", chunkError);
  for (const number of [1, 2]) {
    hold(`${CHUNK}?retry=${number}`, () => new Error("falha"));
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
    warm: onDemand.warmCalendar,
  };
}

type Fresh = Awaited<ReturnType<typeof fresh>>;

const noop = () => undefined;

const PICKERS = [
  {
    control: "Hoje",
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
    control: "7 dias",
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
const box = (role: "alert" | "status") =>
  document.querySelector<HTMLElement>(
    role === "status" ? "[data-calendar-loading]" : '[role="alert"]'
  );
const popup = () => document.querySelector<HTMLElement>('[role="dialog"]');
const dayFocused = () =>
  (document.activeElement as HTMLElement | null)?.hasAttribute("data-day");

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

async function takeAttempt(app: Fresh): Promise<Attempt> {
  await until(app, () => attempts.length > 0);
  return attempts.shift() as Attempt;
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
  await Promise.resolve();
  return element;
}

function trigger(picker: (typeof PICKERS)[number]) {
  const found = buttons().find((button) =>
    button.getAttribute("aria-label")?.startsWith(`${picker.label},`)
  );
  if (!found) {
    throw new Error("o seletor não desenhou o botão");
  }
  return found;
}

/** Opens the picker with the calendar still downloading: its first download is the held attempt. */
async function openReading(app: Fresh, picker: (typeof PICKERS)[number]) {
  picker.mount(app);
  const opener = trigger(picker);
  app.act(() => opener.click());
  await until(app, () => box("status"));
  return { opener, release: await takeAttempt(app) };
}

/** Opens the picker, fails the first download and keeps the box showing the failure. */
async function openFailed(app: Fresh, picker: (typeof PICKERS)[number]) {
  const { opener, release } = await openReading(app, picker);
  release.fail();
  await until(app, () => box("alert"));
  return opener;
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
  "o foco do calendário que chega depois em $name",
  (picker) => {
    it(
      "o calendário que chega com o foco num controle do popover deixa o foco nele",
      async () => {
        const app = await fresh();
        const { release } = await openReading(app, picker);
        const control = await focusOn(buttonNamed(picker.control));
        expect(document.activeElement).toBe(control);

        release.pass();
        await until(app, () => document.querySelector("[data-day]"));
        expect(box("status")).toBeNull();
        expect(document.activeElement).toBe(control);
        expect(dayFocused()).toBe(false);
      },
      TEST_TIMEOUT
    );

    it(
      "o calendário que chega pelo caminho arrived, com a caixa em erro, deixa o foco no controle",
      async () => {
        const app = await fresh();
        await openFailed(app, picker);
        const control = await focusOn(buttonNamed(picker.control));

        app.warm();
        (await takeAttempt(app)).pass();
        await until(app, () => document.querySelector("[data-day]"));
        expect(box("alert")).toBeNull();
        expect(document.activeElement).toBe(control);
        expect(dayFocused()).toBe(false);
      },
      TEST_TIMEOUT
    );

    it(
      "com o foco na caixa, o dia toma o foco",
      async () => {
        const app = await fresh();
        const { release } = await openReading(app, picker);
        (box("status") as HTMLElement).focus();
        expect(document.activeElement).toBe(box("status"));

        release.pass();
        await until(app, dayFocused);
        expect(dayFocused()).toBe(true);
      },
      TEST_TIMEOUT
    );

    it(
      "com o foco no próprio popover, o dia toma o foco",
      async () => {
        const app = await fresh();
        const { release } = await openReading(app, picker);
        (popup() as HTMLElement).focus();
        expect(document.activeElement).toBe(popup());

        release.pass();
        await until(app, dayFocused);
        expect(dayFocused()).toBe(true);
      },
      TEST_TIMEOUT
    );

    it(
      "com o foco no botão que abre o seletor, o dia toma o foco",
      async () => {
        const app = await fresh();
        const { opener, release } = await openReading(app, picker);
        opener.focus();
        expect(document.activeElement).toBe(opener);

        release.pass();
        await until(app, dayFocused);
        expect(dayFocused()).toBe(true);
      },
      TEST_TIMEOUT
    );

    it(
      "um redesenho depois da chegada não muda quem tem o foco",
      async () => {
        const app = await fresh();
        const { release } = await openReading(app, picker);
        const control = await focusOn(buttonNamed(picker.control));

        release.pass();
        await until(app, () => document.querySelector("[data-day]"));
        picker.mount(app);
        await app.act(async () => undefined);
        expect(document.activeElement).toBe(control);
        expect(dayFocused()).toBe(false);
      },
      TEST_TIMEOUT
    );
  }
);
