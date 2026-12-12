// @vitest-environment happy-dom
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ResultNotice } from "./result-notice";

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function render(props: Partial<Parameters<typeof ResultNotice>[0]>) {
  act(() => {
    root.render(<ResultNotice regionRef={createRef()} {...props} />);
  });
  const region = host.querySelector<HTMLElement>('[tabindex="-1"]');
  if (!region) {
    throw new Error("region not drawn");
  }
  return region;
}

function nameOf(region: HTMLElement) {
  const ids = (region.getAttribute("aria-labelledby") ?? "")
    .split(" ")
    .filter(Boolean);
  return ids.map((id) => document.getElementById(id)?.textContent).join(" ");
}

describe("the region of ResultNotice that takes the focus", () => {
  it.each([
    ["error", { error: "Não foi possível arquivar." }],
    ["doubt", { uncertain: "A conexão caiu; não sabemos se foi salvo." }],
    ["warning", { warning: "Esse nome já está na lista." }],
    ["success", { notice: "Cliente arquivado." }],
  ] as const)("is a group named by the %s sentence", (_tone, props) => {
    const region = render(props);
    const [sentence] = Object.values(props);
    expect(region.getAttribute("role")).toBe("group");
    expect(nameOf(region)).toBe(sentence);
  });

  it("names the group with every sentence, in the order they appear", () => {
    const region = render({
      error: "Falhou ao anonimizar.",
      notice: "Cliente arquivado.",
      uncertain: "Não sabemos se salvou.",
      warning: "Nome repetido.",
    });
    expect(nameOf(region)).toBe(
      "Falhou ao anonimizar. Não sabemos se salvou. Nome repetido. Cliente arquivado."
    );
  });

  it("leaves the label out of the name: the link of the notice is not part of the sentence", () => {
    const region = render({
      notice: "Cliente arquivado.",
      noticeAction: { label: "Cadastrar outro", onClick: () => undefined },
      onUndo: () => undefined,
    });
    expect(nameOf(region)).toBe("Cliente arquivado.");
  });

  it("keeps the alert roles of the messages as they were", () => {
    const region = render({ error: "Falhou.", notice: "Feito." });
    expect(
      [...region.querySelectorAll("[data-slot=alert]")].map((alert) =>
        alert.getAttribute("role")
      )
    ).toEqual(["alert", "status"]);
  });

  it("draws no region without a message", () => {
    act(() => {
      root.render(<ResultNotice regionRef={createRef()} />);
    });
    expect(host.childElementCount).toBe(0);
  });
});
