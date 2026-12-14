// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CloseStoreSection } from "./close-store-section";
import {
  CLOSE_OPEN_BUTTON,
  CONFIRMATION_LABEL_LEAD,
  closeDialogTitle,
  confirmationLabel,
} from "./closure-model";

const store = vi.hoisted(() => ({ name: "qa-ano-366" }));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    organization: {
      closureFacts: vi
        .fn()
        .mockResolvedValue({ renewal: "unknown_or_present" }),
      requestClosure: vi.fn(),
    },
  },
}));
vi.mock("../lib/browser-connection", () => ({
  useConnectionOnline: () => true,
}));
vi.mock("./use-device-queue", () => ({
  useDeviceQueue: () => ({
    counts: { pending: 0, rejected: 0, sending: 0 },
    kind: "counted",
  }),
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    billingSelfService: true,
    organization: { name: store.name },
    organizationId: "org-1",
  }),
}));

beforeEach(() => {
  store.name = "qa-ano-366";
});

afterEach(cleanup);

async function openLabel() {
  const user = userEvent.setup();
  render(<CloseStoreSection />);
  await user.click(screen.getByRole("button", { name: CLOSE_OPEN_BUTTON }));
  const dialog = await screen.findByRole("dialog", {
    name: closeDialogTitle(store.name),
  });
  const field = within(dialog).getByRole("textbox", {
    name: confirmationLabel(store.name),
  });
  const label = dialog.querySelector(`label[for="${field.id}"]`) as HTMLElement;
  return { field, label };
}

describe("CloseStoreSection: o nome da loja no rótulo do campo", () => {
  it.each([
    ["com hífen", "qa-ano-366"],
    ["com espaço", "Loja da Ana"],
  ])(
    "o nome %s fica numa peça só que desce inteira e quebra por dentro só se passar da linha",
    async (_, name) => {
      store.name = name;
      const { label } = await openLabel();
      const piece = within(label).getByText(name);
      expect(piece.className).toContain("inline-block");
      expect(piece.className).toContain("max-w-full");
      expect(piece.className).toContain("break-all");
      expect(piece.textContent).toBe(name);
    }
  );

  it("o nome acessível do campo segue a frase inteira com o nome", async () => {
    const { field, label } = await openLabel();
    expect(label.textContent).toBe(`${CONFIRMATION_LABEL_LEAD} qa-ano-366`);
    expect(field.getAttribute("id")).toBe(label.getAttribute("for"));
  });
});
