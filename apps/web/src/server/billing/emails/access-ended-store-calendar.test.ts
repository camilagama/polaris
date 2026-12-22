import { describe, expect, it } from "vitest";
import { accessEndedContent } from "./access-ended";
import type { BillingEmailStore } from "./content";

const STORE: BillingEmailStore = {
  appOrigin: "https://dash.exemplo.app",
  name: "Loja Aurora",
  timeZone: "America/Sao_Paulo",
};

describe("the e-mail of the end of the Pro access, in the store's calendar", () => {
  it("names the day the access ended in São Paulo, not the UTC day, and keeps the reassurance", () => {
    const content = accessEndedContent({
      endedAt: new Date("2026-10-30T02:30:00.000Z"),
      overLimit: null,
      store: STORE,
    });

    expect(content.paragraphs[0]).toBe(
      "O acesso Pro da loja Loja Aurora terminou em 29 de outubro de 2026. A loja está no plano Free. Seus dados e seu histórico continuam aqui."
    );
  });

  it("writes the heading with the store's whole name and says Free, never Pro", () => {
    const content = accessEndedContent({
      endedAt: new Date("2026-10-29T15:00:00.000Z"),
      overLimit: null,
      store: STORE,
    });

    expect(content.heading).toBe("A loja Loja Aurora voltou ao plano Free");
  });

  it("ends the window of the choice on the last day it covers: a window that closes at midnight does not include the next day", () => {
    const content = accessEndedContent({
      endedAt: new Date("2026-10-30T15:00:00.000Z"),
      overLimit: {
        chooseUntil: new Date("2026-11-06T03:00:00.000Z"),
        limit: 50,
        variants: 73,
      },
      store: STORE,
    });

    expect(content.paragraphs.join(" ")).toContain(
      "até 5 de novembro de 2026, você escolhe"
    );
  });
});
