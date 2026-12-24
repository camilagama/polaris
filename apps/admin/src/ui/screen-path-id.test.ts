import { describe, expect, it } from "vitest";
import { screenOfPath } from "./page";

const ID = "0199a0a0-0000-7000-8000-00000000c0de";

/*
 * The screen's script compares the ID of the path with the IDs the API answers, which are lowercase: the store screen
 * drops every open case of the store when the two differ only in case.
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
