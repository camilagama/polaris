import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { emailProblem } from "./password-model";

const requireFromContracts = createRequire(
  new URL("../../../../packages/contracts/package.json", import.meta.url)
);
const { z } = requireFromContracts("zod") as {
  z: {
    email: () => { safeParse: (text: string) => { success: boolean } };
  };
};

const REFUSED = [
  "maria@gmail,com.br",
  "maria@gmail.c",
  "maria..silva@x.com",
  "maria@gmail.com.",
  "joão@gmail.com",
  "maria@gmail.com,br",
  "maria.@x.com",
];
const ACCEPTED = [
  "ana@exemplo.com",
  "ana@exemplo.com.br",
  "a.b+c@x.com.br",
  "Ana@Exemplo.COM",
  " ana@exemplo.com ",
];
const EMPTY = ["", "  "];

const serverAccepts = (text: string) =>
  z.email().safeParse(text.trim()).success;

describe("the e-mail field refuses what the auth server refuses", () => {
  it.each(REFUSED)("%s is invalid", (text) => {
    expect(emailProblem(text)).toBe("invalid");
  });

  it.each(ACCEPTED)("%j is accepted", (text) => {
    expect(emailProblem(text)).toBeNull();
  });

  it.each(EMPTY)("%j is required", (text) => {
    expect(emailProblem(text)).toBe("required");
  });

  it.each([...REFUSED, ...ACCEPTED])(
    "%j gets the verdict of z.email()",
    (text) => {
      expect(emailProblem(text) === null).toBe(serverAccepts(text));
    }
  );

  it("the lists above are not vacuous", () => {
    expect(REFUSED.filter(serverAccepts)).toEqual([]);
    expect(ACCEPTED.filter((text) => !serverAccepts(text))).toEqual([]);
  });
});
