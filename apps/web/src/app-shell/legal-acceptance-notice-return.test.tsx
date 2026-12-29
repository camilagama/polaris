// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ACCEPTANCE_NOTICE,
  ACCEPTANCE_NOTICE_KEEPS_INPUT,
} from "../legal/acceptance/acceptance-texts";
import { markUnsentWork } from "../lib/unsent-work";
import { LegalAcceptanceNotice } from "./legal-acceptance-notice";

const PAGE = "/products?produto=11111111-1111-4111-8111-111111111111";
const SAME_TAB = "Ler e aceitar";
const OTHER_TAB = "Ler e aceitar (abre em outra aba)";

let release: () => void = () => undefined;

function type() {
  act(() => {
    release = markUnsentWork("teste");
  });
}

function destination(link: HTMLElement) {
  const url = new URL(link.getAttribute("href") ?? "", window.location.origin);
  return { back: url.searchParams.get("voltar"), path: url.pathname };
}

beforeEach(() => {
  window.history.replaceState(null, "", PAGE);
});

afterEach(() => {
  act(release);
  release = () => undefined;
  cleanup();
  window.history.replaceState(null, "", "/");
});

describe("o aviso de aceite pendente: o texto, a volta e o que se digita depois", () => {
  it("diz por que aparece e que o trabalho guardado continua no aparelho", () => {
    render(<LegalAcceptanceNotice />);
    expect(
      screen.getByRole("status", { name: "Falta aceitar os termos" })
        .textContent
    ).toContain(ACCEPTANCE_NOTICE);
  });

  it("na mesma aba, leva ao aceite e volta à página em que a pessoa está", () => {
    render(<LegalAcceptanceNotice />);
    expect(destination(screen.getByRole("link", { name: SAME_TAB }))).toEqual({
      back: PAGE,
      path: "/aceite",
    });
  });

  it("em outra aba, leva ao aceite com a volta, e o link lê que o digitado fica nesta", () => {
    type();
    render(<LegalAcceptanceNotice />);
    const link = screen.getByRole("link", {
      description: `(${ACCEPTANCE_NOTICE_KEEPS_INPUT})`,
      name: OTHER_TAB,
    });
    expect(destination(link)).toEqual({ back: PAGE, path: "/aceite" });
  });

  it("com o aviso já na tela, o que se digita depois passa o aceite para outra aba", () => {
    render(<LegalAcceptanceNotice />);
    type();
    expect(
      screen.getByRole("link", { name: OTHER_TAB }).getAttribute("target")
    ).toBe("_blank");

    act(release);
    expect(
      screen.getByRole("link", { name: SAME_TAB }).getAttribute("target")
    ).toBeNull();
  });
});
