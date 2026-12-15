// @vitest-environment happy-dom
import type { NormalizedMediaCropRect } from "@polaris/domain/catalog/media";
import {
  act,
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useState,
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { adjustCropWithKey, describeCrop } from "./media-crop-model";
import { ProductMediaCropField } from "./product-media-crop";

const NO_OP = () => undefined;
const FULL_IMAGE: NormalizedMediaCropRect = {
  height: 1,
  width: 1,
  x: 0,
  y: 0,
};

function CropHarness() {
  const [crop, setCrop] = useState(FULL_IMAGE);
  const [announcement, setAnnouncement] = useState("");
  const handleKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLButtonElement>) => {
      setCrop((current) => {
        const next = adjustCropWithKey(current, event.key, {
          alt: event.altKey,
          shift: event.shiftKey,
        });
        setAnnouncement(describeCrop(next));
        return next;
      });
    },
    []
  );
  return (
    <ProductMediaCropField
      adjusting={false}
      announcement={announcement}
      crop={crop}
      dimensions={{ height: 800, width: 1000 }}
      disabled={false}
      onKeyDown={handleKeyDown}
      onPointerCancel={NO_OP}
      onPointerDown={NO_OP}
      onPointerMove={NO_OP}
      onPointerUp={NO_OP}
      onToggleAdjusting={NO_OP}
      onUseFullImage={NO_OP}
      previewUrl="blob:preview"
    />
  );
}

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => {
    root.render(<CropHarness />);
  });
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
});

function cropButton(): HTMLButtonElement {
  const button = container.querySelector(
    'button[aria-label^="Área de recorte"]'
  );
  if (!(button instanceof HTMLButtonElement)) {
    throw new Error("botão da área de recorte não renderizou");
  }
  return button;
}

function describedByText(button: HTMLElement): string {
  const ids = (button.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .filter(Boolean);
  return ids
    .map((id) => document.getElementById(id)?.textContent ?? "")
    .join(" ");
}

function stateRegion(button: HTMLElement): HTMLElement {
  const region = (button.getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id))
    .find((element) => element?.getAttribute("role") === "status");
  if (!region) {
    throw new Error("a descrição do botão não inclui uma região de estado");
  }
  return region;
}

function pressArrow(button: HTMLElement, key: string) {
  act(() => {
    button.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key })
    );
  });
}

describe("estado do recorte ligado ao botão", () => {
  it("a descrição do botão inclui o recorte atual", () => {
    expect(describedByText(cropButton())).toContain(describeCrop(FULL_IMAGE));
  });

  it("a região de estado é educada e entra na descrição do botão", () => {
    const region = stateRegion(cropButton());

    expect(region.getAttribute("role")).toBe("status");
    expect(region.getAttribute("aria-live")).toBe("polite");
  });

  it("muda depois de uma seta no botão, e a descrição acompanha", () => {
    const button = cropButton();
    const before = stateRegion(button).textContent;

    pressArrow(button, "ArrowLeft");

    const next = adjustCropWithKey(FULL_IMAGE, "ArrowLeft", {
      alt: false,
      shift: false,
    });
    const after = stateRegion(button).textContent;
    expect(after).not.toBe(before);
    expect(after).toBe(describeCrop(next));
    expect(describedByText(button)).toContain(describeCrop(next));
  });
});
