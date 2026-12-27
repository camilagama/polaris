// @vitest-environment happy-dom
import { ORPCError } from "@orpc/client";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectionRequiredSlot } from "../app-shell/connection-required-notice";
import { TabPanelScope } from "../app-shell/screen-title";
import { StaticOrganizationProvider } from "../lib/current-organization";
import { LIMIT_REACHED_TEXT } from "./data-export-model";
import { DataExportPage } from "./data-export-page";

const tab = vi.hoisted(() => ({ online: true, phone: false }));
const server = vi.hoisted(() => ({
  emailPreference: vi.fn(),
  list: vi.fn(),
  request: vi.fn(),
  setTips: vi.fn(),
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    account: {
      emailPreference: server.emailPreference,
      setTips: server.setTips,
    },
    dataExport: { list: server.list, request: server.request },
  },
}));
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => tab.online,
}));
vi.mock("../lib/use-mobile", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/use-mobile")>()),
  useIsMobile: () => tab.phone,
}));
vi.mock("../organization/close-store-section", () => ({
  CloseStoreSection: () => null,
}));

const NOW = Date.parse("2026-12-15T15:00:00.000Z");
const STORE = {
  id: "0199c2d0-0000-7000-8000-00000000a001",
  name: "Loja do teste",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const OTHER_STORE = {
  ...STORE,
  id: "0199c2d0-0000-7000-8000-00000000a002",
  name: "Outra loja",
};
const COPY_ID = "0199c2d0-0000-7000-8000-0000000000aa";
const READY = {
  errorCode: null,
  expiresAt: "2026-12-16T14:40:00.000Z",
  files: [
    { name: "dados.json", ordinal: 1, sizeBytes: 2048 },
    { name: "planilha.zip", ordinal: 2, sizeBytes: 4096 },
  ],
  formats: ["json", "csv"],
  id: COPY_ID,
  requestedAt: "2026-12-15T14:10:00.000Z",
  status: "ready",
};
const DOWNLOAD_LINK = /^Baixar/;
const REQUEST_BUTTON = { name: "Pedir cópia dos dados" };
const TIPS_SWITCH = { name: "Dicas para começar" };
const PAGE_HEADING = { name: "Seus dados" };

function page(organization: typeof STORE) {
  return (
    <StaticOrganizationProvider
      billingSelfService={false}
      organization={organization}
    >
      <DataExportPage />
    </StaticOrganizationProvider>
  );
}

async function settle() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function open(organization: typeof STORE = STORE) {
  const view = render(page(organization));
  await settle();
  return view;
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  window.localStorage.clear();
  window.sessionStorage.clear();
  tab.online = true;
  tab.phone = false;
  server.emailPreference.mockReset();
  server.list.mockReset();
  server.request.mockReset();
  server.setTips.mockReset();
  server.emailPreference.mockResolvedValue({ sent: 0, tips: true });
  server.list.mockResolvedValue({ exports: [] });
  server.request.mockResolvedValue({ id: COPY_ID });
  server.setTips.mockResolvedValue({ sent: 0, tips: false });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Seus dados: the name of the screen", () => {
  it("is there for a role that cannot export", async () => {
    await open({ ...STORE, role: "staff" });
    expect(screen.getByRole("heading", PAGE_HEADING)).toBeTruthy();
  });

  it("is only read, not drawn again, under the tab that names it on the desktop", async () => {
    render(<TabPanelScope>{page(STORE)}</TabPanelScope>);
    await settle();
    expect(screen.getByRole("heading", PAGE_HEADING).classList).toContain(
      "sr-only"
    );
  });

  it("is drawn on the phone, where no tab names it", async () => {
    tab.phone = true;
    render(<TabPanelScope>{page(STORE)}</TabPanelScope>);
    await settle();
    expect(screen.getByRole("heading", PAGE_HEADING).classList).not.toContain(
      "sr-only"
    );
  });
});

