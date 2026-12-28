// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearOrganizationsClosedHere,
  markOrganizationClosed,
  type SaleRefusal,
  type SaleRefusalCause,
} from "../lib/organization-closed";
import { deviceClosedText } from "../organization/closed-store-model";
import { ClosedStoreNotice } from "./closed-store-notice";

vi.mock("../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => null,
  useRuntimeSnapshot: () => null,
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    organization: {
      closedStatus: () => new Promise(() => undefined),
    },
  },
}));

beforeEach(() => {
  window.localStorage.clear();
  clearOrganizationsClosedHere();
});

afterEach(() => {
  cleanup();
  clearOrganizationsClosedHere();
});

describe("ClosedStoreNotice: a venda recusada porque a loja foi encerrada", () => {
  it.each<[string, SaleRefusalCause, SaleRefusal]>([
    ["a venda não foi registrada", "sale", "not_recorded"],
    [
      "não deu para saber, pois ela já tinha sido enviada antes",
      "sale_resent",
      "maybe_recorded",
    ],
  ])("o aviso diz que %s", (_name, cause, refusal) => {
    markOrganizationClosed("org-1", cause);

    render(<ClosedStoreNotice organizationId="org-1" />);

    expect(screen.getByRole("alert").querySelector("p")?.textContent).toBe(
      deviceClosedText(null, true, refusal)
    );
  });
});
