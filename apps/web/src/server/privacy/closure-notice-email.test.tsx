import type { ClosureNoticeDelivery } from "@polaris/db/privacy-maintenance";
import { CLOSURE_RECOVERY_WINDOW_DAYS } from "@polaris/domain/organization/closure";
import {
  CLOSURE_DELETABLE_AFTER_DAYS,
  CLOSURE_FIRST_NOTICE_LEAD_DAYS,
  CLOSURE_NOTICE_MILESTONES,
  CLOSURE_PURGE_SCHEDULE_LEAD_DAYS,
} from "@polaris/domain/organization/closure-deadlines";
import { afterEach, describe, expect, it, vi } from "vitest";
import { copyClosedText } from "../../organization/closed-store-model";
import {
  closureNoticeContent,
  closureNoticeDeletionDate,
  closureNoticePanelUrl,
  createResendClosureNoticeSender,
  formatCalendarDate,
  renderClosureNoticeEmail,
} from "./closure-notice-email";

const STORE = "Loja de Teste";
const LINE_BREAK = /[\r\n]/;

const DAYS_LEFT_START = /^Faltam/;

// what invites the owner to ask for a copy
const COPY_INVITATION = /peça|cópia agora|guardar uma cópia|solicit/i;

const base: ClosureNoticeDelivery = {
  deletableFrom: new Date("2027-01-18T03:00:00.000Z"),
  deletionDate: "2027-01-18",
  dueAt: new Date("2027-01-11T03:00:00.000Z"),
  milestone: "d7",
  noticeId: "0199f0aa-2b3c-7d4e-8f90-123456789abc",
  organizationId: "org_closure_notice",
  organizationName: STORE,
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

const milestones = [
  "closure",
  "d30",
  "d7",
  "deletion_day",
  "rescheduled",
] as const;

function bodyOf(delivery: ClosureNoticeDelivery): string {
  const content = closureNoticeContent(delivery);
  return [content.heading, ...content.paragraphs].join("\n");
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the content of a closure notice", () => {
  it("covers every milestone of the domain", () => {
    expect([...milestones].sort()).toEqual(
      [...CLOSURE_NOTICE_MILESTONES].sort()
    );
  });

  for (const milestone of milestones) {
    it(`has a subject, a heading and paragraphs for ${milestone}, names the store in the subject and in the body`, () => {
      const delivery = notice({
        milestone,
        purgeFrom: new Date("2027-02-03T03:00:00.000Z"),
      });
      const content = closureNoticeContent(delivery);

      expect(content.subject.length).toBeGreaterThan(0);
      expect(content.heading.length).toBeGreaterThan(0);
      expect(content.paragraphs.length).toBeGreaterThan(0);
      expect(content.paragraphs.join(" ")).toContain(STORE);
      expect(content.subject).toContain(`da sua loja ${STORE} no Polaris`);
    });

    it(`says "a partir de" wherever ${milestone} names a deletion date`, () => {
      const body = bodyOf(
        notice({ milestone, purgeFrom: new Date("2027-02-03T03:00:00.000Z") })
      );
      expect(body).toContain("a partir de");
    });
  }

  it("uses the days of the domain in the closure notice", () => {
    const body = bodyOf(notice({ milestone: "closure" }));
    expect(CLOSURE_DELETABLE_AFTER_DAYS).toBe(90);
    expect(CLOSURE_RECOVERY_WINDOW_DAYS).toBe(30);
    expect(body).toContain(`${CLOSURE_DELETABLE_AFTER_DAYS} dias`);
    expect(body).toContain(`${CLOSURE_RECOVERY_WINDOW_DAYS} dias`);
  });

  it("writes the dates in the organization's time zone, not in UTC", () => {
    const requestedAt = new Date("2026-10-21T02:30:00.000Z");
    const manaus = bodyOf(
      notice({ milestone: "closure", requestedAt, timeZone: "America/Manaus" })
    );
    expect(manaus).toContain("em 20 de outubro de 2026");
    expect(manaus).not.toContain("em 21 de outubro de 2026");

    // 16:00 UTC on the 20th is already the 21st in Tokyo
    const tokyo = bodyOf(
      notice({
        milestone: "closure",
        requestedAt: new Date("2026-10-20T16:00:00.000Z"),
        timeZone: "Asia/Tokyo",
      })
    );
    expect(tokyo).toContain("em 21 de outubro de 2026");
  });

  it("formats a calendar date in Portuguese", () => {
    expect(formatCalendarDate("2027-01-18")).toBe("18 de janeiro de 2027");
  });

  it("writes the first of the month as the ordinal, and no other day", () => {
    expect(formatCalendarDate("2027-02-01")).toBe("1º de fevereiro de 2027");
    expect(formatCalendarDate("2027-02-10")).toBe("10 de fevereiro de 2027");
    expect(formatCalendarDate("2027-02-11")).toBe("11 de fevereiro de 2027");
    const first = notice({
      deletionDate: "2027-02-01",
      milestone: "d30",
      requestedAt: new Date("2026-11-03T12:00:00.000Z"),
    });
    expect(bodyOf(first)).toContain("a partir de 1º de fevereiro de 2027");
    expect(closureNoticeContent(first).subject).toBe(
      `Faltam ${CLOSURE_FIRST_NOTICE_LEAD_DAYS} dias: os dados da sua loja ${STORE} no Polaris podem ser apagados a partir de 1º de fevereiro de 2027`
    );
  });

  it("names the store in the five subjects, on one line", () => {
    const subjects = milestones.map(
      (milestone) =>
        closureNoticeContent(
          notice({
            milestone,
            organizationName: "  Loja\nAurora  ",
            purgeFrom: new Date("2027-02-03T03:00:00.000Z"),
          })
        ).subject
    );
    for (const subject of subjects) {
      expect(subject).toContain("da sua loja Loja Aurora no Polaris");
      expect(subject).not.toMatch(LINE_BREAK);
    }
  });

  it("has the button to the panel before D and none from D on", () => {
    const before = [
      notice({ milestone: "closure" }),
      notice({ milestone: "d30" }),
      notice({ milestone: "d7" }),
    ];
    const fromD = [
      notice({
        dueAt: new Date("2027-01-18T03:00:00.000Z"),
        milestone: "deletion_day",
      }),
      notice({
        dueAt: new Date("2027-01-20T15:00:00.000Z"),
        milestone: "d7",
        reissue: 1,
      }),
      notice({
        dueAt: new Date("2027-01-25T12:00:00.000Z"),
        milestone: "rescheduled",
        purgeFrom: new Date("2027-02-01T12:00:00.000Z"),
      }),
    ];
    for (const delivery of before) {
      expect(closureNoticeContent(delivery).actionLabel).toBe("Abrir o painel");
    }
    for (const delivery of fromD) {
      expect(closureNoticeContent(delivery).actionLabel).toBeNull();
    }
  });

  it("offers the copy until 00:00 of D, the limit the server applies, in the notices before D", () => {
    for (const [milestone, dueAt] of [
      ["closure", new Date("2026-10-20T12:00:00.000Z")],
      ["d30", new Date("2026-12-19T03:00:00.000Z")],
      ["d7", new Date("2027-01-11T03:00:00.000Z")],
    ] as const) {
      const body = bodyOf(notice({ dueAt, milestone }));
      expect(body).toContain(
        "Se quiser guardar uma cópia dos dados, peça pelo painel até 18 de janeiro de 2027, 00:00 (horário da sua loja)."
      );
      expect(body).not.toContain("terminou");
    }
  });

  it("offers the copy until D in a d7 sent again or a purge rescheduled before D: the server still takes the request", () => {
    for (const delivery of [
      notice({
        dueAt: new Date("2027-01-12T15:00:00.000Z"),
        milestone: "d7",
        reissue: 1,
      }),
      notice({
        dueAt: new Date("2027-01-17T14:59:59.000Z"),
        milestone: "rescheduled",
        purgeFrom: new Date("2027-02-01T12:00:00.000Z"),
      }),
    ]) {
      const body = bodyOf(delivery);
      expect(body).toContain(
        "Se quiser guardar uma cópia dos dados, peça pelo painel até 18 de janeiro de 2027, 00:00 (horário da sua loja)."
      );
      expect(body).not.toContain("terminou");
    }
  });

  it("writes the limit of the copy as the first instant of D in the organization's time zone", () => {
    const body = bodyOf(
      notice({
        deletableFrom: new Date("2027-01-18T04:00:00.000Z"),
        milestone: "d30",
        timeZone: "America/Manaus",
      })
    );
    expect(body).toContain("até 18 de janeiro de 2027, 00:00");
  });

  it("says the time for the copy is over, with D and its hour, in D, a d7 sent again and a rescheduled purge", () => {
    const over = [
      notice({
        dueAt: new Date("2027-01-18T03:00:00.000Z"),
        milestone: "deletion_day",
      }),
      notice({
        dueAt: new Date("2027-01-25T12:00:00.000Z"),
        milestone: "deletion_day",
      }),
      notice({
        dueAt: new Date("2027-01-20T15:00:00.000Z"),
        milestone: "d7",
        reissue: 1,
      }),
      notice({
        dueAt: new Date("2027-01-25T12:00:00.000Z"),
        milestone: "rescheduled",
        purgeFrom: new Date("2027-02-01T12:00:00.000Z"),
      }),
      // a late d7 of the job, due on D or later, does not promise a limit already gone
      notice({ dueAt: new Date("2027-01-18T05:00:00.000Z"), milestone: "d7" }),
    ];
    for (const delivery of over) {
      const body = bodyOf(delivery);
      expect(body).toContain(
        "O prazo para pedir uma cópia dos dados terminou em 18 de janeiro de 2027, 00:00 (horário da sua loja). Depois de apagados, os dados não podem ser recuperados."
      );
      expect(body).not.toContain("peça pelo painel até");
      expect(body.split("Depois de apagados").length).toBe(2);
    }
  });

  it("writes the original D in the time-over text, not the new date of a purge sent again or rescheduled", () => {
    const rescheduled = bodyOf(
      notice({
        dueAt: new Date("2027-02-10T12:00:00.000Z"),
        milestone: "rescheduled",
        purgeFrom: new Date("2027-02-17T12:00:00.000Z"),
      })
    );
    expect(rescheduled).toContain(
      "podem ser apagados a partir de 17 de fevereiro de 2027"
    );
    expect(rescheduled).toContain("terminou em 18 de janeiro de 2027, 00:00");
    const sentAgain = bodyOf(
      notice({
        dueAt: new Date("2027-01-20T15:00:00.000Z"),
        milestone: "d7",
        reissue: 1,
      })
    );
    expect(sentAgain).toContain(
      "podem ser apagados a partir de 27 de janeiro de 2027"
    );
    expect(sentAgain).toContain("terminou em 18 de janeiro de 2027, 00:00");
  });

  it("writes the hour of the end of the time in the organization's time zone", () => {
    const body = bodyOf(
      notice({
        deletableFrom: new Date("2027-01-18T04:00:00.000Z"),
        dueAt: new Date("2027-01-18T12:00:00.000Z"),
        milestone: "deletion_day",
        timeZone: "America/Manaus",
      })
    );
    expect(body).toContain("terminou em 18 de janeiro de 2027, 00:00");
  });

  it("invites no request for a copy in any notice due at D or later, and offers it in every one due before", () => {
    const deletableFrom = base.deletableFrom.getTime();
    const instants = [
      0,
      1000,
      60_000,
      3_600_000,
      86_400_000,
      7 * 86_400_000,
      40 * 86_400_000,
    ].map((offset) => new Date(deletableFrom + offset));
    for (const milestone of milestones) {
      for (const dueAt of instants) {
        for (const reissue of [0, 1]) {
          const body = bodyOf(
            notice({
              dueAt,
              milestone,
              purgeFrom: new Date(dueAt.getTime() + 7 * 86_400_000),
              reissue,
            })
          );
          expect(body).not.toMatch(COPY_INVITATION);
          expect(body).toContain(
            "O prazo para pedir uma cópia dos dados terminou em 18 de janeiro de 2027, 00:00"
          );
        }
      }
    }
    for (const milestone of milestones) {
      for (const reissue of [0, 1]) {
        const body = bodyOf(
          notice({
            dueAt: new Date(deletableFrom - 1000),
            milestone,
            purgeFrom: new Date(deletableFrom + 7 * 86_400_000),
            reissue,
          })
        );
        expect(body).toContain(
          "peça pelo painel até 18 de janeiro de 2027, 00:00"
        );
        expect(body).not.toContain("terminou");
      }
    }
  });

  it("says in the headings of D minus 30 and minus 7 days what is coming", () => {
    expect(closureNoticeContent(notice({ milestone: "d30" })).heading).toBe(
      `Faltam ${CLOSURE_FIRST_NOTICE_LEAD_DAYS} dias para os dados da loja poderem ser apagados`
    );
    expect(closureNoticeContent(notice({ milestone: "d7" })).heading).toBe(
      `Faltam ${CLOSURE_PURGE_SCHEDULE_LEAD_DAYS} dias para os dados da loja poderem ser apagados`
    );
  });
});

