// @vitest-environment happy-dom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Thumbnail } from "./thumbnail";

interface Probe {
  reject: () => void;
  resolve: () => void;
  src: string;
}

let probes: Probe[] = [];

class FakeImage {
  src = "";
  private settle: { reject: () => void; resolve: () => void } | null = null;

  constructor() {
    probes.push(this.asProbe());
  }

  private asProbe(): Probe {
    const owner = this;
    return {
      reject: () => owner.settle?.reject(),
      resolve: () => owner.settle?.resolve(),
      get src() {
        return owner.src;
      },
    };
  }

  decode(): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      this.settle = { reject, resolve };
    });
  }
}

const mounted: { host: HTMLElement; root: Root }[] = [];

function render(element: ReactElement) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  mounted.push({ host, root });
  act(() => {
    root.render(element);
  });
  return {
    container: host,
    rerender(next: ReactElement) {
      act(() => {
        root.render(next);
      });
    },
  };
}

function cleanup() {
  for (const { host, root } of mounted.splice(0)) {
    act(() => root.unmount());
    host.remove();
  }
}

function box(container: HTMLElement): HTMLElement {
  const element = container.querySelector("[data-thumbnail]");
  if (!(element instanceof HTMLElement)) {
    throw new Error("a caixa da miniatura não foi desenhada");
  }
  return element;
}

function image(container: HTMLElement): HTMLImageElement | null {
  return container.querySelector("img");
}

function probeAt(index: number): Probe {
  const probe = probes[index];
  if (!probe) {
    throw new Error(`a sonda ${index} não foi criada`);
  }
  return probe;
}

