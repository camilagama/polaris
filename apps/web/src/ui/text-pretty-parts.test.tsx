// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));

const { ChartFailedNote } = await import("./chart-failed");
const { Card, CardDescription } = await import("./card");
const { Dialog, DialogContent, DialogDescription, DialogTitle } = await import(
  "./dialog"
);
const { ToastProvider, toastManager } = await import("./toast");
const { SUPPORT_CLASS } = await import("./title-class");

let root: Root | null = null;
let host: HTMLElement | null = null;

function mount(node: React.ReactNode) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root?.render(node);
  });
}

function slot(name: string) {
  const found = document.querySelector(`[data-slot='${name}']`);
  if (!(found instanceof HTMLElement)) {
    throw new Error(`${name} não renderizou`);
  }
  return found;
}

afterEach(() => {
  act(() => {
    toastManager.close();
    root?.unmount();
  });
  host?.remove();
  root = null;
  host = null;
});

describe("apoio sem palavra sozinha na última linha", () => {
  it("DialogDescription comum usa text-pretty", () => {
    mount(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Título</DialogTitle>
          <DialogDescription>Apoio</DialogDescription>
        </DialogContent>
      </Dialog>
    );
    const description = slot("dialog-description");
    expect(description.classList.contains("text-pretty")).toBe(true);
    expect(description.classList.contains("text-support")).toBe(true);
    expect(description.classList.contains("text-muted-foreground")).toBe(true);
  });

  it("DialogDescription de formulário usa text-pretty", () => {
    mount(
      <Dialog open>
        <DialogContent layout="form">
          <DialogTitle>Título</DialogTitle>
          <DialogDescription>Apoio</DialogDescription>
        </DialogContent>
      </Dialog>
    );
    const description = slot("dialog-description");
    expect(description.classList.contains("max-md:overflow-y-auto")).toBe(true);
    expect(description.classList.contains("text-pretty")).toBe(true);
    expect(description.classList.contains("text-support")).toBe(true);
    expect(description.classList.contains("text-muted-foreground")).toBe(true);
  });

  it("CardDescription usa text-pretty e mantém o que o chamador passa", () => {
    mount(
      <Card>
        <CardDescription className="mt-1">Apoio</CardDescription>
      </Card>
    );
    const description = slot("card-description");
    expect(description.classList.contains("text-pretty")).toBe(true);
    expect(description.classList.contains("text-support")).toBe(true);
    expect(description.classList.contains("text-muted-foreground")).toBe(true);
    expect(description.classList.contains("mt-1")).toBe(true);
  });

  it("o texto do Toast usa text-pretty", () => {
    mount(<ToastProvider>{null}</ToastProvider>);
    act(() => {
      toastManager.add({ description: "Apoio do aviso", title: "Aviso" });
    });
    const description = slot("toast-description");
    expect(description.textContent).toBe("Apoio do aviso");
    expect(description.classList.contains("text-pretty")).toBe(true);
    expect(description.classList.contains("text-support")).toBe(true);
    expect(description.classList.contains("text-muted-foreground")).toBe(true);
  });

  it("ChartFailedNote usa text-pretty e mantém o foco programático", () => {
    mount(<ChartFailedNote failedText="Falhou" offlineText="Sem conexão" />);
    const note = document.querySelector("p[tabindex='-1']");
    if (!(note instanceof HTMLElement)) {
      throw new Error("frase do gráfico não renderizou");
    }
    for (const token of [
      "text-pretty",
      "text-support",
      "text-muted-foreground",
      "focus-ring",
      "rounded-sm",
    ]) {
      expect(note.classList.contains(token)).toBe(true);
    }
    expect(note.getAttribute("tabindex")).toBe("-1");
  });

  it("SUPPORT_CLASS segue só com a cor e o tamanho do apoio", () => {
    expect(SUPPORT_CLASS).toBe("text-muted-foreground text-support");
  });
});