describe("the subject and the preview of D minus 30 and minus 7 days", () => {
  it("open with the days left, so the two are not the same conversation in the inbox", () => {
    const d30 = closureNoticeContent(notice({ milestone: "d30" }));
    const d7 = closureNoticeContent(notice({ milestone: "d7" }));
    expect(d30.subject).toBe(
      `Faltam ${CLOSURE_FIRST_NOTICE_LEAD_DAYS} dias: os dados da sua loja ${STORE} no Polaris podem ser apagados a partir de 18 de janeiro de 2027`
    );
    expect(d7.subject).toBe(
      `Faltam ${CLOSURE_PURGE_SCHEDULE_LEAD_DAYS} dias: os dados da sua loja ${STORE} no Polaris podem ser apagados a partir de 18 de janeiro de 2027`
    );
    expect(d30.subject).not.toBe(d7.subject);
    expect(d30.preview).toBe(
      `Faltam ${CLOSURE_FIRST_NOTICE_LEAD_DAYS} dias: os dados da loja ${STORE} podem ser apagados a partir de 18 de janeiro de 2027.`
    );
    expect(d7.preview).toBe(
      `Faltam ${CLOSURE_PURGE_SCHEDULE_LEAD_DAYS} dias: os dados da loja ${STORE} podem ser apagados a partir de 18 de janeiro de 2027.`
    );
  });

  it("do not start with a number in the other milestones", () => {
    for (const milestone of [
      "closure",
      "deletion_day",
      "rescheduled",
    ] as const) {
      const content = closureNoticeContent(
        notice({
          milestone,
          purgeFrom: new Date("2027-02-03T03:00:00.000Z"),
        })
      );
      expect(content.subject).not.toMatch(DAYS_LEFT_START);
      expect(content.preview).not.toMatch(DAYS_LEFT_START);
    }
  });

  it("count the real days in a d7 sent again, from the day it is sent", () => {
    const early = closureNoticeContent(
      notice({
        dueAt: new Date("2026-12-29T15:00:00.000Z"),
        milestone: "d7",
        reissue: 1,
      })
    );
    expect(early.heading).toBe(
      "Faltam 20 dias para os dados da loja poderem ser apagados"
    );
    expect(early.subject).toContain("Faltam 20 dias: ");
    expect(early.preview).toContain("Faltam 20 dias: ");
    expect(early.subject).not.toContain("Faltam 7 dias");

    const late = closureNoticeContent(
      notice({
        dueAt: new Date("2027-01-15T15:00:00.000Z"),
        milestone: "d7",
        reissue: 1,
      })
    );
    expect(late.heading).toBe(
      "Faltam 7 dias para os dados da loja poderem ser apagados"
    );
    expect(late.subject).toContain("Faltam 7 dias: ");
    expect(late.subject).toContain("a partir de 22 de janeiro de 2027");
  });

  it("count the day in the store's calendar near midnight", () => {
    const content = closureNoticeContent(
      notice({
        dueAt: new Date("2027-01-11T02:59:00.000Z"),
        milestone: "d7",
      })
    );
    expect(content.heading).toBe(
      "Faltam 8 dias para os dados da loja poderem ser apagados"
    );
  });
});

