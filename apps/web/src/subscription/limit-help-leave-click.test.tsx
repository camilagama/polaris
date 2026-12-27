// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { navigateInApp } from "../app-shell/address";
import { tabHref } from "../app-shell/navigation-model";
import { ARCHIVED_PRODUCTS_HREF } from "../catalog/products-link-model";
import { leaveForReturn } from "../lib/kept-for-return";
import { ListLeaveScope } from "../lib/list-return-leave";
import {
  LimitHelp,
  LimitLeaveScope,
  NearLimitNotice,
  ViewArchivedScope,
} from "./limit-help";
import type { LimitHelpView, NearLimitView } from "./limit-help-model";

const steps = vi.hoisted(() => [] as Array<() => void>);

vi.mock("../app-shell/address", () => ({ navigateInApp: vi.fn() }));
vi.mock("../lib/kept-for-return", () => ({ leaveForReturn: vi.fn() }));
vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
vi.mock("@/ui/dialog-history", () => ({
  dialogEntries: () => ({
    afterSteps: (run: () => void) => {
      steps.push(run);
    },
  }),
}));

const SUBSCRIPTION_HREF = tabHref("settings", "assinatura");
const upgrade: LimitHelpView = { action: "upgrade", usage: null };
const nearWithArchived: NearLimitView = {
  freeableProducts: 3,
  kind: "near",
  proMax: null,
  usage: { max: 50, subject: "variants", used: 47 },
};

const leave = vi.fn();
const viewArchived = vi.fn();
const callOrder: string[] = [];

const finishSteps = () => {
  const pending = steps.splice(0, steps.length);
  act(() => {
    for (const run of pending) {
      run();
    }
  });
};

const proLink = (container: HTMLElement) => {
  const link = [...container.querySelectorAll("a")].find(
    (anchor) => anchor.textContent === "Conhecer o Pro"
  );
  if (!link) {
    throw new Error("Conhecer o Pro não está na tela");
  }
  return link;
};

const archivedLink = (container: HTMLElement) => {
  const link = [...container.querySelectorAll("a")].find(
    (anchor) => anchor.textContent === "Ver arquivados"
  );
  if (!link) {
    throw new Error("Ver arquivados não está na tela");
  }
  return link;
};

const inDialog = (element: ReactElement) => (
  <LimitLeaveScope value={leave}>{element}</LimitLeaveScope>
);

