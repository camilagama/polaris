// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const { SaleReturnPanel } = await import("./sale-return-panel");

const NOOP = () => undefined;
const SALE_ID = "00000000-0000-4000-8000-000000000070";
const ROWS = [
  {
    available: 0,
    label: "Caneca esmaltada",
    position: 0,
    restocked: 1,
    returned: 1,
    sold: 1,
  },
  {
    available: 2,
    label: "Camiseta — Azul / M",
    position: 1,
    restocked: 0,
    returned: 0,
    sold: 2,
  },
];

const ONE_PART =
  "O estoque volta só nas quantidades de “Volta ao estoque”. O Polaris não faz reembolso nem registra o valor devolvido.";
const TWO_PARTS = `${ONE_PART} Devolva o dinheiro pelo mesmo meio de cada parte.`;
const HELP =
  "A devolução é um registro à parte: a venda não muda. O estoque volta pelo custo de cada item.";
const HELP_NAME = "Sobre Registrar devolução";
const FIRST_CONTROL =
  "Menos uma unidade em Devolver agora: Camiseta — Azul / M";
const RETURNED_FIELD = /^Devolver agora: Camiseta/;

const panel = (paymentParts: number, open = true) => (
  <SaleReturnPanel
    finalFocus={undefined}
    onClose={NOOP}
    onSaleChanged={NOOP}
    open={open}
    organizationId="loja-a"
    paymentParts={paymentParts}
    rows={ROWS}
    saleId={SALE_ID}
  />
);

const openDialog = () =>
  screen.findByRole("dialog", { name: "Registrar devolução" });

const description = (dialog: HTMLElement) =>
  dialog.querySelector('[data-slot="dialog-description"]');

function review() {
  fireEvent.change(screen.getByRole("textbox", { name: RETURNED_FIELD }), {
    target: { value: "1" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Revisar devolução" }));
}

async function opensHelpBesideTitle(dialog: HTMLElement) {
  const help = within(dialog).getByRole("button", { name: HELP_NAME });
  expect(
    help.parentElement?.querySelector('[data-slot="dialog-title"]')
  ).not.toBeNull();
  fireEvent.click(help);
  expect(await screen.findByText(HELP)).toBeTruthy();
  fireEvent.click(help);
  await waitFor(() => expect(screen.queryByText(HELP)).toBeNull());
}

const focused = () =>
  document.activeElement?.getAttribute("aria-label") ??
  document.activeElement?.textContent;

afterEach(cleanup);

describe("a explicação do passo 1 de Registrar devolução", () => {
  it("venda de 1 parte: a descrição é exatamente a do estoque e do dinheiro", async () => {
    render(panel(1));
    expect(description(await openDialog())?.textContent).toBe(ONE_PART);
  });

  it("venda de 2 partes: a mesma, terminando no meio de cada parte", async () => {
    render(panel(2));
    expect(description(await openDialog())?.textContent).toBe(TWO_PARTS);
  });

  it("o (i) ao lado do título fica nos dois passos, com o texto exato", async () => {
    render(panel(1));
    const dialog = await openDialog();
    await opensHelpBesideTitle(dialog);
    review();
    expect(description(dialog)).toBeNull();
    await opensHelpBesideTitle(dialog);
  });
});

describe("o foco de Registrar devolução", () => {
  it("ao abrir, vai ao '−' de Devolver agora do primeiro item disponível, nunca ao (i)", async () => {
    render(panel(1));
    await openDialog();
    await waitFor(() => expect(focused()).toBe(FIRST_CONTROL));
  });

  it("reaberto na revisão, vai a 'Voltar', nunca ao (i)", async () => {
    const view = render(panel(1));
    await openDialog();
    await waitFor(() => expect(focused()).toBe(FIRST_CONTROL));
    review();
    view.rerender(panel(1, false));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    view.rerender(panel(1));
    await openDialog();
    await waitFor(() => expect(focused()).toBe("Voltar"));
  });

  it("com o (i) aberto, Esc fecha só a ajuda e o preenchido fica", async () => {
    const onClose = vi.fn();
    render(
      <SaleReturnPanel
        finalFocus={undefined}
        onClose={onClose}
        onSaleChanged={NOOP}
        open
        organizationId="loja-a"
        paymentParts={1}
        rows={ROWS}
        saleId={SALE_ID}
      />
    );
    const dialog = await openDialog();
    const field = () =>
      screen.getByRole<HTMLInputElement>("textbox", { name: RETURNED_FIELD });
    fireEvent.change(field(), { target: { value: "2" } });
    fireEvent.click(within(dialog).getByRole("button", { name: HELP_NAME }));
    const popup = (await screen.findByText(HELP)).closest<HTMLElement>(
      '[role="dialog"]'
    );
    await waitFor(() =>
      expect(popup?.contains(document.activeElement)).toBe(true)
    );

    fireEvent.keyDown(document.activeElement ?? document.body, {
      key: "Escape",
    });

    await waitFor(() => expect(screen.queryByText(HELP)).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
    expect(field().value).toBe("2");
  });
});