describe("the first day of deletion of a notice", () => {
  it("is D for a d7 sent on time", () => {
    expect(closureNoticeDeletionDate(notice({ milestone: "d7" }))).toBe(
      "2027-01-18"
    );
  });

  it("is 7 days after the local date it was sent again for a d7 reissued after D", () => {
    expect(
      closureNoticeDeletionDate(
        notice({
          dueAt: new Date("2027-01-20T15:00:00.000Z"),
          milestone: "d7",
          reissue: 1,
        })
      )
    ).toBe("2027-01-27");
  });

  it("is the local date of the release of the hold for a rescheduled purge", () => {
    expect(
      closureNoticeDeletionDate(
        notice({
          milestone: "rescheduled",
          purgeFrom: new Date("2027-02-03T01:00:00.000Z"),
        })
      )
    ).toBe("2027-02-02");
  });

  it("is D for the other milestones", () => {
    for (const milestone of ["closure", "d30", "deletion_day"] as const) {
      expect(closureNoticeDeletionDate(notice({ milestone }))).toBe(
        "2027-01-18"
      );
    }
  });
});

describe("the panel and the e-mails after D", () => {
  it("say the same sentence of the end of the copy, with the same date and time (AC-7)", () => {
    const content = closureNoticeContent(
      notice({ dueAt: base.deletableFrom, milestone: "deletion_day" })
    );
    expect(content.paragraphs).toContain(
      copyClosedText({
        canRecover: false,
        deletableFrom: base.deletableFrom.toISOString(),
        deletionDate: base.deletionDate,
        exportOpenUntil: base.deletableFrom.toISOString(),
        id: "0199c2d0-0000-7000-8000-00000000a001",
        name: STORE,
        phase: "deletable",
        recoverUntil: base.recoverUntil.toISOString(),
        renewal: null,
        requestedAt: base.requestedAt.toISOString(),
        timezone: base.timeZone,
      })
    );
  });
});

