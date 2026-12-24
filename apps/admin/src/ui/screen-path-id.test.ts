import { describe, expect, it } from "vitest";
import { screenOfPath } from "./page";

const ID = "0199a0a0-0000-7000-8000-00000000c0de";

/*
 * The screen's script takes only a lowercase ID from the page (`uuidOf` of `apps/admin/ui/main.ts`): with any other,
 * the screen of an existing store or case says it was not found.
 */
describe("the ID of a screen's path", () => {
  it.each([
    ["lojas", "loja"],
    ["casos", "caso"],
    ["incidentes", "incidente"],
    ["privacidade", "privacidade-caso"],
  ])("is written in lowercase on /%s", (area, screen) => {
    expect(screenOfPath(`/${area}/${ID.toUpperCase()}`)).toEqual({
      id: ID,
      screen,
    });
  });
});