async function settle(action: () => void): Promise<void> {
  await act(async () => {
    action();
    await Promise.resolve();
  });
}

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  probes = [];
  vi.stubGlobal("Image", FakeImage);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Thumbnail: a foto decodificada fora da tela entra por cima do marcador", () => {
  it("TH-1 com src: marcador e img sem data-loaded até decodificar, depois foto com data-loaded", async () => {
    const { container } = render(
      <Thumbnail marker="CA" size={40} src="/a.jpg" />
    );

    expect(box(container).dataset.thumbnail).toBe("marker");
    expect(box(container).textContent).toBe("CA");
    const picture = image(container);
    expect(picture?.getAttribute("alt")).toBe("");
    expect(picture?.hasAttribute("data-loaded")).toBe(false);
    expect(probes).toHaveLength(1);
    expect(probeAt(0).src).toBe("/a.jpg");

    await settle(() => probeAt(0).resolve());

    expect(box(container).dataset.thumbnail).toBe("photo");
    expect(image(container)?.getAttribute("data-loaded")).toBe("");
    expect(image(container)?.getAttribute("alt")).toBe("");
    expect(box(container).getAttribute("aria-hidden")).toBe("true");
  });

  it("TH-1 sem src: só o marcador, sem img e sem criar Image", () => {
    const { container } = render(
      <Thumbnail marker="CA" size={32} src={null} />
    );

    expect(box(container).dataset.thumbnail).toBe("marker");
    expect(box(container).textContent).toBe("CA");
    expect(image(container)).toBeNull();
    expect(probes).toHaveLength(0);
  });

  it("TH-2 decodificação que rejeita deixa o marcador, sem img, sem texto de erro, sem ícone e aria-hidden", async () => {
    const { container, rerender } = render(
      <Thumbnail marker="CA" size={40} src="/a.jpg" />
    );

    await settle(() => probeAt(0).reject());

    expect(box(container).dataset.thumbnail).toBe("marker");
    expect(image(container)).toBeNull();
    expect(box(container).textContent).toBe("CA");
    expect(container.querySelector("svg")).toBeNull();
    expect(box(container).getAttribute("aria-hidden")).toBe("true");

    rerender(<Thumbnail marker="CA" size={40} src="/a.jpg" />);
    await settle(() => undefined);

    expect(probes).toHaveLength(1);
    expect(image(container)).toBeNull();
  });

  it("TH-3 corrida: a foto antiga que decodifica depois não sobrescreve a nova", async () => {
    const { container, rerender } = render(
      <Thumbnail marker="CA" size={40} src="/a.jpg" />
    );
    rerender(<Thumbnail marker="CA" size={40} src="/b.jpg" />);
    expect(probes).toHaveLength(2);
    expect(probeAt(1).src).toBe("/b.jpg");

    await settle(() => probeAt(0).resolve());

    expect(box(container).dataset.thumbnail).toBe("marker");
    expect(image(container)?.getAttribute("src")).toBe("/b.jpg");
    expect(image(container)?.hasAttribute("data-loaded")).toBe(false);

    await settle(() => probeAt(1).resolve());

    expect(box(container).dataset.thumbnail).toBe("photo");
    expect(image(container)?.getAttribute("src")).toBe("/b.jpg");
    expect(image(container)?.getAttribute("data-loaded")).toBe("");
  });

  it("TH-3 ordem inversa: B resolve primeiro, A resolve depois e a caixa segue com B", async () => {
    const { container, rerender } = render(
      <Thumbnail marker="CA" size={40} src="/a.jpg" />
    );
    rerender(<Thumbnail marker="CA" size={40} src="/b.jpg" />);

    await settle(() => probeAt(1).resolve());
    expect(box(container).dataset.thumbnail).toBe("photo");

    await settle(() => probeAt(0).resolve());

    expect(box(container).dataset.thumbnail).toBe("photo");
    expect(image(container)?.getAttribute("src")).toBe("/b.jpg");
    expect(image(container)?.getAttribute("data-loaded")).toBe("");
  });

  it("TH-3 falha tardia de A não marca B como quebrada", async () => {
    const { container, rerender } = render(
      <Thumbnail marker="CA" size={40} src="/a.jpg" />
    );
    rerender(<Thumbnail marker="CA" size={40} src="/b.jpg" />);

    await settle(() => probeAt(0).reject());

    expect(image(container)?.getAttribute("src")).toBe("/b.jpg");

    await settle(() => probeAt(1).resolve());

    expect(box(container).dataset.thumbnail).toBe("photo");
    expect(image(container)?.getAttribute("src")).toBe("/b.jpg");
  });

  it("TH-3 falha tardia da primeira sonda de A não derruba A quando a caixa volta a A", async () => {
    const { container, rerender } = render(
      <Thumbnail marker="CA" size={40} src="/a.jpg" />
    );
    rerender(<Thumbnail marker="CA" size={40} src="/b.jpg" />);
    rerender(<Thumbnail marker="CA" size={40} src="/a.jpg" />);
    expect(probes).toHaveLength(3);

    await settle(() => probeAt(0).reject());
    await settle(() => probeAt(2).resolve());

    expect(box(container).dataset.thumbnail).toBe("photo");
    expect(image(container)?.getAttribute("src")).toBe("/a.jpg");
    expect(image(container)?.getAttribute("data-loaded")).toBe("");
  });

  it("TH-4 depois da falha de A, trocar para B tenta B e mostra a foto de B", async () => {
    const { container, rerender } = render(
      <Thumbnail marker="CA" size={40} src="/a.jpg" />
    );
    await settle(() => probeAt(0).reject());
    expect(image(container)).toBeNull();

    rerender(<Thumbnail marker="CA" size={40} src="/b.jpg" />);

    expect(probes).toHaveLength(2);
    expect(probeAt(1).src).toBe("/b.jpg");
    expect(box(container).dataset.thumbnail).toBe("marker");

    await settle(() => probeAt(1).resolve());

    expect(box(container).dataset.thumbnail).toBe("photo");
    expect(image(container)?.getAttribute("src")).toBe("/b.jpg");
    expect(image(container)?.getAttribute("data-loaded")).toBe("");
  });

  it("TH-5 sem Image no ambiente: não lança, fica no marcador e o img não ganha data-loaded", async () => {
    vi.stubGlobal("Image", undefined);

    const { container } = render(
      <Thumbnail marker="CA" size={40} src="/a.jpg" />
    );
    await settle(() => undefined);

    expect(box(container).dataset.thumbnail).toBe("marker");
    expect(image(container)?.hasAttribute("data-loaded")).toBe(false);
  });
});
