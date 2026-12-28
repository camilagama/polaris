// @vitest-environment happy-dom
import type { NormalizedMediaCropRect } from "@polaris/domain/catalog/media";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { type FormEvent, useCallback, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductMediaCropField } from "./product-media-crop";

const NO_OP = () => undefined;
const CROP_AREA = /^Área de recorte/;
// four different numbers, so that no side of the area can stand for another
const CROP: NormalizedMediaCropRect = {
  height: 0.3,
  width: 0.5,
  x: 0.2,
  y: 0.1,
};

interface HarnessProps {
  disabled?: boolean;
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
}

/** The field inside a form, as the images panel draws it. */
function CropInForm({ disabled = false, onSubmit = NO_OP }: HarnessProps) {
  const [adjusting, setAdjusting] = useState(false);
  const toggle = useCallback(() => setAdjusting((current) => !current), []);
  return (
    <form onSubmit={onSubmit}>
      <ProductMediaCropField
        adjusting={adjusting}
        crop={CROP}
        dimensions={{ height: 800, width: 1000 }}
        disabled={disabled}
        onKeyDown={NO_OP}
        onPointerCancel={NO_OP}
        onPointerDown={NO_OP}
        onPointerMove={NO_OP}
        onPointerUp={NO_OP}
        onToggleAdjusting={toggle}
        onUseFullImage={NO_OP}
        previewUrl="blob:foto"
      />
    </form>
  );
}

function area(): HTMLElement {
  return screen.getByRole("button", { name: CROP_AREA });
}

function button(name: string): HTMLButtonElement {
  return screen.getByRole("button", { name }) as HTMLButtonElement;
}

function touchClasses(): string[] {
  return [...area().classList].filter((name) => name.startsWith("touch-"));
}

afterEach(cleanup);

describe("o recorte desenhado sobre a imagem", () => {
  it("mostra a foto escolhida", () => {
    render(<CropInForm />);

    expect(area().querySelector("img")?.getAttribute("src")).toBe("blob:foto");
  });

  it("marca a área na posição e no tamanho do recorte", () => {
    render(<CropInForm />);

    const mark = area().querySelector<HTMLElement>("span");
    expect(Number.parseFloat(mark?.style.left ?? "")).toBeCloseTo(20);
    expect(Number.parseFloat(mark?.style.top ?? "")).toBeCloseTo(10);
    expect(Number.parseFloat(mark?.style.width ?? "")).toBeCloseTo(50);
    expect(Number.parseFloat(mark?.style.height ?? "")).toBeCloseTo(30);
  });

  it("é descrita pelo recorte atual e pela ajuda do tamanho guardado", () => {
    render(<CropInForm />);

    const described = (area().getAttribute("aria-describedby") ?? "")
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent ?? "")
      .join(" ");
    expect(described).toContain("Recorte: 50% da largura");
    expect(described).toContain("nunca é ampliada");
  });
});

describe("Ajustar com o dedo", () => {
  it("desligado, o toque sobre a foto rola a página e aproxima com dois dedos", () => {
    render(<CropInForm />);

    expect(button("Ajustar com o dedo").getAttribute("aria-pressed")).toBe(
      "false"
    );
    expect(touchClasses()).toEqual(["touch-pan-y", "touch-pinch-zoom"]);
  });

  it("ligado, diz que está ligado e o toque desenha sem rolar a página", () => {
    render(<CropInForm />);

    fireEvent.click(button("Ajustar com o dedo"));

    expect(button("Concluir ajuste").getAttribute("aria-pressed")).toBe("true");
    expect(touchClasses()).toEqual(["touch-none"]);
  });

  it("concluído, o toque volta a rolar a página", () => {
    render(<CropInForm />);
    fireEvent.click(button("Ajustar com o dedo"));

    fireEvent.click(button("Concluir ajuste"));

    expect(button("Ajustar com o dedo").getAttribute("aria-pressed")).toBe(
      "false"
    );
    expect(touchClasses()).toEqual(["touch-pan-y", "touch-pinch-zoom"]);
  });
});

describe("os botões do recorte durante o envio", () => {
  it.each(["Ajustar com o dedo", "Imagem inteira"])("desliga '%s'", (name) => {
    render(<CropInForm disabled />);

    expect(button(name).disabled).toBe(true);
  });
});

describe("os botões do recorte dentro do formulário", () => {
  it.each([
    ["o botão do ajuste", () => button("Ajustar com o dedo")],
    ["a área de recorte", area],
  ])("tocar em %s não envia a imagem", (_name, find) => {
    const submit = vi.fn((event: FormEvent<HTMLFormElement>) =>
      event.preventDefault()
    );
    render(<CropInForm onSubmit={submit} />);

    fireEvent.click(find());

    expect(submit).not.toHaveBeenCalled();
  });
});
