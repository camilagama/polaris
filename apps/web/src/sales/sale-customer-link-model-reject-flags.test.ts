import { describe, expect, it } from "vitest";
import {
  initialLinkPanelState,
  rejectLinkCommand,
} from "./sale-customer-link-model";

describe("a customer link command rejected before any request", () => {
  it("fails with the message and reloads nothing, since nothing was sent", () => {
    const state = rejectLinkCommand(
      initialLinkPanelState(),
      "Escolha um cliente ativo."
    );
    expect(state.submission).toEqual({
      failure: {
        message: "Escolha um cliente ativo.",
        reason: null,
        reloadCustomers: false,
        reloadLink: false,
      },
      phase: "error",
    });
  });
});
