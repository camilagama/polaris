import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import { allElements, buttons, byId } from "./test-dom";
import { alertOf, diagnostics, flush, json, mount, summary } from "./test-page";

/**
 * The diagnostics a store reads by itself when it is chosen: if the read fails, the notice is shown without taking
 * the focus from the field, link or button the operator is already on.
 */

const DOWN = () => json({ error: "unavailable" }, 503);

function held() {
  let release: (answer: Response) => void = () => undefined;
  const answer = new Promise<Response>((resolve) => {
    release = resolve;
  });
  return { answer: () => answer, release };
}

async function openedWithHeldRead(...laterAnswers: Response[]) {
  const read = held();
  const page = await mount([
    json({
      next: null,
      organizations: [summary({ id: "org-a" }), summary({ id: "org-b" })],
    }),
    read.answer,
    ...laterAnswers,
  ]);
  await page.search("loja");
  buttons(page.root, "Ver loja")[0]?.click();
  await flush();
  return { ...page, read };
}

describe("the diagnostics of the chosen store, when the read fails", () => {
  it("keeps the focus on the field the operator is in", async () => {
    const { document, read, root } = await openedWithHeldRead();
    const field = byId(root, "busca");
    field.focus();
    read.release(DOWN());
    await flush();
    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(alertOf(root)?.getAttribute("role")).toBe("alert");
    expect(document.activeElement).toBe(field);
  });

  it("keeps the focus on the button the operator is on", async () => {
    const { document, read, root } = await openedWithHeldRead();
    const [button] = buttons(root, "Buscar");
    button?.focus();
    read.release(DOWN());
    await flush();
    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(document.activeElement).toBe(button);
  });

  it("takes the focus from the title to the notice", async () => {
    const { document, read, root } = await openedWithHeldRead();
    const title = byId(root, "loja-titulo");
    expect(document.activeElement).toBe(title);
    read.release(DOWN());
    await flush();
    const alert = alertOf(root);
    expect(alert?.textContent).toBe(PROBLEM_TEXT.unavailable);
    expect(document.activeElement).toBe(alert);
  });

  it("shows nothing of a late answer from another store", async () => {
    const { document, read, root } = await openedWithHeldRead(
      json(diagnostics({ id: "org-b", name: "Loja B" }))
    );
    buttons(root, "Ver loja")[1]?.click();
    await flush();
    const field = byId(root, "busca");
    field.focus();
    read.release(DOWN());
    await flush();
    expect(alertOf(root)).toBeUndefined();
    expect(document.activeElement).toBe(field);
    expect(
      allElements(root).some(
        (element) =>
          element.getAttribute("role") === "status" &&
          element.textContent.startsWith("Lida em")
      )
    ).toBe(true);
  });
});
