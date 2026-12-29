// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({
  list: vi.fn(),
  online: true,
  setup: vi.fn(),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: () => server.online,
  workerAnswers: () => Promise.resolve(true),
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
  }),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    product: { list: server.list },
    publicCatalog: { setup: server.setup },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: () => Promise<unknown>) => read(),
}));
vi.mock("../app-shell/screen-title", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../app-shell/screen-title")>()),
  useTabActive: () => true,
}));

const { PublicCatalogPage } = await import("./public-catalog-page");
const { PLAN_NOTICE_ID } = await import("./public-catalog-panels");
const { connectionControlProps } = await import(
  "../app-shell/connection-required-notice"
);
const { HideValuesButton } = await import("@/ui/hidden-values");

const MUG = "7f3a9c1e-2b4d-4e6f-8a1b-3c5d7e9f0a12";
const SWITCH_NAME = "Mostrar Caneca no catálogo";
const ANY_PRICE_LINE = /R\$|Sem preço|valor escondido/;

const priced = (...prices: (string | null)[]) =>
  prices.map((listPrice) => ({ listPrice, sku: null, values: [] }));

function answerWith(
  variants: ReturnType<typeof priced> | undefined,
  { enabled = true, shown = [] as string[] } = {}
) {
  server.list.mockResolvedValue({
    products: [{ id: MUG, name: "Caneca", ...(variants && { variants }) }],
  });
  server.setup.mockResolvedValue({
    enabled,
    profile: null,
    publicOrigin: "https://catalogo.example",
    publishedProductIds: shown,
  });
}

async function renderPage() {
  render(
    <>
      <HideValuesButton />
      <PublicCatalogPage />
    </>
  );
  await screen.findByRole("switch", { name: SWITCH_NAME });
}

const productSwitch = () => screen.getByRole("switch", { name: SWITCH_NAME });
const row = () => productSwitch().closest("li") as HTMLElement;
const text = (element: Element | null) =>
  (element?.textContent ?? "").replace(/\s+/g, " ").trim();

/** What describes the switch, one text per element it points at; an id with nothing behind it on the page stays as is. */
const description = () =>
  (productSwitch().getAttribute("aria-describedby") ?? "")
    .split(" ")
    .filter(Boolean)
    .map((id) => {
      const element = document.getElementById(id);
      return element ? text(element) : id;
    });

const valuesButton = () =>
  screen.getByRole("button", { name: "Esconder valores" });

describe("o catálogo público: a linha do produto diz o preço", () => {
  beforeEach(() => {
    server.list.mockReset();
    server.setup.mockReset();
    server.online = true;
  });
  afterEach(() => {
    // the choice is kept by the module between tests: it goes back to showing before the screen goes away
    if (valuesButton().getAttribute("aria-pressed") === "true") {
      fireEvent.click(valuesButton());
    }
    cleanup();
  });

  it("pede as variantes na mesma leitura dos produtos", async () => {
    answerWith(priced("49.90"));
    await renderPage();

    expect(server.list).toHaveBeenCalledTimes(1);
    expect(server.list.mock.calls[0]?.[0]).toEqual({
      organizationId: "org-a",
      status: "active",
      withVariants: true,
    });
  });

  it.each([
    ["um preço", priced("49.90"), "R$ 49,90"],
    ["0,00 com um preço", priced("0.00", "49.90"), "R$ 49,90"],
    ["sem preço com um preço", priced(null, "49.90"), "R$ 49,90"],
    [
      "preços diferentes",
      priced("49.90", "0.00", "39.90"),
      "R$ 39,90 a R$ 49,90",
    ],
    ["um centavo", priced("0.01"), "R$ 0,01"],
    ["nenhuma com preço", priced(null, null), "Sem preço"],
    ["todas a 0,00", priced("0.00", "0.00"), "Sem preço"],
    ["0,00 e sem preço", priced("0.00", null), "Sem preço"],
  ])("%s: a linha sob o nome", async (_label, variants, line) => {
    answerWith(variants);
    await renderPage();

    expect(text(row())).toContain(`Caneca${line}`);
    expect(text(row())).not.toContain("R$ 0,00");
    expect(description()).toEqual([line]);
  });

  it.each([
    ["sem o campo", undefined],
    ["lista vazia", priced()],
  ])("variantes não lidas (%s): sem linha", async (_label, variants) => {
    answerWith(variants);
    await renderPage();

    expect(text(row())).not.toMatch(ANY_PRICE_LINE);
    expect(productSwitch().hasAttribute("aria-describedby")).toBe(false);
  });

  it("com os valores escondidos, o valor aparece e é lido mascarado, e volta ao mostrar", async () => {
    answerWith(priced("39.90", "49.90"));
    await renderPage();

    fireEvent.click(valuesButton());

    expect(row().querySelectorAll("[data-masked-money]")).toHaveLength(2);
    expect(row().innerHTML).not.toContain("39,90");
    expect(row().innerHTML).not.toContain("49,90");
    expect(description()).toEqual(["valor escondido a valor escondido"]);

    fireEvent.click(valuesButton());

    expect(text(row())).toContain("R$ 39,90 a R$ 49,90");
    expect(description()).toEqual(["R$ 39,90 a R$ 49,90"]);
  });

  it("com os valores escondidos, Sem preço continua", async () => {
    answerWith(priced("0.00"));
    await renderPage();

    fireEvent.click(valuesButton());

    expect(text(row())).toContain("Sem preço");
    expect(description()).toEqual(["Sem preço"]);
  });

  it("desligado sem conexão, o interruptor lê a linha e o motivo", async () => {
    server.online = false;
    answerWith(priced("49.90"), { shown: [MUG] });
    await renderPage();

    const reason = connectionControlProps(false)["aria-describedby"];
    expect(productSwitch().getAttribute("aria-disabled")).toBe("true");
    // the notice itself belongs to the shell, which is not on this page
    expect(description()).toEqual(["R$ 49,90", reason]);
  });

  it("desligado pelo plano, o interruptor lê a linha e o motivo", async () => {
    answerWith(priced(null), { enabled: false });
    await renderPage();

    expect(productSwitch().getAttribute("aria-disabled")).toBe("true");
    expect(description()).toEqual([
      "Sem preço",
      text(document.getElementById(PLAN_NOTICE_ID)),
    ]);
  });

  it("desligado pelo plano e sem variantes lidas, o interruptor lê só o motivo", async () => {
    answerWith(undefined, { enabled: false });
    await renderPage();

    expect(productSwitch().getAttribute("aria-describedby")).toBe(
      PLAN_NOTICE_ID
    );
  });
});
