import { afterEach, describe, expect, it, vi } from "vitest";
import type { RuntimeSnapshot } from "./offline-runtime";
import { syncStatusLabel } from "./sync-status";

function ready(overrides: Partial<RuntimeSnapshot> = {}): RuntimeSnapshot {
  return {
    bootstrapped: true,
    counts: { pending: 0, rejected: 0, sending: 0 },
    dataVersion: 0,
    expiredWhileOpen: false,
    lastSyncAt: null,
    leaseExpiresAt: null,
    legalAcceptanceRequired: false,
    online: true,
    organizationClosed: false,
    phase: "ready",
    reason: null,
    renewalRefused: false,
    sessionRefused: false,
    syncing: false,
    ...overrides,
  };
}

const NEAR = " · perto do limite de 10.000 neste aparelho";
const REACHED = " · limite de 10.000 atingido";

interface State {
  attention: boolean;
  name: string;
  short: (shown: string) => string;
  snapshot: (total: number) => RuntimeSnapshot;
  text: (shown: string) => string;
  tone: string;
}

const STATES: State[] = [
  {
    attention: true,
    name: "atenção",
    short: (shown) => `Atenção: ${shown}`,
    snapshot: (total) =>
      ready({ counts: { pending: 0, rejected: total, sending: 0 } }),
    text: (shown) => `Atenção: ${shown} alterações precisam de atenção`,
    tone: "attention",
  },
  {
    attention: false,
    name: "sem conexão",
    short: (shown) => `Offline · ${shown}`,
    snapshot: (total) =>
      ready({
        counts: { pending: total, rejected: 0, sending: 0 },
        online: false,
      }),
    text: (shown) =>
      `Sem conexão · ${shown} alterações guardadas, enviam quando voltar`,
    tone: "offline",
  },
  {
    attention: false,
    name: "servidor ocupado",
    short: (shown) => `Ocupado · ${shown}`,
    snapshot: (total) =>
      ready({
        counts: { pending: total, rejected: 0, sending: 0 },
        reason: "server_busy",
      }),
    text: (shown) =>
      `Envio demorado · ${shown} alterações guardadas neste aparelho`,
    tone: "offline",
  },
  {
    attention: false,
    name: "enviando",
    short: (shown) => `Enviando ${shown}`,
    snapshot: (total) =>
      ready({
        counts: { pending: 0, rejected: 0, sending: total },
        syncing: true,
      }),
    text: (shown) => `Enviando ${shown} alterações…`,
    tone: "busy",
  },
];

const SHOWN: Record<number, string> = {
  8999: "8.999",
  9000: "9.000",
  9999: "9.999",
  10000: "10.000",
};

describe.each(STATES)("aviso de fila perto do limite: $name", (state) => {
  it("com 8.999 o texto é o de sempre", () => {
    const label = syncStatusLabel(state.snapshot(8999));
    expect(label.text).toBe(state.text(SHOWN[8999] ?? ""));
  });

  it.each([9000, 9999])(
    "com %i o texto termina em perto do limite",
    (total) => {
      const label = syncStatusLabel(state.snapshot(total));
      expect(label.text).toBe(`${state.text(SHOWN[total] ?? "")}${NEAR}`);
    }
  );

  it("com 10.000 o texto termina em limite atingido", () => {
    const label = syncStatusLabel(state.snapshot(10_000));
    expect(label.text).toBe(`${state.text("10.000")}${REACHED}`);
  });

  it.each([8999, 9000, 9999, 10_000])(
    "com %i o chip curto, o tom e a atenção não mudam",
    (total) => {
      const label = syncStatusLabel(state.snapshot(total));
      expect(label.short).toBe(state.short(SHOWN[total] ?? ""));
      expect(label.tone).toBe(state.tone);
      expect(label.attention).toBe(state.attention);
    }
  );

  it.each([9000, 10_000])(
    "com %i o texto continua começando pelo curto quando já começava",
    (total) => {
      const label = syncStatusLabel(state.snapshot(total));
      const startedWithShort = state
        .text(SHOWN[total] ?? "")
        .startsWith(state.short(SHOWN[total] ?? ""));
      expect(label.text.startsWith(label.short)).toBe(startedWithShort);
    }
  );
});

describe("o que a fila conta", () => {
  it("as recusadas contam: 8.500 aguardando e 600 recusadas avisam", () => {
    const label = syncStatusLabel(
      ready({ counts: { pending: 8500, rejected: 600, sending: 0 } })
    );
    expect(label.text.endsWith(NEAR)).toBe(true);
    expect(label.short).toBe("Atenção: 600");
  });

  it("soma aguardando, enviando e recusadas", () => {
    const at = (sending: number) =>
      syncStatusLabel(
        ready({ counts: { pending: 5000, rejected: 2000, sending } })
      ).text;
    expect(at(2000).endsWith(NEAR)).toBe(true);
    expect(at(1999)).not.toContain("limite");
  });

  it("o envio pausado até o aceite também avisa", () => {
    const label = syncStatusLabel(
      ready({
        counts: { pending: 9500, rejected: 0, sending: 0 },
        legalAcceptanceRequired: true,
      })
    );
    expect(label.short).toBe("Envio pausado");
    expect(label.text.endsWith(NEAR)).toBe(true);
  });

  it("antes de o aparelho estar pronto não há aviso", () => {
    const label = syncStatusLabel(
      ready({
        counts: { pending: 9500, rejected: 0, sending: 0 },
        phase: "starting",
      })
    );
    expect(label.text).toBe("Preparando o uso sem conexão…");
  });
});

describe("com o limite da fila mudado", () => {
  afterEach(() => {
    vi.doUnmock("../outbox/command");
    vi.resetModules();
  });

  it("o patamar e o número do texto acompanham OUTBOX_MAX_PENDING", async () => {
    vi.resetModules();
    vi.doMock("../outbox/command", async (importOriginal) => ({
      ...(await importOriginal<typeof import("../outbox/command")>()),
      OUTBOX_MAX_PENDING: 2000,
    }));
    const { syncStatusLabel: label } = await import("./sync-status");
    const at = (total: number) =>
      label(ready({ counts: { pending: total, rejected: 0, sending: 0 } }))
        .text;
    expect(at(1799)).not.toContain("limite");
    expect(at(1800)).toContain(" · perto do limite de 2.000 neste aparelho");
    expect(at(2000)).toContain(" · limite de 2.000 atingido");
  });
});
