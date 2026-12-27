import type { ClosureNoticeDelivery } from "@polaris/db/privacy-maintenance";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type ClosureNoticeSendResult,
  closureNoticeContent,
  closureNoticeDeletionDate,
  createResendClosureNoticeSender,
  renderClosureNoticeEmail,
} from "./closure-notice-email";

const ORIGIN = "https://app.example.invalid";
const PANEL_URL = `${ORIGIN}/loja-encerrada`;
const SIGN_IN =
  "Para abrir o painel, entre no Polaris com a sua conta de dono da loja.";

const base: ClosureNoticeDelivery = {
  deletableFrom: new Date("2027-01-18T03:00:00.000Z"),
  deletionDate: "2027-01-18",
  dueAt: new Date("2027-01-11T03:00:00.000Z"),
  milestone: "d7",
  noticeId: "0199f0aa-2b3c-7d4e-8f90-123456789abc",
  organizationId: "org_closure_notice",
  organizationName: "Loja de Teste",
  purgeFrom: null,
  recoverUntil: new Date("2026-11-19T12:00:00.000Z"),
  reissue: 0,
  requestedAt: new Date("2026-10-20T12:00:00.000Z"),
  timeZone: "America/Sao_Paulo",
  userId: "user_owner",
};

function notice(
  overrides: Partial<ClosureNoticeDelivery> = {}
): ClosureNoticeDelivery {
  return { ...base, ...overrides };
}

const RE_HREF = /href="([^"]*)"/g;
const RE_H2 = /<h2[^>]*>([^<]*)<\/h2>/;
// the hidden line the inbox shows next to the subject
const RE_PREVIEW = /data-skip-in-text="true">([^<]*)/;

// the milestones besides d7, each as it goes out on schedule
const request = notice({ dueAt: base.requestedAt, milestone: "closure" });
const d30 = notice({
  dueAt: new Date("2026-12-19T03:00:00.000Z"),
  milestone: "d30",
});
const rescheduled = notice({
  dueAt: new Date("2027-01-12T12:00:00.000Z"),
  milestone: "rescheduled",
  purgeFrom: new Date("2027-02-17T12:00:00.000Z"),
});
const deletionDay = notice({
  dueAt: base.deletableFrom,
  milestone: "deletion_day",
});

// what the person reads: React splits a sentence with a value in it with an empty comment
function visible(part: string): string {
  return part.replaceAll("<!-- -->", "").replaceAll(/\s+/g, " ");
}

function renderEach(deliveries: ClosureNoticeDelivery[]) {
  return Promise.all(
    deliveries.map(async (delivery) => ({
      ...(await renderClosureNoticeEmail(delivery, ORIGIN)),
      delivery,
    }))
  );
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the dates the owner reads in a closure notice", () => {
  it("says when the store was closed, in every notice after the request", () => {
    for (const delivery of [d30, notice(), deletionDay, rescheduled]) {
      expect(
        closureNoticeContent(delivery).paragraphs[0],
        delivery.milestone
      ).toContain("encerrada em 20 de outubro de 2026");
    }
  });

  it("says until which day and hour the closure can be undone, in the store's calendar", () => {
    const body = closureNoticeContent({
      ...request,
      // 23:30 of the 19th in São Paulo, already the 20th in UTC
      recoverUntil: new Date("2026-11-20T02:30:00.000Z"),
    }).paragraphs.join(" ");
    expect(body).toContain(
      "Você pode desfazer o encerramento nos primeiros 30 dias, até 19 de novembro de 2026, às 23:30."
    );
  });

  it("gives the new first day in the inbox line of a d7 sent again and of a rescheduled purge", () => {
    const sentAgain = notice({
      dueAt: new Date("2027-01-15T15:00:00.000Z"),
      reissue: 1,
    });
    expect(closureNoticeContent(sentAgain).preview).toBe(
      "Faltam 7 dias: os dados da loja Loja de Teste podem ser apagados a partir de 22 de janeiro de 2027."
    );
    expect(closureNoticeContent(rescheduled).preview).toBe(
      "Os dados da loja Loja de Teste podem ser apagados a partir de 17 de fevereiro de 2027."
    );
  });

  it("counts the full 7 days for a d7 sent again just after midnight in the store", () => {
    const delivery = notice({
      // 00:10 of the 20th in São Paulo
      dueAt: new Date("2027-01-20T03:10:00.000Z"),
      reissue: 1,
    });
    expect(closureNoticeDeletionDate(delivery)).toBe("2027-01-27");
  });
});

