import { describe, expect, it } from "vitest";
import { createDom } from "./dom";
import type { Notice } from "./notice";
import { reloadButton, reloadNotice } from "./refused-reload";
import { buttons, FakeDocument, type FakeElement } from "./test-dom";

const LABEL = "Recarregar o atendimento";
const read = () => Promise.resolve(true);
const idle = () => false;

function offered() {
  const document = new FakeDocument();
  const dom = createDom(document as unknown as Document);
  const refused = reloadNotice(dom, read, idle);
  refused.offer("O atendimento não está mais aberto.");
  const root = refused.element as unknown as FakeElement;
  return { document, notice: refused.notice, root };
}

const LINES: [string, (notice: Notice) => void][] = [
  ["alert", (notice) => notice.alert("outra")],
  ["clear", (notice) => notice.clear()],
  ["readFailed", (notice) => notice.readFailed("outra")],
  ["status", (notice) => notice.status("outra")],
  ["success", (notice) => notice.success("outra")],
];

describe("the notice that offers to read the case again", () => {
  it.each(LINES)("takes the button away on %s", (_name, say) => {
    const { notice, root } = offered();
    expect(buttons(root, LABEL)).toHaveLength(1);

    say(notice);

    expect(buttons(root, LABEL)).toHaveLength(0);
  });

  it("leaves no sentence after clear", () => {
    const { notice, root } = offered();

    notice.clear();

    expect(root.textContent).toBe("");
  });

  it("says progress without moving the focus", () => {
    const { document, notice, root } = offered();
    const before = document.activeElement;

    notice.status("Encerrando…");

    expect(root.textContent).toBe("Encerrando…");
    expect(document.activeElement).toBe(before);
  });
});

describe("the button that reads the case again", () => {
  const dom = () => createDom(new FakeDocument() as unknown as Document);

  it("is a secondary button", () => {
    const button = reloadButton(dom(), read, idle);
    expect(button.getAttribute("class")).toBe("secondary");
  });

  it("does not submit the form it sits in", () => {
    const page = dom();
    const button = reloadButton(page, read, idle);
    const form = page.el("form", {}, button) as unknown as FakeElement;
    let submits = 0;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      submits += 1;
    });

    (button as unknown as FakeElement).click();

    // a button with no type submits in the browser, and the fake DOM only follows an explicit "submit"
    expect(button.getAttribute("type")).toBe("button");
    expect(submits).toBe(0);
  });
});
