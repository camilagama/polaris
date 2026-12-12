import {
  MAX_CUSTOMER_EMAIL_LENGTH,
  MAX_CUSTOMER_NAME_LENGTH,
  MAX_CUSTOMER_NOTES_LENGTH,
  MAX_CUSTOMER_PHONE_LENGTH,
} from "@polaris/domain/customers/customer";
import { describe, expect, it } from "vitest";
import { polarisContract } from "./index";

const input = polarisContract.customer.create["~orpc"].inputSchema;

const base = {
  email: null,
  name: "Ana",
  notes: null,
  organizationId: "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0",
  phone: "11999990000",
};

async function accepts(patch: Record<string, unknown>) {
  const result = await input?.["~standard"].validate({ ...base, ...patch });
  return !(result && "issues" in result && result.issues);
}

function emailOfLength(length: number) {
  const local = "a".repeat(64);
  const tld = "com";
  const fixed = local.length + 1 + 1 + tld.length;
  const labels: string[] = [];
  let remaining = length - fixed;
  while (remaining > 0) {
    const size = Math.min(63, remaining);
    labels.push("b".repeat(size));
    remaining -= size + 1;
  }
  const email = `${local}@${labels.join(".")}.${tld}`;
  expect(email).toHaveLength(length);
  return email;
}

describe("limites de texto do cliente no contrato", () => {
  it("nome: a constante do domínio é aceita e +1 é recusado", async () => {
    expect(await accepts({ name: "n".repeat(MAX_CUSTOMER_NAME_LENGTH) })).toBe(
      true
    );
    expect(
      await accepts({ name: "n".repeat(MAX_CUSTOMER_NAME_LENGTH + 1) })
    ).toBe(false);
  });

  it("telefone: a constante do domínio é aceita e +1 é recusado", async () => {
    expect(
      await accepts({ phone: "1".repeat(MAX_CUSTOMER_PHONE_LENGTH) })
    ).toBe(true);
    expect(
      await accepts({ phone: "1".repeat(MAX_CUSTOMER_PHONE_LENGTH + 1) })
    ).toBe(false);
  });

  it("observações: a constante do domínio é aceita e +1 é recusado", async () => {
    expect(
      await accepts({ notes: "o".repeat(MAX_CUSTOMER_NOTES_LENGTH) })
    ).toBe(true);
    expect(
      await accepts({ notes: "o".repeat(MAX_CUSTOMER_NOTES_LENGTH + 1) })
    ).toBe(false);
  });

  it("e-mail: um endereço válido da constante do domínio é aceito e +1 é recusado", async () => {
    expect(
      await accepts({ email: emailOfLength(MAX_CUSTOMER_EMAIL_LENGTH) })
    ).toBe(true);
    expect(
      await accepts({ email: emailOfLength(MAX_CUSTOMER_EMAIL_LENGTH + 1) })
    ).toBe(false);
  });
});
