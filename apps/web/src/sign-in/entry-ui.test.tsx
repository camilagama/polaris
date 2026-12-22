import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SUPPORT_EMAIL } from "../lib/support-contact";
import { challengeAlertId, EntryScreen, SubmitButton } from "./entry-ui";
import { ENTRY_ART_PHRASE } from "./sign-in-texts";
import type { Challenge } from "./turnstile";

type ChallengeState = Challenge["state"];

const ALERT_ID = challengeAlertId("form");
const FOCUSABLE = /<(a|button|input|select|textarea)\b|tabindex=|href=/;
const DISABLED_ATTR = /\sdisabled=/;
const AN_ANSWER_TIME = /respond|prazo|horas|dias úteis|em até/u;

const challengeIn = (state: ChallengeState): Challenge => ({
  containerRef: { current: null },
  getToken: () => Promise.resolve(null),
  retry: () => undefined,
  state,
});

const button = (state: ChallengeState, pending = false) =>
  renderToStaticMarkup(
    <SubmitButton
      alertId={ALERT_ID}
      challenge={challengeIn(state)}
      disabled={false}
      pending={pending}
      pendingText="Entrando…"
    >
      Entrar
    </SubmitButton>
  );

describe("SubmitButton with the challenge script blocked (N-1)", () => {
  it("is aria-disabled, still reachable, and names the alert that says why", () => {
    const markup = button("blocked");
    expect(markup).toContain('aria-disabled="true"');
    expect(markup).toContain(`aria-describedby="${ALERT_ID}"`);
    // `aria-disabled`, not `disabled`: the focus and the screen reader still reach it
    expect(markup).not.toMatch(DISABLED_ATTR);
    expect(markup).toContain(">Entrar<");
  });

  it("is normal again in every other state of the challenge", () => {
    for (const state of [
      "checking",
      "idle",
      "interactive",
    ] as const satisfies readonly ChallengeState[]) {
      const markup = button(state);
      expect(markup).not.toContain('aria-disabled="');
      expect(markup).not.toContain("aria-describedby=");
    }
  });

  it("is off the same way for a pause, naming the alert of the pause", () => {
    const markup = renderToStaticMarkup(
      <SubmitButton offBy="pause-alert" pending={false} pendingText="Trocando…">
        Trocar senha
      </SubmitButton>
    );
    expect(markup).toContain('aria-disabled="true"');
    expect(markup).toContain('aria-describedby="pause-alert"');
    expect(markup).not.toMatch(DISABLED_ATTR);
    expect(markup).toContain(">Trocar senha<");
  });

  it("names both reasons when the challenge is blocked and a pause is on", () => {
    const markup = renderToStaticMarkup(
      <SubmitButton
        alertId={ALERT_ID}
        challenge={challengeIn("blocked")}
        offBy="pause-alert"
        pending={false}
        pendingText="Entrando…"
      >
        Entrar
      </SubmitButton>
    );
    expect(markup).toContain('aria-disabled="true"');
    expect(markup).toContain(`aria-describedby="${ALERT_ID} pause-alert"`);
  });

  it("keeps its own pending state apart from the block", () => {
    const markup = button("idle", true);
    expect(markup).toContain('aria-busy="true"');
    expect(markup).toContain(">Entrando…<");
  });

  it("derives the alert id from the form, one place for both parts", () => {
    expect(challengeAlertId("a")).not.toBe(challengeAlertId("b"));
  });
});