describe("what a closure notice tells the owner before D", () => {
  it("says to sign in as the owner to open the panel, in the request, D minus 30 and a new date", async () => {
    const rendered = await renderEach([request, d30, rescheduled]);
    for (const { delivery, html, text } of rendered) {
      for (const part of [visible(html), visible(text)]) {
        expect(part, delivery.milestone).toContain(SIGN_IN);
      }
    }
  });

  it("warns in the d7 that what is deleted cannot be recovered", async () => {
    const { html, text } = await renderClosureNoticeEmail(notice(), ORIGIN);
    for (const part of [visible(html), visible(text)]) {
      expect(part).toContain("Depois de apagados, não podem ser recuperados.");
    }
  });

  it("leads the button to the panel and writes the address in full below it", async () => {
    const { html, text } = await renderClosureNoticeEmail(notice(), ORIGIN);
    const links = [...html.matchAll(RE_HREF)].map((match) => match[1]);
    expect(links).toEqual([PANEL_URL]);
    for (const part of [visible(html), visible(text)]) {
      expect(part).toContain(
        `Se o botão não funcionar, abra este endereço: ${PANEL_URL}`
      );
    }
  });

  it("puts the heading of the notice on top and its inbox line next to the subject", async () => {
    const rendered = await renderEach([request, d30, notice(), rescheduled]);
    for (const { delivery, html } of rendered) {
      const content = closureNoticeContent(delivery);
      expect(RE_H2.exec(html)?.[1], delivery.milestone).toBe(content.heading);
      expect(RE_PREVIEW.exec(html)?.[1], delivery.milestone).toBe(
        content.preview
      );
    }
  });
});

const message = {
  html: "<p>corpo em HTML</p>",
  idempotencyKey: "0199f0aa-2b3c-7d4e-8f90-123456789abc",
  subject: "assunto do aviso",
  text: "corpo em texto",
  to: "dono@example.invalid",
};
const config = {
  apiKey: "re_test_key_not_real",
  from: "Polaris <avisos@example.invalid>",
};

function stubProvider(response: () => Response) {
  const fetchMock = vi.fn((_url: string, _init: RequestInit) =>
    Promise.resolve(response())
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("the message handed to the provider", () => {
  async function sentBody(replyTo?: string): Promise<unknown> {
    const fetchMock = stubProvider(() => new Response("{}", { status: 200 }));
    await createResendClosureNoticeSender({
      ...config,
      ...(replyTo === undefined ? {} : { replyTo }),
    })(message);
    return JSON.parse(fetchMock.mock.calls[0]?.[1].body as string);
  }

  const expected = {
    from: config.from,
    html: message.html,
    subject: message.subject,
    text: message.text,
    to: [message.to],
  };

  it("has the sender, the recipient, the subject and each body in its own field", async () => {
    expect(await sentBody()).toEqual(expected);
  });

  it("sends the answers of the owner to the reply-to address, when there is one", async () => {
    expect(await sentBody("suporte@example.invalid")).toEqual({
      ...expected,
      reply_to: "suporte@example.invalid",
    });
  });

  // 403 is the key or the sender's domain: a fix of ours must still be able to send the notice
  it.each([403, 429, 500])(
    "keeps the notice for another try on %i, even with a validation_error about `to`",
    async (status) => {
      stubProvider(
        () =>
          new Response(
            JSON.stringify({
              message: "Invalid `to` field.",
              name: "validation_error",
            }),
            { status }
          )
      );
      expect(await createResendClosureNoticeSender(config)(message)).toEqual({
        code: "validation_error",
        outcome: "retry",
        status,
      });
    }
  );
});

describe("how long the sender waits for the provider", () => {
  function sendToProviderThatAnswersAfter(ms: number | null) {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    // the platform's own timer ignores the fake clock
    vi.spyOn(AbortSignal, "timeout").mockImplementation((limit) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(), limit);
      return controller.signal;
    });
    vi.stubGlobal(
      "fetch",
      (_url: string, init: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(new Error("aborted"))
          );
          if (ms !== null) {
            setTimeout(() => resolve(new Response("{}", { status: 200 })), ms);
          }
        })
    );
    const seen: { result?: ClosureNoticeSendResult } = {};
    createResendClosureNoticeSender(config)(message).then((result) => {
      seen.result = result;
    });
    return seen;
  }

  it("takes an answer that comes after 9 seconds", async () => {
    const seen = sendToProviderThatAnswersAfter(9000);
    await vi.advanceTimersByTimeAsync(9000);
    expect(seen.result).toEqual({ outcome: "sent" });
  });

  it("gives up after 10 seconds without an answer, and asks for another try", async () => {
    const seen = sendToProviderThatAnswersAfter(null);
    await vi.advanceTimersByTimeAsync(9999);
    expect(seen.result).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(seen.result).toEqual({
      code: null,
      outcome: "retry",
      status: null,
    });
  });
});
