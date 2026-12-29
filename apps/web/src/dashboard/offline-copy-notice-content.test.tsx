// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OfflineCopyNotice } from "./offline-copy-notice";

// Two hours behind UTC: neither the zone of the CI machine nor São Paulo's.
const ZONE = "America/Noronha";
const GENERATED_AT = "2026-10-23T15:00:00.000Z";
const WAITING =
  "Há 2 alterações guardadas neste aparelho que ainda não entram no resultado.";

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date("2026-10-23T20:00:00.000Z"),
    toFake: ["Date"],
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("o aviso da cópia sem contato com o Polaris", () => {
  it("diz de quando são os números, no fuso da loja, e o que não está neles", () => {
    render(
      <OfflineCopyNotice
        generatedAt={GENERATED_AT}
        timezone={ZONE}
        waitingChanges={0}
      />
    );

    expect(
      screen.getByText(
        "Mostrando o último resultado confirmado, de 23/10/2026 às 13:00. Vendas e despesas feitas depois, ou ainda não enviadas deste aparelho, não estão nestes números."
      )
    ).toBeTruthy();
  });

  it("é um aviso de falta de contato: a nuvem cortada, não o sinal de que deu certo", () => {
    render(
      <OfflineCopyNotice
        generatedAt={GENERATED_AT}
        timezone={ZONE}
        waitingChanges={0}
      />
    );

    expect(
      screen.getByRole("status").querySelector(".lucide-cloud-off")
    ).not.toBeNull();
  });
});

describe("o aviso da cópia com conexão e mudanças à espera", () => {
  it("diz quantas não entram no resultado e segue oferecendo Tentar novamente", () => {
    render(
      <OfflineCopyNotice
        generatedAt={GENERATED_AT}
        online={{ onRetry: () => undefined }}
        timezone={ZONE}
        waitingChanges={2}
      />
    );

    expect(screen.getByText(WAITING)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Tentar novamente" })
    ).toBeTruthy();
  });
});
