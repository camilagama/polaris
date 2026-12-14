import { polarisContract } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { emptyCustomerDraft } from "./customer-draft";
import { hasMalformedCustomerEmail } from "./customers-model";

const createInput = polarisContract.customer.create["~orpc"].inputSchema;

const REFUSED = [
  "maria@gmail,com.br",
  "maria@gmail.c",
  "maria..silva@x.com",
  "maria@gmail.com.",
  "joão@gmail.com",
];

const ACCEPTED = [
  "ana@exemplo.com",
  "ana@exemplo.com.br",
  "a.b+c@x.com.br",
  "Ana@Exemplo.COM",
  "",
  "   ",
];

async function serverAccepts(email: string): Promise<boolean> {
  const result = await createInput?.["~standard"].validate({
    email,
    name: "Ana",
    notes: null,
    organizationId: "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0",
    phone: "11999990000",
  });
  return !(result && "issues" in result && result.issues);
}

function formRefuses(email: string): boolean {
  return hasMalformedCustomerEmail({ ...emptyCustomerDraft, email });
}

describe("e-mail do cliente na tela e no contrato", () => {
  it.each(REFUSED)("a tela recusa %s", (email) => {
    expect(formRefuses(email)).toBe(true);
  });

  it.each(ACCEPTED)("a tela aceita %j", (email) => {
    expect(formRefuses(email)).toBe(false);
  });

  it.each([...REFUSED, ...ACCEPTED])(
    "a tela e o contrato dão o mesmo veredito para %j",
    async (email) => {
      expect(await serverAccepts(email)).toBe(!formRefuses(email));
    }
  );
});
