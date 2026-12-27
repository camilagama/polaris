// @vitest-environment happy-dom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { SearchField } from "@/ui/search-field";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

let host: HTMLElement | undefined;
let root: Root | undefined;

function Harness() {
  const [value, setValue] = useState("   ");
  return (
    <SearchField
      label="Buscar produto"
      onValueChange={setValue}
      value={value}
    />
  );
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  host = undefined;
  root = undefined;
});

describe("SearchField só com espaços", () => {
  it("oferece Limpar busca, que esvazia o campo e devolve o foco a ele", () => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => {
      root?.render(<Harness />);
    });
    const input = host.querySelector("input");
    const clear = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Limpar busca"]'
    );
    expect(clear).not.toBeNull();
    act(() => {
      clear?.click();
    });
    expect(input?.value).toBe("");
    expect(document.activeElement).toBe(input);
  });
});
