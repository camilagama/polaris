import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import { buttons, visibleText } from "./test-dom";
import { alertOf, flush, json, mount, OWNER, screenContext } from "./test-page";

/** What Início says when a count is refused, and what is left on screen once "Contar de novo" gets the number. */

const ONLY_CASES = { ...OWNER, capabilities: ["support_case:manage"] };

const home = (...answers: Parameters<typeof mount>[0]) =>
  mount(
    answers,
    json(ONLY_CASES),
    undefined,
    screenContext({ screen: "inicio" })
  );

describe("Início: a count the server does not answer", () => {
  it.each([
    [400, "invalid_request"],
    [404, "not_found"],
  ])(
    "says the Admin failed for a %i, not a sentence of a search or of a store, and offers to count again",
    async (status, error) => {
      const { root } = await home(json({ error }, status));

      expect(alertOf(root)?.textContent).toBe(
        `Não foi possível contar os atendimentos abertos. ${PROBLEM_TEXT.failed}`
      );
      expect(buttons(root, "Contar de novo")[0]?.hasAttribute("hidden")).toBe(
        false
      );
    }
  );

  it("stops saying it counts again once the number arrives", async () => {
    const { root } = await home(
      json({ error: "unavailable" }, 503),
      json({ cases: [], next: null })
    );

    buttons(root, "Contar de novo")[0]?.click();
    await flush();

    expect(visibleText(root)).toContain("Nada esperando por você.");
    expect(visibleText(root)).not.toContain("Contando de novo…");
  });
});