describe("EntryScreen outside the entry pages (t239)", () => {
  const screen = (props: Partial<Parameters<typeof EntryScreen>[0]> = {}) =>
    renderToStaticMarkup(
      <EntryScreen title="Abra a sua loja" {...props}>
        <p>conteúdo</p>
      </EntryScreen>
    );

  it("is the card of the entry, with the two legal links, by default", () => {
    const markup = screen();
    expect(markup).toContain("max-w-[23.75rem]");
    expect(markup).toContain("Termos de Uso");
    expect(markup).toContain("Política de Privacidade");
    // the brand is a name, not a link, where nobody is going back to the start
    expect(markup).not.toContain('href="/"');
  });

  it("is wider for the acceptance and a reading column for a legal text", () => {
    expect(screen({ width: "wide" })).toContain("max-w-form");
    const reading = screen({ width: "reading" });
    expect(reading).toContain("max-w-[calc(68ch+3rem)]");
    // the title of a text is the page title of the scale (24/32, 22/28 with touch), like every other screen
    expect(reading).toContain("text-title");
  });

  it("drops the legal links where the page is one of them, and links the brand to the start", () => {
    const markup = screen({ brandHref: "/", legalLinks: false });
    expect(markup).not.toContain("Termos de Uso");
    expect(markup).toContain('href="/"');
  });

  it("says its one line of support under the title", () => {
    expect(screen({ support: "Uma linha de apoio." })).toContain(
      "Uma linha de apoio."
    );
  });
});

describe("EntryScreen with the line of help (AC-6)", () => {
  const screen = (help: boolean) =>
    renderToStaticMarkup(
      <EntryScreen help={help} title="Entrar">
        <p>corpo</p>
      </EntryScreen>
    );

  it("says 'Precisa de ajuda? Escreva para' and the address, as a mailto link with its name", () => {
    const markup = screen(true);
    expect(markup).toContain("Precisa de ajuda? Escreva para");
    expect(markup).toContain(`href="mailto:${SUPPORT_EMAIL}"`);
    expect(markup).toContain(
      `aria-label="Escrever para o suporte: ${SUPPORT_EMAIL}"`
    );
    expect(markup).toContain(`>${SUPPORT_EMAIL}</a>`);
  });

  it("promises no time of answer", () => {
    expect(screen(true).toLowerCase()).not.toMatch(AN_ANSWER_TIME);
  });

  it("is not there unless the screen asks for it", () => {
    expect(screen(false)).not.toContain("Precisa de ajuda?");
  });
});

describe("EntryScreen in two halves from 1024 px (S-50)", () => {
  const screen = (props: Partial<Parameters<typeof EntryScreen>[0]> = {}) =>
    renderToStaticMarkup(
      <EntryScreen title="Entrar" {...props}>
        <p>corpo</p>
      </EntryScreen>
    );
  const half = (markup: string) =>
    markup.slice(markup.indexOf("data-entry-art"));
  const markupBefore = (markup: string) =>
    markup.slice(markup.lastIndexOf("<div", markup.indexOf("data-entry-art")));

  it("puts the drawing of the Início and the line about the product in the right half", () => {
    const markup = screen();
    expect(markup).toContain('data-skeleton-art="home"');
    expect(markup).toContain(ENTRY_ART_PHRASE);
    expect(markup).toContain("lg:grid-cols-2");
  });

  it("keeps the half out of the accessibility tree and of the tab order, with no link", () => {
    const art = half(screen());
    expect(art.startsWith('data-entry-art=""')).toBe(true);
    expect(markupBefore(screen())).toContain('aria-hidden="true"');
    expect(art).not.toMatch(FOCUSABLE);
    expect(art).not.toContain("aria-label");
    expect(art).not.toContain("<img");
    expect(art).not.toContain("<image");
  });

  it("only draws it for the entry card: the reading column and the acceptance stay one column", () => {
    for (const width of ["reading", "wide"] as const) {
      const markup = screen({ width });
      expect(markup).not.toContain("data-entry-art");
      expect(markup).not.toContain("lg:grid-cols-2");
    }
  });

  it("lets a page of the same frame stay one column", () => {
    expect(screen({ halves: false })).not.toContain("data-entry-art");
  });

  it("centers the two-half card by a fixed height, never by the live one; one column stays at the top", () => {
    const markup = screen();
    expect(markup).toContain("flex min-h-dvh flex-col");
    expect(markup).toContain("md:pt-[max(2rem,(100dvh-27.25rem)/2)]");
    expect(markup).not.toContain("md:pt-24");
    expect(markup).not.toContain("place-items-center");
    expect(screen({ halves: false })).toContain("md:pt-24");
  });
});
