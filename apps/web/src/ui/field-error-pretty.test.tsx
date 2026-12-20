// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { FieldError } from "@/ui/field";

const MESSAGE = "Escolha uma forma de receber ou “Não informar”.";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

let host: HTMLElement | undefined;
let root: Root | undefined;

const render = (live?: "polite") => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => {
    root?.render(<FieldError live={live}>{MESSAGE}</FieldError>);
  });
  return host;
};

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  host = undefined;
  root = undefined;
});

describe("FieldError line breaking", () => {
  it("puts text-pretty on the container of the message text", () => {
    const alert = render().querySelector('[data-slot="field-error"]');
    const textElement = [...(alert?.querySelectorAll("div") ?? [])].find(
      (element) => element.textContent === MESSAGE
    );
    expect(textElement).toBeDefined();
    const pretty = textElement?.closest(".text-pretty") ?? null;
    expect(pretty).not.toBeNull();
    expect(alert?.contains(pretty)).toBe(true);
    expect(alert?.textContent).toBe(MESSAGE);
  });

  it("keeps text-pretty in the polite variant", () => {
    const status = render("polite").querySelector('[role="status"]');
    expect(status?.classList.contains("text-pretty")).toBe(true);
    expect(status?.textContent).toBe(MESSAGE);
  });
});
