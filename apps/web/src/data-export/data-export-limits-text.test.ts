import {
  EXPORT_VALIDITY_HOURS,
  MAX_EXPORTS_PER_DAY,
} from "@polaris/domain/privacy/data-export";
import { describe, expect, it } from "vitest";
import { EXPORT_SUPPORT_TEXT, LIMIT_REACHED_TEXT } from "./data-export-model";

describe("textos da Cópia dos dados presos aos limites do domínio", () => {
  it("o aviso de limite diz quantas cópias o servidor aceita por dia", () => {
    expect(LIMIT_REACHED_TEXT).toContain(`${MAX_EXPORTS_PER_DAY} cópias`);
  });

  it("a linha de apoio diz por quantas horas a cópia fica disponível", () => {
    expect(EXPORT_SUPPORT_TEXT).toContain(`${EXPORT_VALIDITY_HOURS} horas`);
  });
});