describe("the panel link", () => {
  it("is the panel of the closed store on the origin, with no store, query or token", () => {
    expect(
      closureNoticePanelUrl("https://app.example.invalid/some/path?token=x")
    ).toBe("https://app.example.invalid/loja-encerrada");
  });
});

describe("the rendered e-mail", () => {
  it("has the panel URL in the HTML and in the plain text", async () => {
    const message = await renderClosureNoticeEmail(
      notice(),
      "https://app.example.invalid/some/path?token=x"
    );
    expect(message.html).toContain(
      "https://app.example.invalid/loja-encerrada"
    );
    expect(message.text).toContain(
      "https://app.example.invalid/loja-encerrada"
    );
    expect(message.html).not.toContain("token=x");
    expect(message.text).not.toContain("token=x");
    expect(message.subject).toContain(STORE);
    expect(message.html).toContain("Abrir o painel");
    expect(message.text).toContain("Abrir o painel");
    expect(message.text).toContain("Se o botão não funcionar");
    expect(message.text).toContain("Para abrir o painel, entre no Polaris");
  });

  it("from D on, renders no button and no link to the panel", async () => {
    const message = await renderClosureNoticeEmail(
      notice({
        dueAt: new Date("2027-01-18T03:00:00.000Z"),
        milestone: "deletion_day",
      }),
      "https://app.example.invalid"
    );
    for (const part of [message.html, message.text]) {
      expect(part).not.toContain("Abrir o painel");
      expect(part).not.toContain("Ver a loja encerrada");
      expect(part).not.toContain("Para abrir o painel");
      expect(part).not.toContain("Se o botão não funcionar");
      expect(part).not.toContain("https://app.example.invalid");
      // the copy line and the warning stay
      expect(part).toContain("O prazo para pedir uma cópia dos dados terminou");
    }
    expect(message.html).not.toContain("<a ");
    expect(message.subject).toBe(
      `Os dados da sua loja ${STORE} no Polaris podem ser apagados a partir de hoje`
    );
  });

  it("ends every milestone with the footer that never asks for a password, a code or a payment", async () => {
    const footer =
      "O Polaris nunca pede senha, código ou pagamento por e-mail.";
    const messages = await Promise.all(
      milestones.map((milestone) =>
        renderClosureNoticeEmail(
          notice({
            milestone,
            purgeFrom: new Date("2027-02-03T03:00:00.000Z"),
          }),
          "https://app.example.invalid"
        )
      )
    );
    for (const message of messages) {
      expect(message.text).toContain(footer);
      expect(message.html).toContain("nunca pede senha, código ou pagamento");
      expect(message.text).not.toContain("nunca pede a sua senha");
    }
  });

  it("escapes the store's name in the HTML", async () => {
    const message = await renderClosureNoticeEmail(
      notice({ organizationName: "Loja <b>&" }),
      "https://app.example.invalid"
    );
    expect(message.html).not.toContain("<b>");
    expect(message.html).toContain("Loja &lt;b&gt;&amp;");
    expect(message.text).toContain("Loja <b>&");
  });

  it("renders the same message twice for the same notice", async () => {
    const first = await renderClosureNoticeEmail(
      notice(),
      "https://app.example.invalid"
    );
    const second = await renderClosureNoticeEmail(
      notice(),
      "https://app.example.invalid"
    );
    expect(second).toEqual(first);
  });
});