describe("Seus dados: the store on screen", () => {
  it("does not keep the copies of the store the person left", async () => {
    server.list.mockResolvedValueOnce({ exports: [READY] });
    server.list.mockReturnValue(new Promise(() => undefined));
    const view = await open();
    expect(screen.getAllByRole("link", { name: DOWNLOAD_LINK })).toHaveLength(
      2
    );

    view.rerender(page(OTHER_STORE));
    await settle();

    expect(screen.queryAllByRole("link", { name: DOWNLOAD_LINK })).toEqual([]);
    expect(screen.getByText("Carregando suas cópias…")).toBeTruthy();
  });

  it("links each file of a copy to its own address in this store", async () => {
    server.list.mockResolvedValue({ exports: [READY] });
    await open();
    expect(
      screen
        .getAllByRole("link", { name: DOWNLOAD_LINK })
        .map((link) => link.getAttribute("href"))
    ).toEqual([
      `/api/data-exports/${COPY_ID}/files/1?organizationId=${STORE.id}`,
      `/api/data-exports/${COPY_ID}/files/2?organizationId=${STORE.id}`,
    ]);
  });

  it("dates the copies in the store's time zone", async () => {
    server.list.mockResolvedValue({ exports: [READY] });
    await open({ ...STORE, timezone: "America/Manaus" });
    expect(screen.getByText("Pedida em 15/12/2026, 10:10")).toBeTruthy();
  });
});

describe("Seus dados: asking for a copy", () => {
  it("sends the formats the person marked, for this store", async () => {
    await open();
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Fotos dos produtos" })
    );
    fireEvent.click(screen.getByRole("button", REQUEST_BUTTON));
    await settle();

    expect(server.request).toHaveBeenCalledTimes(1);
    expect(server.request).toHaveBeenCalledWith({
      formats: ["json", "csv", "images"],
      organizationId: STORE.id,
    });
  });

  it("says why the server refused", async () => {
    server.request.mockRejectedValue(
      new ORPCError("CONFLICT", { data: { reason: "export_limit_reached" } })
    );
    await open();
    fireEvent.click(screen.getByRole("button", REQUEST_BUTTON));
    await settle();

    expect(screen.getByText(LIMIT_REACHED_TEXT)).toBeTruthy();
  });
});

describe("Seus dados: the tips e-mails", () => {
  it("turns them off when the person turns the switch off", async () => {
    await open();
    fireEvent.click(screen.getByRole("switch", TIPS_SWITCH));
    await settle();

    expect(server.setTips).toHaveBeenCalledTimes(1);
    expect(server.setTips).toHaveBeenCalledWith({
      on: false,
      organizationId: STORE.id,
    });
  });
});

describe("Seus dados without a connection", () => {
  it("does not ask for a copy, and the buttons of the copies say they are off", async () => {
    tab.online = false;
    await open();
    const request = screen.getByRole("button", REQUEST_BUTTON);
    expect(request.getAttribute("aria-disabled")).toBe("true");
    expect(
      screen
        .getByRole("button", { name: "Atualizar lista" })
        .getAttribute("aria-disabled")
    ).toBe("true");

    fireEvent.click(request);
    await settle();
    expect(server.request).not.toHaveBeenCalled();
  });

  it("does not change the e-mail preference", async () => {
    tab.online = false;
    await open();
    const tips = screen.getByRole("switch", TIPS_SWITCH);
    expect(tips.getAttribute("aria-disabled")).toBe("true");

    fireEvent.click(tips);
    await settle();
    expect(server.setTips).not.toHaveBeenCalled();
  });

  it("does not promise that the screen loads by itself on the return", async () => {
    tab.online = false;
    render(
      <>
        <ConnectionRequiredSlot form />
        {page(STORE)}
      </>
    );
    await settle();
    expect(
      screen.getByText(
        "Esta tela precisa de conexão. O que você digitou fica aqui enquanto esta página estiver aberta."
      )
    ).toBeTruthy();
  });
});
