// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const { SaleCancelPanel } = await import("./sale-cancel-panel");

const NOOP = () => undefined;
const SALE_ID = "00000000-0000-4000-8000-000000000070";
const REVIEW_BUTTON = "Revisar cancelamento";
const CONFIRM_BUTTON = "Confirmar cancelamento";
const REVIEW_TITLE = "Confirme o cancelamento";
const REASON_GROUP = "Motivo do cancelamento";
const NOTICE_SELECTOR = '[role="status"], [role="alert"]';

const renderPanel = () =>
  render(
    <SaleCancelPanel
      finalFocus={undefined}
      onClose={NOOP}
      onSaleChanged={NOOP}
      open
      organizationId="loja-a"
      saleId={SALE_ID}
      saleItemCount={2}
    />
  );

afterEach(cleanup);

describe("o painel de cancelar venda, da revisão de volta aos campos", () => {
  it("abre nos campos do motivo, sem a confirmação nem o botão de confirmar", async () => {
    renderPanel();
    const dialog = await screen.findByRole("dialog", {
      name: "Cancelar venda",
    });
    expect(screen.getByRole("group", { name: REASON_GROUP })).toBeTruthy();
    expect(screen.getByRole("button", { name: REVIEW_BUTTON })).toBeTruthy();
    expect(dialog.textContent).not.toContain(REVIEW_TITLE);
    expect(screen.queryByRole("button", { name: CONFIRM_BUTTON })).toBeNull();
  });

  it("ao revisar, troca os campos pela confirmação e pelo botão de confirmar", async () => {
    renderPanel();
    const dialog = await screen.findByRole("dialog", {
      name: "Cancelar venda",
    });
    fireEvent.click(screen.getByRole("button", { name: REVIEW_BUTTON }));
    expect(dialog.textContent).toContain(REVIEW_TITLE);
    expect(dialog.textContent).toContain("Não dá para desfazer.");
    expect(screen.getByRole("button", { name: CONFIRM_BUTTON })).toBeTruthy();
    expect(screen.queryByRole("button", { name: REVIEW_BUTTON })).toBeNull();
    expect(screen.queryByRole("group", { name: REASON_GROUP })).toBeNull();
  });

  it("leva o foco para a confirmação, que o leitor de tela lê", async () => {
    renderPanel();
    await screen.findByRole("dialog", { name: "Cancelar venda" });
    fireEvent.click(screen.getByRole("button", { name: REVIEW_BUTTON }));
    await waitFor(() => {
      const notice = screen.getByText(REVIEW_TITLE).closest(NOTICE_SELECTOR);
      expect(notice).not.toBeNull();
      expect(notice?.getAttribute("tabindex")).toBe("-1");
      expect(document.activeElement).toBe(notice);
    });
  });

  it("'Voltar' devolve os campos do motivo", async () => {
    renderPanel();
    const dialog = await screen.findByRole("dialog", {
      name: "Cancelar venda",
    });
    fireEvent.click(screen.getByRole("button", { name: REVIEW_BUTTON }));
    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(screen.getByRole("group", { name: REASON_GROUP })).toBeTruthy();
    expect(screen.getByRole("button", { name: REVIEW_BUTTON })).toBeTruthy();
    expect(dialog.textContent).not.toContain(REVIEW_TITLE);
  });

  it("'Voltar' leva o foco ao primeiro campo do motivo", async () => {
    renderPanel();
    await screen.findByRole("dialog", { name: "Cancelar venda" });
    fireEvent.click(screen.getByRole("button", { name: REVIEW_BUTTON }));
    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    const group = screen.getByRole("group", { name: REASON_GROUP });
    await waitFor(() => {
      expect(group.contains(document.activeElement)).toBe(true);
      expect(document.activeElement?.id).toBe("sale-cancel-reason");
    });
  });
});
