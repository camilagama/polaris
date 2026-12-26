// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { RuntimeSnapshot } from "./offline-runtime";
import { SyncStatusView } from "./sync-status";

const ready = (overrides: Partial<RuntimeSnapshot> = {}): RuntimeSnapshot => ({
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
});

const one = { pending: 1, rejected: 0, sending: 0 };

function shown(snapshot: RuntimeSnapshot) {
  const { container } = render(<SyncStatusView snapshot={snapshot} />);
  return {
    chip: container.querySelector(".sync-status-short")?.textContent,
    sentence: container.querySelector(".sr-only")?.textContent,
  };
}

afterEach(cleanup);

describe("o selo com uma única alteração por enviar", () => {
  it("sem conexão, conta a alteração", () => {
    expect(shown(ready({ counts: one, online: false }))).toEqual({
      chip: "Offline · 1",
      sentence: "Sem conexão · 1 alteração guardada, envia quando voltar",
    });
  });

  it("com o servidor ocupado, diz que ela está guardada neste aparelho", () => {
    expect(shown(ready({ counts: one, reason: "server_busy" })).sentence).toBe(
      "Envio demorado · 1 alteração guardada neste aparelho"
    );
  });

  it("com o envio falho, diz que ela está guardada", () => {
    expect(shown(ready({ counts: one, reason: "sync_failed" })).sentence).toBe(
      "Não foi possível enviar · 1 alteração guardada"
    );
  });

  it("enviando, conta a alteração", () => {
    expect(shown(ready({ counts: one, syncing: true }))).toEqual({
      chip: "Enviando 1",
      sentence: "Enviando 1 alteração…",
    });
  });
});

describe("o selo enquanto sincroniza sem nada por enviar", () => {
  it("diz que está atualizando, sem contar zero nem se dar por sincronizado", () => {
    expect(shown(ready({ syncing: true }))).toEqual({
      chip: "Atualizando",
      sentence: "Sincronizando…",
    });
  });
});

describe("o selo sem conexão com os termos por aceitar", () => {
  it("diz que está sem conexão, e não que o envio está pausado", () => {
    expect(
      shown(
        ready({ counts: one, legalAcceptanceRequired: true, online: false })
      )
    ).toEqual({
      chip: "Offline · 1",
      sentence: "Sem conexão · 1 alteração guardada, envia quando voltar",
    });
  });
});
