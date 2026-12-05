import { describe, expect, it } from "vitest";
import { flakyReport, summary } from "./e2e-flaky-report.mjs";

describe("the summary of a flaky report with no reason to fail", () => {
  it("ends at the list of tests, with no verdict line", () => {
    const verdict = flakyReport({ suites: [] });
    expect(verdict).toEqual({ failed: false, flaky: [], reasons: [] });
    expect(summary(verdict)).toBe(
      "### e2e na pilha real: testes que só passaram no retry\n\nNenhum.\n"
    );
    expect(summary(verdict, "Catálogo (CSP)", true)).toBe(
      "### Catálogo (CSP): testes que só passaram no retry\n\nNenhum.\n"
    );
  });

  it("keeps the table and still has no verdict line for one flaky test outside the money journeys", () => {
    const verdict = {
      flaky: [
        {
          error: "Error: boom",
          file: "jornadas/cliente.e2e.ts",
          money: false,
          project: "online",
          title: "cliente",
        },
      ],
      reasons: [],
    };
    expect(summary(verdict)).toBe(
      [
        "### e2e na pilha real: testes que só passaram no retry",
        "",
        "| Jornada | Projeto | Teste | Primeiro erro |",
        "| --- | --- | --- | --- |",
        "| jornadas/cliente.e2e.ts | online | cliente | Error: boom |",
        "",
      ].join("\n")
    );
  });
});
