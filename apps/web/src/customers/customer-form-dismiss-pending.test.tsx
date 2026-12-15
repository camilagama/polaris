// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PHONE_QUERY } from "@/lib/breakpoints";
import { CustomerForm } from "./customer-form";

const noop = () => undefined;
const keepFocus = () => true;

function form(isPending: boolean, onDismiss: () => void, open = true) {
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
      open={open}
    />
  );
}

function ClosingForm({
  isPending,
  onDismiss,
}: {
  isPending: boolean;
  onDismiss: () => void;
}) {
  const [open, setOpen] = useState(true);
  return form(
    isPending,
    () => {
      onDismiss();
      setOpen(false);
    },
    open
  );
}

function stubPhone() {
  vi.stubGlobal("matchMedia", (query: string) => ({
    addEventListener: noop,
    addListener: noop,
    matches: query === PHONE_QUERY,
    media: query,
    removeEventListener: noop,
    removeListener: noop,
  }));
}

function dialogEntryDepth(): number | null {
  const state = window.history.state as {
    polarisDialog?: { depth: number };
  } | null;
  return state?.polarisDialog?.depth ?? null;
}

function stepBack() {
  window.history.replaceState(null, "");
  window.dispatchEvent(new PopStateEvent("popstate"));
}

beforeEach(() => {
  window.history.replaceState(null, "");
});

afterEach(() => {
  window.history.replaceState(null, "");
  cleanup();
  vi.unstubAllGlobals();
});

describe("Formulário de cliente: Esc, Fechar e o voltar do celular fecham, menos com o envio a caminho", () => {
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

  it("o voltar do celular fecha o formulário parado (controle)", async () => {
    stubPhone();
    const onDismiss = vi.fn();
    render(<ClosingForm isPending={false} onDismiss={onDismiss} />);
    await screen.findByRole("heading", { name: "Novo cliente" });
    await waitFor(() => expect(dialogEntryDepth()).toBe(1));
    stepBack();
    await waitFor(() => expect(onDismiss).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: "Novo cliente" })).toBeNull()
    );
    expect(dialogEntryDepth()).toBeNull();
  });

  it("o voltar do celular não fecha nada com o cadastro a caminho e devolve a entrada", async () => {
    stubPhone();
    const onDismiss = vi.fn();
    render(<ClosingForm isPending onDismiss={onDismiss} />);
    await screen.findByRole("heading", { name: "Novo cliente" });
    await waitFor(() => expect(dialogEntryDepth()).toBe(1));
    stepBack();
    await waitFor(() => expect(dialogEntryDepth()).toBe(1));
    expect(onDismiss).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog").hasAttribute("data-closed")).toBe(false);
    expect(screen.getByRole("heading", { name: "Novo cliente" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Salvando…" })).toBeTruthy();
  });
});
