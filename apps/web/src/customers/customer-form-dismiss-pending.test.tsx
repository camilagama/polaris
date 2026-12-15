// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CustomerForm } from "./customer-form";

const noop = () => undefined;
const keepFocus = () => true;

function form(isPending: boolean, onDismiss: () => void) {
  return (
    <CustomerForm
      contactError={null}
      draft={{ email: "", name: "Ana Lima", notes: "", phone: "11900000001" }}
      duplicateMatches={[]}
      editingCustomer={null}
      error={null}
      feedbackRef={null}
      finalFocus={keepFocus}
      isPending={isPending}
      notice={null}
      onCancel={noop}
      onChange={noop}
      onClosed={noop}
      onCreateAnyway={noop}
      onDismiss={onDismiss}
      onSubmit={noop}
      onUseExisting={noop}
      open
    />
  );
}

afterEach(cleanup);

describe("Esc no formulário de cliente: fecha, menos com o envio a caminho", () => {
  it("Esc fecha o formulário parado (chama onDismiss uma vez)", async () => {
    const onDismiss = vi.fn();
    render(form(false, onDismiss));
    await screen.findByRole("heading", { name: "Novo cliente" });
    await userEvent.keyboard("{Escape}");
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("Esc não fecha nada enquanto o cadastro está sendo enviado", async () => {
    const onDismiss = vi.fn();
    render(form(true, onDismiss));
    await screen.findByRole("heading", { name: "Novo cliente" });
    await userEvent.keyboard("{Escape}");
    expect(onDismiss).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Novo cliente" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Salvando…" })).toBeTruthy();
  });

  it("o botão Fechar segue a mesma regra: fecha parado, não fecha no envio", async () => {
    const parado = vi.fn();
    const noEnvio = vi.fn();
    const { rerender } = render(form(false, parado));
    await userEvent.click(
      await screen.findByRole("button", { name: "Fechar" })
    );
    expect(parado).toHaveBeenCalledTimes(1);
    rerender(form(true, noEnvio));
    await userEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(noEnvio).not.toHaveBeenCalled();
  });
});
