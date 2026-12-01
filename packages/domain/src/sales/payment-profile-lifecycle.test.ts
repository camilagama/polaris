import { afterEach, describe, expect, it, vi } from "vitest";
import {
  derivePaymentProfileLifecycle,
  transitionPaymentProfileLifecycle,
} from "./payment-profile";

const archivedOn = new Date("2026-11-30T12:00:00.000Z");
const laterAt = new Date("2026-12-01T09:30:00.000Z");

afterEach(() => {
  vi.useRealTimers();
});

describe("derivePaymentProfileLifecycle", () => {
  it("sem data de arquivamento o perfil está ativo", () => {
    expect(derivePaymentProfileLifecycle(null)).toBe("active");
  });

  it("com data de arquivamento o perfil está arquivado", () => {
    expect(derivePaymentProfileLifecycle(archivedOn)).toBe("archived");
  });
});

describe("transitionPaymentProfileLifecycle", () => {
  it("arquivar um perfil ativo grava a data passada e muda", () => {
    const result = transitionPaymentProfileLifecycle(
      null,
      "archive",
      archivedOn
    );

    expect(result).toEqual({
      archivedAt: archivedOn,
      changed: true,
      lifecycle: "archived",
    });
    expect(result.archivedAt).toBe(archivedOn);
  });

  it("arquivar sem informar a data grava o instante de agora", () => {
    vi.useFakeTimers({
      now: new Date("2026-12-01T03:00:00.000Z"),
      toFake: ["Date"],
    });

    const result = transitionPaymentProfileLifecycle(null, "archive");

    expect(result.changed).toBe(true);
    expect(result.lifecycle).toBe("archived");
    expect(result.archivedAt?.toISOString()).toBe("2026-12-01T03:00:00.000Z");
  });

  it("restaurar um perfil arquivado limpa a data e muda", () => {
    expect(transitionPaymentProfileLifecycle(archivedOn, "restore")).toEqual({
      archivedAt: null,
      changed: true,
      lifecycle: "active",
    });
  });

  it("restaurar ignora a data informada e deixa a data nula", () => {
    expect(
      transitionPaymentProfileLifecycle(archivedOn, "restore", laterAt)
    ).toEqual({ archivedAt: null, changed: true, lifecycle: "active" });
  });

  it("arquivar de novo não muda a data original", () => {
    const result = transitionPaymentProfileLifecycle(
      archivedOn,
      "archive",
      laterAt
    );

    expect(result).toEqual({
      archivedAt: archivedOn,
      changed: false,
      lifecycle: "archived",
    });
    expect(result.archivedAt).toBe(archivedOn);
  });

  it("restaurar um perfil que já está ativo não muda nada", () => {
    expect(transitionPaymentProfileLifecycle(null, "restore")).toEqual({
      archivedAt: null,
      changed: false,
      lifecycle: "active",
    });
  });
});
