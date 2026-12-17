import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import { buttons, byId, type FakeElement } from "./test-dom";
import {
  type Answer,
  alertOf,
  flush,
  json,
  mount,
  screenContext,
} from "./test-page";

const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const NOT_FOUND_TEXT = "Esta loja não foi encontrada.";

const NAME_FAILURES: [string, () => Response, string][] = [
  ["fails", () => json({}, 500), PROBLEM_TEXT.failed],
  [
    "finds no store",
    () => json({ next: null, organizations: [] }),
    NOT_FOUND_TEXT,
  ],
];

const INVALID_REASONS: [string, string, string][] = [
  ["empty", "   ", "Escreva o motivo do atendimento."],
  ["too long", "a".repeat(501), "O motivo aceita até 500 caracteres."],
  [
    "with a line break",
    "Dono pediu\najuda",
    "O motivo não aceita caracteres de controle nem quebra de linha.",
  ],
];

function pending() {
  let release: (response: Response) => void = () => undefined;
  const answer: Answer = () =>
    new Promise<Response>((resolve) => {
      release = resolve;
    });
  return { answer, release: (response: Response) => release(response) };
}

const submit = async (root: FakeElement, text: string) => {
  byId(root, "motivo").value = text;
  byId(root, "motivo").dispatch("input");
  buttons(root, "Abrir atendimento")[0]?.click();
  await flush();
};

describe("a store name that fails to read after the reason was refused on the screen", () => {
  describe.each(INVALID_REASONS)(
    "reason %s",
    (_reason, text, expectedProblem) => {
      it.each(NAME_FAILURES)(
        "keeps the field error and aria-invalid, sends nothing, and shows the read failure as before when the name read %s",
        async (_name, failure, readText) => {
          const name = pending();
          const { calls, document, root } = await mount(
            [name.answer],
            undefined,
            undefined,
            screenContext({ screen: "caso-novo", store: STORE })
          );

          await submit(root, text);
          expect(byId(root, "motivo-erro").textContent).toBe(expectedProblem);
          expect(byId(root, "motivo").getAttribute("aria-invalid")).toBe(
            "true"
          );
          expect(alertOf(root)).toBeUndefined();

          name.release(failure());
          await flush();

          expect(byId(root, "motivo-erro").textContent).toBe(expectedProblem);
          expect(byId(root, "motivo").getAttribute("aria-invalid")).toBe(
            "true"
          );
          expect(alertOf(root)?.textContent).toBe(readText);
          expect(document.activeElement).toBe(byId(root, "motivo"));
          expect(
            calls.filter((call) => call.init.method === "POST")
          ).toHaveLength(0);
        }
      );
    }
  );
});