beforeEach(() => {
  vi.useFakeTimers();
  steps.length = 0;
  callOrder.length = 0;
  vi.mocked(leaveForReturn).mockImplementation(() => {
    callOrder.push("leaveForReturn");
  });
  vi.mocked(navigateInApp).mockImplementation(() => {
    callOrder.push("navigateInApp");
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("o clique de 'Conhecer o Pro' no aviso de limite", () => {
  it("um clique simples fecha o diálogo antes e não navega nem guarda o rascunho ainda", () => {
    const { container } = render(inDialog(<LimitHelp help={upgrade} />));
    const link = proLink(container);
    expect(link.getAttribute("href")).toBe(SUBSCRIPTION_HREF);

    const notCancelled = fireEvent.click(link);

    expect(notCancelled).toBe(false);
    expect(leave).toHaveBeenCalledTimes(1);
    expect(leaveForReturn).not.toHaveBeenCalled();
    expect(navigateInApp).not.toHaveBeenCalled();
  });

  it("só navega depois do passo para trás que tira a entrada do diálogo do histórico, guardando o rascunho na navegação", () => {
    const { container } = render(inDialog(<LimitHelp help={upgrade} />));
    fireEvent.click(proLink(container));

    expect(steps).toHaveLength(0);
    act(() => {
      vi.runAllTimers();
    });
    expect(steps).toHaveLength(1);
    expect(leaveForReturn).not.toHaveBeenCalled();
    expect(navigateInApp).not.toHaveBeenCalled();

    finishSteps();

    expect(leaveForReturn).toHaveBeenCalledTimes(1);
    expect(navigateInApp).toHaveBeenCalledTimes(1);
    expect(navigateInApp).toHaveBeenCalledWith(SUBSCRIPTION_HREF);
    expect(callOrder).toEqual(["leaveForReturn", "navigateInApp"]);
  });

  it.each([
    ["Ctrl", { ctrlKey: true }],
    ["⌘", { metaKey: true }],
    ["Shift", { shiftKey: true }],
    ["Alt", { altKey: true }],
    ["o botão do meio", { button: 1 }],
  ])(
    "o clique com %s fica com o navegador: nada é cancelado, fechado, guardado nem navegado",
    (_name, init) => {
      const { container } = render(inDialog(<LimitHelp help={upgrade} />));
      const link = proLink(container);

      const notCancelled = fireEvent.click(link, init);

      expect(notCancelled).toBe(true);
      act(() => {
        vi.runAllTimers();
      });
      finishSteps();
      expect(leave).not.toHaveBeenCalled();
      expect(leaveForReturn).not.toHaveBeenCalled();
      expect(navigateInApp).not.toHaveBeenCalled();
    }
  );

  it("um segundo toque com o primeiro a caminho não navega duas vezes", () => {
    const { container } = render(inDialog(<LimitHelp help={upgrade} />));
    const link = proLink(container);

    fireEvent.click(link);
    fireEvent.click(link);
    act(() => {
      vi.runAllTimers();
    });
    finishSteps();

    expect(leave).toHaveBeenCalledTimes(1);
    expect(leaveForReturn).toHaveBeenCalledTimes(1);
    expect(navigateInApp).toHaveBeenCalledTimes(1);
  });

  it("o segundo toque ainda cancela o seguir do navegador, para a página não recarregar", () => {
    const { container } = render(inDialog(<LimitHelp help={upgrade} />));
    const link = proLink(container);

    fireEvent.click(link);

    expect(fireEvent.click(link)).toBe(false);
  });

  it("acabado o primeiro, um novo clique volta a valer", () => {
    const { container } = render(inDialog(<LimitHelp help={upgrade} />));
    const link = proLink(container);

    fireEvent.click(link);
    act(() => {
      vi.runAllTimers();
    });
    finishSteps();
    expect(navigateInApp).toHaveBeenCalledTimes(1);

    fireEvent.click(link);
    expect(leave).toHaveBeenCalledTimes(2);
    act(() => {
      vi.runAllTimers();
    });
    finishSteps();

    expect(navigateInApp).toHaveBeenCalledTimes(2);
    expect(leaveForReturn).toHaveBeenCalledTimes(2);
  });

  it("sem diálogo em volta, o clique simples navega do mesmo jeito, só não há o que fechar", () => {
    const { container } = render(<LimitHelp help={upgrade} />);

    const notCancelled = fireEvent.click(proLink(container));
    act(() => {
      vi.runAllTimers();
    });
    finishSteps();

    expect(notCancelled).toBe(false);
    expect(leave).not.toHaveBeenCalled();
    expect(navigateInApp).toHaveBeenCalledTimes(1);
    expect(navigateInApp).toHaveBeenCalledWith(SUBSCRIPTION_HREF);
    expect(callOrder).toEqual(["leaveForReturn", "navigateInApp"]);
  });
});

describe("o clique de 'Conhecer o Pro' no aviso de limite perto", () => {
  it("fecha o diálogo antes e só depois do passo para trás abre a Assinatura, guardando o rascunho na navegação", () => {
    const { container } = render(
      inDialog(<NearLimitNotice view={nearWithArchived} />)
    );
    expect(proLink(container).getAttribute("href")).toBe(SUBSCRIPTION_HREF);

    const notCancelled = fireEvent.click(proLink(container));
    act(() => {
      vi.runAllTimers();
    });

    expect(notCancelled).toBe(false);
    expect(leave).toHaveBeenCalledTimes(1);
    expect(navigateInApp).not.toHaveBeenCalled();
    finishSteps();

    expect(callOrder).toEqual(["leaveForReturn", "navigateInApp"]);
    expect(navigateInApp).toHaveBeenCalledWith(SUBSCRIPTION_HREF);
  });
});

describe("o clique de 'Conhecer o Pro' numa lista que se guarda", () => {
  it.each([
    ["no aviso de limite", <LimitHelp help={upgrade} key="help" />],
    [
      "no aviso de limite perto",
      <NearLimitNotice key="near" view={nearWithArchived} />,
    ],
  ])(
    "%s: a lista é guardada depois do passo para trás e antes de navegar",
    (_name, notice) => {
      const keepList = () => callOrder.push("keepList");
      const { container } = render(
        inDialog(<ListLeaveScope value={keepList}>{notice}</ListLeaveScope>)
      );

      fireEvent.click(proLink(container));
      act(() => {
        vi.runAllTimers();
      });
      expect(callOrder).toEqual([]);
      finishSteps();

      expect(callOrder).toEqual([
        "keepList",
        "leaveForReturn",
        "navigateInApp",
      ]);
    }
  );
});

describe("o clique de 'Ver arquivados' no aviso de limite perto", () => {
  it("onde a lista de Produtos já é a tela, mostra Arquivados sem sair da página", () => {
    const { container } = render(
      <ViewArchivedScope value={viewArchived}>
        <NearLimitNotice freeable="link" view={nearWithArchived} />
      </ViewArchivedScope>
    );
    expect(archivedLink(container).getAttribute("href")).toBe(
      ARCHIVED_PRODUCTS_HREF
    );

    fireEvent.click(archivedLink(container));
    act(() => {
      vi.runAllTimers();
    });
    finishSteps();

    expect(viewArchived).toHaveBeenCalledTimes(1);
    expect(navigateInApp).not.toHaveBeenCalled();
    expect(leaveForReturn).not.toHaveBeenCalled();
  });

  it("fora da lista de Produtos, guarda o rascunho e abre Produtos em Arquivados depois do passo", () => {
    const { container } = render(
      inDialog(<NearLimitNotice freeable="link" view={nearWithArchived} />)
    );

    fireEvent.click(archivedLink(container));
    expect(leave).toHaveBeenCalledTimes(1);
    act(() => {
      vi.runAllTimers();
    });
    expect(navigateInApp).not.toHaveBeenCalled();
    finishSteps();

    expect(viewArchived).not.toHaveBeenCalled();
    expect(callOrder).toEqual(["leaveForReturn", "navigateInApp"]);
    expect(navigateInApp).toHaveBeenCalledWith(ARCHIVED_PRODUCTS_HREF);
  });
});
