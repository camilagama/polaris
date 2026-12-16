// @vitest-environment happy-dom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TabPanelScope, TabTitleSlotProvider } from "../app-shell/screen-title";

const server = vi.hoisted(() => ({
  list: vi.fn(),
  setup: vi.fn(),
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionReturn: () => true,
  workerAnswers: () => Promise.resolve(true),
}));
vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({
    organization: { role: "owner", timezone: "America/Sao_Paulo" },
    organizationId: "org-a",
  }),
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: (signal: AbortSignal) => Promise<unknown>) =>
    read(new AbortController().signal),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    product: { list: server.list },
    publicCatalog: { setup: server.setup },
  },
}));

const { PublicCatalogPage } = await import("./public-catalog-page");

const RETRY = { name: "Tentar novamente" };
const TITLE = { name: "Catálogo público" };
const PROFILE_FIELD = "Nome público";

const SETUP = {
  enabled: true,
  profile: {
    description: null,
    instagram: null,
    publicName: "Loja do Zé",
    published: false,
    slug: "loja",
    version: 2,
    whatsapp: null,
  },
  publicOrigin: "https://catalogo.example",
  publishedProductIds: [],
};
const PRODUCTS = { products: [] };

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, reject, resolve };
}

const refusedRead = () => new Error("read_failed");

interface Layout {
  name: string;
  wrap: (page: ReactNode) => ReactNode;
}

const LAYOUTS: Layout[] = [
  { name: "a página sozinha", wrap: (page) => page },
  {
    name: "a página numa aba",
    wrap: (page) => <TabPanelScope>{page}</TabPanelScope>,
  },
  {
    name: "a página numa aba, com o título na linha da seta",
    wrap: (page) => {
      const slot = document.createElement("div");
      document.body.append(slot);
      return (
        <TabTitleSlotProvider value={slot}>
          <TabPanelScope>{page}</TabPanelScope>
        </TabTitleSlotProvider>
      );
    },
  },
];

function holdFocus(control: HTMLElement) {
  control.focus();
  fireEvent.focus(control);
}

/** A read of the setup that stays open until the test settles it; the list read answers at once. */
function pendingSetup() {
  const read = deferred<typeof SETUP>();
  server.setup.mockImplementationOnce(() => read.promise);
  return read;
}

async function openFailed(layout: Layout) {
  server.setup.mockRejectedValueOnce(refusedRead());
  render(layout.wrap(<PublicCatalogPage />));
  const retry = await screen.findByRole("button", RETRY);
  expect(document.activeElement).toBe(document.body);
  return retry;
}

beforeEach(() => {
  for (const mock of Object.values(server)) {
    mock.mockReset();
  }
  server.list.mockResolvedValue(PRODUCTS);
});

afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

describe.each(LAYOUTS)(
  "o foco do Tentar novamente da leitura do Catálogo público: $name",
  (layout) => {
    it("vai ao título quando o aviso sai e fica nele quando a tela aparece", async () => {
      const retry = await openFailed(layout);
      const second = pendingSetup();
      holdFocus(retry);

      fireEvent.click(retry);

      await waitFor(() =>
        expect(screen.queryByRole("button", RETRY)).toBeNull()
      );
      const title = screen.getByRole("heading", TITLE);
      expect(title.getAttribute("tabindex")).toBe("-1");
      expect(document.activeElement).toBe(title);

      second.resolve(SETUP);
      await screen.findByLabelText(PROFILE_FIELD);
      expect(document.activeElement).toBe(screen.getByRole("heading", TITLE));
    });

    it("a releitura que falha de novo traz o aviso com o mesmo texto e o botão funciona outra vez", async () => {
      const retry = await openFailed(layout);
      const message = retry.closest('[role="alert"]')?.textContent;
      expect(message).toBeTruthy();
      const second = pendingSetup();
      const third = pendingSetup();
      holdFocus(retry);
      fireEvent.click(retry);
      await waitFor(() =>
        expect(document.activeElement).toBe(screen.getByRole("heading", TITLE))
      );

      second.reject(refusedRead());
      const again = await screen.findByRole("button", RETRY);
      expect(again.closest('[role="alert"]')?.textContent).toBe(message);
      holdFocus(again);
      fireEvent.click(again);

      await waitFor(() =>
        expect(screen.queryByRole("button", RETRY)).toBeNull()
      );
      expect(document.activeElement).toBe(screen.getByRole("heading", TITLE));
      third.resolve(SETUP);
      await screen.findByLabelText(PROFILE_FIELD);
      expect(document.activeElement).toBe(screen.getByRole("heading", TITLE));
    });

    it("não move o foco de quem já foi a outro controle antes de o aviso sair", async () => {
      const retry = await openFailed(layout);
      const second = pendingSetup();
      holdFocus(retry);
      const other = document.createElement("button");
      document.body.append(other);
      other.focus();

      fireEvent.click(retry);

      await waitFor(() =>
        expect(screen.queryByRole("button", RETRY)).toBeNull()
      );
      expect(document.activeElement).toBe(other);
      second.resolve(SETUP);
      await screen.findByLabelText(PROFILE_FIELD);
      expect(document.activeElement).toBe(other);
    });
  }
);

describe("a abertura do Catálogo público", () => {
  it("a leitura que dá certo de primeira não leva o foco ao título", async () => {
    server.setup.mockResolvedValue(SETUP);
    render(<PublicCatalogPage />);
    await screen.findByLabelText(PROFILE_FIELD);
    expect(document.activeElement).toBe(document.body);
  });

  it("a primeira falha deixa o foco onde estava", async () => {
    server.setup.mockRejectedValueOnce(refusedRead());
    render(<PublicCatalogPage />);
    await screen.findByRole("button", RETRY);
    expect(document.activeElement).toBe(document.body);
  });
});
