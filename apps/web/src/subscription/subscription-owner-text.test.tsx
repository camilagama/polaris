import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { commandRefusal } from "./subscription-commands-model";
import {
  checkoutRefusal,
  OWNER_ONLY_TEXT,
  readRefusal,
} from "./subscription-model";
import { SubscriptionPage } from "./subscription-page";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const OWNER_ONLY_SENTENCE = "Só o dono da loja pode ver e mudar a assinatura.";

const MANAGE_REQUIRED = {
  code: "FORBIDDEN",
  data: { reason: "billing_manage_required" },
  message: "",
};

const ORGANIZATION = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  timezone: "America/Sao_Paulo",
};

describe("the owner-only sentence of the Assinatura", () => {
  it("is the sentence the screens have always said", () => {
    expect(OWNER_ONLY_TEXT).toBe(OWNER_ONLY_SENTENCE);
  });

  it("is what the checkout refusal says", () => {
    expect(checkoutRefusal(MANAGE_REQUIRED).text).toBe(OWNER_ONLY_SENTENCE);
  });

  it("is what the read refusal says, and only for the owner-only reason", () => {
    expect(readRefusal(MANAGE_REQUIRED).text).toBe(OWNER_ONLY_SENTENCE);
    expect(
      readRefusal({
        code: "FORBIDDEN",
        data: { reason: "billing_self_service_off" },
        message: "",
      }).text
    ).toBe("A assinatura não está disponível agora.");
  });

  it.each(["cancel", "overdue", "refund"] as const)(
    "is what the %s command refusal says",
    (command) => {
      expect(commandRefusal(command, MANAGE_REQUIRED).text).toBe(
        OWNER_ONLY_SENTENCE
      );
    }
  );

  it("is what the page shows to a role without billing:manage", () => {
    const html = renderToStaticMarkup(
      <StaticOrganizationProvider
        billingSelfService={true}
        organization={{ ...ORGANIZATION, role: "staff" }}
      >
        <SubscriptionPage />
      </StaticOrganizationProvider>
    );
    expect(html).toContain(OWNER_ONLY_SENTENCE);
  });
});
