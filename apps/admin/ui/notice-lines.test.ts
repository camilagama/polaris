import { describe, expect, it } from "vitest";
import { createDom } from "./dom";
import { createNotice } from "./notice";
import { byTag, FakeDocument, type FakeElement } from "./test-dom";

function setup() {
  const document = new FakeDocument();
  const notice = createNotice(createDom(document as unknown as Document));
  const element = notice.element as unknown as FakeElement;
  document.body.append(element);
  const [status, alert] = byTag(element, "p") as [FakeElement, FakeElement];
  return { alert, document, notice, status };
}

describe("an automatic read that fails while the operator is on a control", () => {
  // a browser names an HTML element in capitals
  it.each(["A", "BUTTON", "INPUT", "SELECT", "TEXTAREA"])(
    "leaves the focus on the %s",
    (tagName) => {
      const { alert, document, notice } = setup();
      const control = { tagName } as FakeElement;
      document.activeElement = control;

      notice.readFailed("Falhou.");

      expect(document.activeElement).toBe(control);
      expect(alert.textContent).toBe("Falhou.");
      expect(alert.hasAttribute("hidden")).toBe(false);
    }
  );
});

describe("the two lines", () => {
  it("can take the focus: a browser does not focus a paragraph without tabindex", () => {
    const { alert, status } = setup();

    expect(status.getAttribute("tabindex")).toBe("-1");
    expect(alert.getAttribute("tabindex")).toBe("-1");
  });

  it("carry the classes the sheet styles them by", () => {
    const { alert, status } = setup();

    expect(status.getAttribute("class")).toBe("status");
    expect(alert.getAttribute("class")).toBe("alert");
  });

  it("take the problem off when an action succeeds", () => {
    const { alert, notice, status } = setup();
    notice.alert("Falhou.");

    notice.success("Feito.");

    expect(status.textContent).toBe("Feito.");
    expect(alert.textContent).toBe("");
    expect(alert.hasAttribute("hidden")).toBe(true);
  });
});