describe("the sender of the provider", () => {
  const message = {
    html: "<p>oi</p>",
    idempotencyKey: "0199f0aa-2b3c-7d4e-8f90-123456789abc",
    subject: "assunto",
    text: "oi",
    to: "dono@example.invalid",
  };
  const sender = createResendClosureNoticeSender({
    apiKey: "re_test_key_not_real",
    from: "Polaris <avisos@example.invalid>",
  });

  function stubFetch(status: number, body = "echo dono@example.invalid") {
    const response = new Response(body, { status });
    const cancel = vi.spyOn(response.body as ReadableStream, "cancel");
    const text = vi.spyOn(response, "text");
    const json = vi.spyOn(response, "json");
    const fetchMock = vi.fn(() => Promise.resolve(response));
    vi.stubGlobal("fetch", fetchMock);
    return { cancel, fetchMock, json, text };
  }

  const providerError = (
    name: string,
    detail = "Invalid `to` field: dono@example.invalid"
  ) => JSON.stringify({ message: detail, name, statusCode: 422 });

  it("posts to the provider with the idempotency key and the bearer key, and never reads the body", async () => {
    const { cancel, fetchMock, json, text } = stubFetch(200);

    const result = await sender(message);

    expect(result).toEqual({ outcome: "sent" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers["Idempotency-Key"]).toBe(message.idempotencyKey);
    expect(headers.Authorization).toBe("Bearer re_test_key_not_real");
    expect(JSON.parse(init.body as string).to).toEqual([message.to]);
    expect(text).not.toHaveBeenCalled();
    expect(json).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalled();
  });

  for (const status of [400, 422]) {
    it(`fails for good on ${status} with validation_error, keeping only the error's name`, async () => {
      stubFetch(status, providerError("validation_error"));
      const result = await sender(message);
      expect(result).toEqual({
        code: "validation_error",
        outcome: "rejected",
        status,
      });
      // nothing of the provider's message (which echoes the address) is kept
      expect(JSON.stringify(result)).not.toContain("dono@example.invalid");
    });
  }

  it("asks for a retry on a validation_error about another field (the reply-to is ours to fix)", async () => {
    stubFetch(
      422,
      providerError("validation_error", "Invalid `reply_to` field.")
    );
    expect(await sender(message)).toEqual({
      code: "validation_error",
      outcome: "retry",
      status: 422,
    });
  });

  it("asks for a retry on a 422 that is a mistake of ours (the sender), not the message's", async () => {
    stubFetch(422, providerError("invalid_from_address"));
    expect(await sender(message)).toEqual({
      code: "invalid_from_address",
      outcome: "retry",
      status: 422,
    });
  });

  it("keeps no error name that is not a short code", async () => {
    stubFetch(422, providerError("Invalid to: dono@example.invalid"));
    expect(await sender(message)).toEqual({
      code: null,
      outcome: "retry",
      status: 422,
    });
  });

  for (const status of [400, 401, 403, 409, 429, 500, 503]) {
    it(`asks for a retry on ${status} with a body that is not the provider's error`, async () => {
      stubFetch(status);
      expect(await sender(message)).toEqual({
        code: null,
        outcome: "retry",
        status,
      });
    });
  }

  it("asks for a retry, with no status, when the network fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("boom dono@example.invalid")))
    );
    expect(await sender(message)).toEqual({
      code: null,
      outcome: "retry",
      status: null,
    });
  });
});

