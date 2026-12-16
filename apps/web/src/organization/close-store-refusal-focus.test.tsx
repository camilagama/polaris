// @vitest-environment happy-dom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CloseStoreSection } from "./close-store-section";
import {
  CLOSE_CONFIRM_BUTTON,
  CLOSE_OPEN_BUTTON,
  CLOSE_SENDING_BUTTON,
  closeDialogTitle,
  closeRefusal,
  confirmationLabel,
  type QueueState,
} from "./closure-model";

const idle = vi.hoisted(() => ({
  closureFacts: vi.fn(),
  queue: {
    counts: { pending: 0, rejected: 0, sending: 0 },
    kind: "counted",
  } as QueueState,
  requestClosure: vi.fn(),
  storeName: "Loja da Ana",
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    organization: {
      closureFacts: idle.closureFacts,
      requestClosure: idle.requestClosure,
    },
  },
}));
vi.mock("../lib/browser-connection", () => ({
  useConnectionOnline: () => true,
}));
vi.mock("./use-device-queue", () => ({
  useDeviceQueue: () => idle.queue,
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    billingSelfService: true,
    organization: { name: idle.storeName },
    organizationId: "org-1",
  }),
}));

const TITLE = { name: closeDialogTitle(idle.storeName) };
const NAME_FIELD = { name: confirmationLabel(idle.storeName) };
const SERVER_REFUSAL = {
  data: { reason: "closure_confirmation_mismatch" },
  status: 400,
};
const NETWORK_FAULT = { status: 500 };

function pendingCall() {
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<void>((_, fail) => {
    reject = fail;
  });
  return { promise, reject };
}

let replace: ReturnType<typeof vi.fn>;

beforeEach(() => {
  idle.requestClosure.mockReset();
  idle.closureFacts.mockReset();
  idle.closureFacts.mockResolvedValue({ renewal: "unknown_or_present" });
  replace = vi.fn();
  vi.spyOn(window, "location", "get").mockReturnValue({
    ...window.location,
    replace,
  } as unknown as Location);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function openReady() {
  const user = userEvent.setup();
  render(<CloseStoreSection />);
  await user.click(screen.getByRole("button", { name: CLOSE_OPEN_BUTTON }));
  const dialog = await screen.findByRole("dialog", TITLE);
  await user.type(
    within(dialog).getByRole("textbox", NAME_FIELD),
    idle.storeName
  );
  return { dialog, user };
}

/**
 * A browser drops the focus of a control that becomes `disabled`; happy-dom keeps it there and ignores `blur()` on it.
 * Focusing a probe and blurring that one leaves `document.body` active, which is what the browser shows.
 */
function releaseFocusLikeABrowser() {
  const probe = document.createElement("div");
  probe.tabIndex = -1;
  document.body.append(probe);
  probe.focus();
  probe.blur();
  probe.remove();
}

/**
 * Sends the closure with a call that stays open, then drops the focus the way a browser does, and finally answers with `error`.
 */
async function sendAndRefuse(
  dialog: HTMLElement,
  user: ReturnType<typeof userEvent.setup>,
  error: unknown
) {
  const call = pendingCall();
  idle.requestClosure.mockReturnValueOnce(call.promise);
  await user.click(
    within(dialog).getByRole("button", { name: CLOSE_CONFIRM_BUTTON })
  );
  await within(dialog).findByRole("button", { name: CLOSE_SENDING_BUTTON });
  releaseFocusLikeABrowser();
  expect(document.activeElement).toBe(document.body);
  call.reject(error);
  return within(dialog).findByRole("alert");
}

describe("CloseStoreSection: o foco na recusa", () => {
  it("a recusa do servidor leva o foco ao aviso, dentro do diálogo", async () => {
    const { dialog, user } = await openReady();
    const alert = await sendAndRefuse(dialog, user, SERVER_REFUSAL);

    expect(alert.textContent).toContain(closeRefusal(SERVER_REFUSAL).text);
    await waitFor(() => expect(document.activeElement).toBe(alert));
    expect(dialog.contains(alert)).toBe(true);
    expect(alert.getAttribute("tabindex")).toBe("-1");
  });

  it("a falha de rede leva o foco ao aviso, dentro do diálogo", async () => {
    const { dialog, user } = await openReady();
    const alert = await sendAndRefuse(dialog, user, NETWORK_FAULT);

    expect(alert.textContent).toContain(closeRefusal(NETWORK_FAULT).text);
    await waitFor(() => expect(document.activeElement).toBe(alert));
    expect(dialog.contains(alert)).toBe(true);
  });

  it("uma segunda recusa com o mesmo texto leva o foco ao aviso de novo", async () => {
    const { dialog, user } = await openReady();
    const first = await sendAndRefuse(dialog, user, SERVER_REFUSAL);
    await waitFor(() => expect(document.activeElement).toBe(first));
    const text = first.textContent;

    const second = await sendAndRefuse(dialog, user, SERVER_REFUSAL);
    expect(second.textContent).toBe(text);
    await waitFor(() => expect(document.activeElement).toBe(second));
    expect(idle.requestClosure).toHaveBeenCalledTimes(2);
  });

  it("Enter no aviso não envia de novo e digitar no campo tira o aviso", async () => {
    const { dialog, user } = await openReady();
    const alert = await sendAndRefuse(dialog, user, SERVER_REFUSAL);
    await waitFor(() => expect(document.activeElement).toBe(alert));
    expect(document.activeElement).not.toBe(
      within(dialog).getByRole("button", { name: CLOSE_CONFIRM_BUTTON })
    );

    await user.keyboard("{Enter}");
    expect(idle.requestClosure).toHaveBeenCalledTimes(1);
    expect(replace).not.toHaveBeenCalled();

    await user.type(within(dialog).getByRole("textbox", NAME_FIELD), "x");
    expect(within(dialog).queryByRole("alert")).toBeNull();
  });

  it("no sucesso não há aviso e a página vai ao painel da loja encerrada", async () => {
    const { dialog, user } = await openReady();
    idle.requestClosure.mockResolvedValueOnce(undefined);
    await user.click(
      within(dialog).getByRole("button", { name: CLOSE_CONFIRM_BUTTON })
    );
    await waitFor(() => expect(replace).toHaveBeenCalledTimes(1));
    expect(within(dialog).queryByRole("alert")).toBeNull();
  });
});
