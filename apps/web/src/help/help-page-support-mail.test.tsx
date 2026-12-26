// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DPO_EMAIL, SUPPORT_EMAIL } from "../lib/support-contact";
import { NO_PENDING_WORK } from "../pwa/update-model";
import type { UpdateSnapshot, UpdateStore } from "../pwa/update-store";
import { EntryScreen } from "../sign-in/entry-ui";

const state: {
  build: UpdateSnapshot["current"];
  store: UpdateStore | null;
} = { build: null, store: null };
vi.mock("../pwa/runtime", () => ({ getUpdateStore: () => state.store }));
vi.mock("../pwa/page-build", () => ({ readPageBuild: () => state.build }));

const { HelpPage } = await import("./help-page");

const BUILD: NonNullable<UpdateSnapshot["current"]> = {
  activatedAt: Date.parse("2026-10-29T15:00:00.000Z"),
  id: "a1b2c3d4e5f6",
  publishedAt: Date.parse("2026-10-28T17:30:00.000Z"),
  seenAt: null,
  urgent: false,
  workerId: null,
};
const VERSION = "Versão de 28/10, 14:30 · atualizado em 29/10";

const [LOCAL, DOMAIN] = SUPPORT_EMAIL.split("@");
const TO = `mailto:${encodeURIComponent(LOCAL ?? "")}@${DOMAIN}`;
const WITHOUT_VERSION = `${TO}?subject=Polaris%3A%20ajuda&body=Nome%20da%20loja%3A%20%0D%0A%0D%0AO%20que%20aconteceu%3A%20`;
const WITH_VERSION = `${WITHOUT_VERSION}%0D%0A%0D%0A%0D%0AVers%C3%A3o%20de%2028%2F10%2C%2014%3A30%20%C2%B7%20atualizado%20em%2029%2F10`;

function storeOf(current: UpdateSnapshot["current"]) {
  let snapshot: UpdateSnapshot = {
    current,
    pending: null,
    swapping: false,
    work: NO_PENDING_WORK,
  };
  const listeners = new Set<() => void>();
  const store = {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  } as unknown as UpdateStore;
  return {
    publish(next: UpdateSnapshot["current"]) {
      snapshot = { ...snapshot, current: next };
      for (const listener of listeners) {
        listener();
      }
    },
    store,
  };
}

const supportLink = () =>
  screen.getByRole("link", {
    name: `Escrever para o suporte: ${SUPPORT_EMAIL}`,
  });

const hrefOfSupport = () => supportLink().getAttribute("href") ?? "";

const mailText = (href: string) => {
  const query = new URLSearchParams(href.slice(href.indexOf("?")));
  return { body: query.get("body"), subject: query.get("subject") };
};

beforeEach(() => {
  state.build = null;
  state.store = null;
});
afterEach(cleanup);

describe("o e-mail do suporte já preenchido, em /ajuda", () => {
  it("o href do suporte tem o assunto e o corpo, com a versão", () => {
    state.store = storeOf(BUILD).store;
    render(<HelpPage />);
    expect(hrefOfSupport()).toBe(WITH_VERSION);
    expect(mailText(hrefOfSupport())).toEqual({
      body: `Nome da loja: \r\n\r\nO que aconteceu: \r\n\r\n\r\n${VERSION}`,
      subject: "Polaris: ajuda",
    });
  });

  it("sem service worker, a versão é a que a própria página traz", () => {
    state.build = { ...BUILD, activatedAt: null };
    render(<HelpPage />);
    expect(mailText(hrefOfSupport()).body).toBe(
      "Nome da loja: \r\n\r\nO que aconteceu: \r\n\r\n\r\nVersão de 28/10, 14:30"
    );
  });

  it("sem versão, o corpo termina em O que aconteceu:", () => {
    render(<HelpPage />);
    expect(hrefOfSupport()).toBe(WITHOUT_VERSION);
    expect(mailText(hrefOfSupport()).body).toBe(
      "Nome da loja: \r\n\r\nO que aconteceu: "
    );
  });

  it("a versão que chega depois entra no mesmo link, sem mudar o foco nem o que a página mostra, e sem pedido de rede", () => {
    const fetched = vi.spyOn(globalThis, "fetch");
    const later = storeOf(null);
    state.store = later.store;
    const { container } = render(<HelpPage />);
    const link = supportLink();
    link.focus();
    const seen = () =>
      container.innerHTML.replaceAll(/ href="mailto:[^"]*"/gu, "");
    const before = seen();
    expect(link.getAttribute("href")).toBe(WITHOUT_VERSION);

    act(() => later.publish(BUILD));

    expect(supportLink()).toBe(link);
    expect(document.activeElement).toBe(link);
    expect(link.getAttribute("href")).toBe(WITH_VERSION);
    expect(seen()).toBe(before);
    expect(fetched).not.toHaveBeenCalled();
    fetched.mockRestore();
  });

  it("DPO, telas de entrada e Copiar como hoje", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    state.store = storeOf(BUILD).store;
    render(<HelpPage />);
    const dpo = screen.getByRole("link", {
      name: `Escrever ao encarregado de dados: ${DPO_EMAIL}`,
    });
    expect(dpo.getAttribute("href")).toBe(`mailto:${DPO_EMAIL}`);
    expect(supportLink().textContent).toBe(SUPPORT_EMAIL);
    await act(async () => {
      screen.getByRole("button", { name: `Copiar ${SUPPORT_EMAIL}` }).click();
      await Promise.resolve();
    });
    expect(writeText.mock.calls).toEqual([[SUPPORT_EMAIL]]);
    expect(
      renderToStaticMarkup(
        <EntryScreen help title="Entrar">
          conteúdo
        </EntryScreen>
      )
    ).toContain(`href="mailto:${SUPPORT_EMAIL}"`);
  });
});
