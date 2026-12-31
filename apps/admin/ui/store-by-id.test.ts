import { describe, expect, it } from "vitest";
import { byId, type FakeElement, visibleText } from "./test-dom";
import {
  alertOf,
  json,
  mount,
  OWNER,
  screenContext,
  summary,
} from "./test-page";

/**
 * The name of the store that came with the address is read by its exact ID. An answer that does not bring that store
 * is "not found": another store's name is never written in its place, and an answer with no list still says so.
 */

const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const OTHER = "0199a0a0-0000-7000-8000-0000000000b2";
const NOT_FOUND = "Esta loja não foi encontrada.";

// the privacy screen is shown only with this capability
const OPERATOR = {
  ...OWNER,
  capabilities: [...OWNER.capabilities, "privacy_case:manage"],
};

const screens = [
  ["Novo atendimento de suporte", "caso-novo", "caso-loja"],
  ["Novo atendimento de privacidade", "privacidade-novo", "privacidade-loja"],
] as const;

const answers: [string, unknown][] = [
  [
    "brings another store first",
    {
      next: null,
      organizations: [summary({ id: OTHER, name: "Loja do Bruno" })],
    },
  ],
  ["comes without the list of stores", {}],
  ["is empty", null],
];

describe.each(screens)(
  "%s, with the store in the address",
  (_, screen, line) => {
    const chosenLine = (root: FakeElement) => visibleText(byId(root, line));

    it.each(answers)(
      "says the store was not found when the answer %s",
      async (_answer, body) => {
        const { root } = await mount(
          [json(body)],
          json(OPERATOR),
          undefined,
          screenContext({ screen, store: STORE })
        );

        expect(alertOf(root)?.textContent).toBe(NOT_FOUND);
        expect(chosenLine(root)).toContain("nome não lido");
        expect(chosenLine(root)).not.toContain("Loja do Bruno");
      }
    );
  }
);