describe("the stop headers of the sender", () => {
  const message = {
    html: "<p>oi</p>",
    idempotencyKey: "activation-notice/0199f0aa-2b3c-7d4e-8f90-123456789abc",
    subject: "assunto",
    text: "oi",
    to: "dono@example.invalid",
  };
  const stop = {
    "List-Unsubscribe": "<https://app.example.invalid/api/parar-dicas?t=a.b>",
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
  const sender = createResendClosureNoticeSender({
    apiKey: "re_test_key_not_real",
    from: "Polaris <avisos@example.invalid>",
  });

  function stubFetch() {
    const fetchMock = vi.fn(() =>
      Promise.resolve(new Response("{}", { status: 200 }))
    );
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  function sentBody(fetchMock: ReturnType<typeof stubFetch>) {
    const [, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    return JSON.parse(init.body as string) as Record<string, unknown>;
  }

  it("sends no headers field at all when the message has none", async () => {
    const fetchMock = stubFetch();
    await sender(message);
    expect(Object.keys(sentBody(fetchMock))).not.toContain("headers");
  });

  it("passes the two stop headers to the provider as they are", async () => {
    const fetchMock = stubFetch();
    expect(await sender({ ...message, headers: stop })).toEqual({
      outcome: "sent",
    });
    expect(sentBody(fetchMock).headers).toEqual(stop);
  });

  const refused: [string, Record<string, unknown>][] = [
    [
      "a CR/LF in List-Unsubscribe",
      {
        ...stop,
        "List-Unsubscribe": "<https://a.invalid/>\r\nBcc: x@y.invalid",
      },
    ],
    [
      "a bare LF in List-Unsubscribe-Post",
      { ...stop, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click\nX: y" },
    ],
    ["a bare CR", { ...stop, "List-Unsubscribe": "<https://a.invalid/>\r" }],
    [
      "another control character",
      { ...stop, "List-Unsubscribe": "<https://a.invalid/>\u0000" },
    ],
    ["another header", { ...stop, Bcc: "x@y.invalid" }],
    ["an empty value", { ...stop, "List-Unsubscribe": "" }],
    ["a value that is not text", { ...stop, "List-Unsubscribe-Post": 1 }],
    ["only one of the two", { "List-Unsubscribe": stop["List-Unsubscribe"] }],
    [
      "a header name in another case",
      {
        "list-unsubscribe": stop["List-Unsubscribe"],
        "List-Unsubscribe-Post": stop["List-Unsubscribe-Post"],
      },
    ],
    [
      "a character outside visible ASCII",
      { ...stop, "List-Unsubscribe": "<https://a.invalid/\u2028>" },
    ],
  ];
  for (const [label, headers] of refused) {
    it(`refuses ${label}, before anything goes to the provider`, async () => {
      const fetchMock = stubFetch();
      await expect(
        sender({
          ...message,
          headers: headers as unknown as typeof stop,
        })
      ).rejects.toThrow("email_header_refused");
      expect(fetchMock).not.toHaveBeenCalled();
    });
  }
});
