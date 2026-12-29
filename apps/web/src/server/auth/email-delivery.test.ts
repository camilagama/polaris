import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createResendAuthEmailDelivery,
  type PasswordAuthEmailDelivery,
} from "./email";

const recipient = "pessoa@example.invalid";
const replyTo = "ajuda@example.invalid";
const token = "codigo-inventado-do-link";
const user = {
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  email: recipient,
  emailVerified: false,
  id: "user-inventado",
  image: null,
  name: "Pessoa Inventada",
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};
const url = "https://polaris.example.invalid/api/auth/rota";

type Send = (delivery: PasswordAuthEmailDelivery) => Promise<void> | undefined;

const sends: [kind: string, send: Send][] = [
  [
    "verification",
    (delivery) => delivery.sendVerificationEmail({ token, url, user }),
  ],
  [
    "password-reset",
    (delivery) => delivery.sendPasswordReset({ token, url, user }),
  ],
  ["unlock", (delivery) => delivery.sendLoginUnlock({ to: recipient, token })],
  [
    "password-changed",
    (delivery) =>
      delivery.sendPasswordNotice({
        eventId: token,
        kind: "changed",
        to: recipient,
      }),
  ],
  [
    "password-set",
    (delivery) =>
      delivery.sendPasswordNotice({
        eventId: token,
        kind: "set",
        to: recipient,
      }),
  ],
  ["exists", (delivery) => delivery.sendExistingAccount?.({ user })],
];

function createDelivery(options: { replyTo?: string } = {}) {
  return createResendAuthEmailDelivery({
    apiKey: "re_chave_inventada",
    appBaseURL: "https://polaris.example.invalid",
    from: "Polaris <auth@example.invalid>",
    ...options,
  });
}

function resendAnswers(status: number) {
  const fetcher = vi.fn<typeof fetch>(() =>
    Promise.resolve(Response.json({}, { status }))
  );
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

function sentBodies(fetcher: ReturnType<typeof resendAnswers>) {
  return fetcher.mock.calls.map(
    ([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>
  );
}

/** A provider that holds the request open; `elapse` fires every deadline up to that many milliseconds. */
function resendNeverAnswers() {
  const deadlines: { controller: AbortController; ms: number }[] = [];
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const controller = new AbortController();
    deadlines.push({ controller, ms });
    return controller.signal;
  });
  let asked: (init: RequestInit | undefined) => void = () => undefined;
  const requested = new Promise<RequestInit | undefined>((resolve) => {
    asked = resolve;
  });
  const fetcher = vi.fn<typeof fetch>(
    (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(init.signal?.reason)
        );
        asked(init);
      })
  );
  vi.stubGlobal("fetch", fetcher);
  return {
    elapse(total: number) {
      for (const { controller, ms } of deadlines) {
        if (ms <= total) {
          controller.abort(new DOMException("demorou", "TimeoutError"));
        }
      }
    },
    requested,
  };
}

let logged = vi.fn<(...data: unknown[]) => void>();

beforeEach(() => {
  logged = vi.fn<(...data: unknown[]) => void>();
  for (const method of ["debug", "error", "info", "log", "warn"] as const) {
    vi.spyOn(console, method).mockImplementation(logged);
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("o endereço de resposta dos e-mails de conta", () => {
  it.each(sends)("vai no e-mail %s quando configurado", async (_, send) => {
    const fetcher = resendAnswers(200);

    await send(createDelivery({ replyTo }));

    expect(sentBodies(fetcher).map((body) => body.reply_to)).toEqual([replyTo]);
  });

  it.each(sends)(
    "nem aparece no e-mail %s sem configuração",
    async (_, send) => {
      const fetcher = resendAnswers(200);

      await send(createDelivery());

      const bodies = sentBodies(fetcher);
      expect(bodies).toHaveLength(1);
      expect(bodies[0]).not.toHaveProperty("reply_to");
    }
  );
});

describe("o corpo do aviso de senha", () => {
  it.each([
    ["changed", "A senha da sua conta do Polaris foi trocada."],
    ["set", "Uma senha foi adicionada à sua conta do Polaris."],
  ] as const)("conta o que aconteceu (%s)", async (kind, what) => {
    const fetcher = resendAnswers(200);

    await createDelivery().sendPasswordNotice({
      eventId: token,
      kind,
      to: recipient,
    });

    expect(sentBodies(fetcher)[0]?.text).toContain(what);
  });
});

describe("o registro de um envio recusado", () => {
  it.each(sends)(
    "diz que foi o e-mail %s, sem o endereço nem o código",
    async (kind, send) => {
      resendAnswers(422);

      await send(createDelivery());

      expect(logged.mock.calls).toEqual([
        [
          expect.objectContaining({
            event: "auth_email_delivery_failed",
            kind,
          }),
        ],
      ]);
      const written = JSON.stringify(logged.mock.calls);
      expect(written).not.toContain(recipient);
      expect(written).not.toContain(token);
      // the logger masks an address on its own: a mask here means one was handed to it
      expect(written).not.toContain("REDACTED");
    }
  );
});

describe("o Resend que não responde", () => {
  it("segura o envio por 10 segundos, depois libera quem chamou sem erro e registra a falha", async () => {
    const { elapse, requested } = resendNeverAnswers();
    let returned = false;
    const sending = createDelivery()
      .sendPasswordReset({ token, url, user })
      .then(() => {
        returned = true;
      });
    const init = await requested;

    elapse(9999);
    expect(init?.signal?.aborted).toBe(false);
    expect(returned).toBe(false);

    elapse(10_000);
    await expect(sending).resolves.toBeUndefined();
    expect(returned).toBe(true);
    expect(logged.mock.calls).toEqual([
      [
        expect.objectContaining({
          event: "auth_email_delivery_failed",
          kind: "password-reset",
        }),
      ],
    ]);
  });
});
