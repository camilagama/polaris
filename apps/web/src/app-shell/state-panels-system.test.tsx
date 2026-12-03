// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import {
  ACCESS_EXPIRED_TITLE,
  OfflineAccessExpiredView,
} from "../offline/runtime/offline-access-expired";
import type { RuntimeSnapshot } from "../offline/runtime/offline-runtime";
import { EntryScreen } from "../sign-in/entry-ui";
import { H1_CLASS } from "../ui/title-class";
import { ErrorBoundary } from "./error-boundary";
import { NotFoundPage } from "./not-found-page";
import { StatePanel } from "./state-panel";
import { StoreMenu } from "./store-card";

const noop = () => undefined;

const LOGOUT = {
  blocked: null,
  busy: false,
  message: null,
  start: noop,
} as unknown as Parameters<typeof StoreMenu>[0]["logout"];

const expired = (
  overrides: Partial<RuntimeSnapshot> = {}
): RuntimeSnapshot => ({
  bootstrapped: false,
  counts: { pending: 0, rejected: 0, sending: 0 },
  dataVersion: 0,
  expiredWhileOpen: false,
  lastSyncAt: null,
  leaseExpiresAt: "2026-10-17T12:00:00.000Z",
  legalAcceptanceRequired: false,
  online: true,
  organizationClosed: false,
  phase: "expired",
  reason: "offline_access_expired",
  renewalRefused: false,
  sessionRefused: false,
  syncing: false,
  ...overrides,
});

const renderFailedBoundary = () => {
  const boundary = new ErrorBoundary({ children: null });
  boundary.state = { chunkFailed: false, failed: true };
  return render(boundary.render() as ReactElement);
};

const LONG_ADDRESS = "/categoria-com-um-nome-muito-comprido/ab";

afterEach(cleanup);

describe("the panel of state: the same finish in every screen of the system", () => {
  it("makes the title, not the whole block, the place the focus goes", () => {
    render(
      <StatePanel role="alert" tabIndex={-1} title="Titulo" titleId="t">
        Texto.
      </StatePanel>
    );
    const panel = screen.getByRole("alert", { name: "Titulo" });
    const title = screen.getByRole("heading", { level: 1, name: "Titulo" });
    expect(panel.hasAttribute("tabindex")).toBe(false);
    expect(title.getAttribute("tabindex")).toBe("-1");
    title.focus();
    expect(document.activeElement).toBe(title);
    // the one class kept: no e2e or baseline draws the title focused, and the ring on a title the script focuses
    // would be the brightest thing on the dark screen
    expect(title.className).toContain("outline-none");
  });

  it("keeps the icon out of the name of the title, before its text", () => {
    render(<OfflineAccessExpiredView snapshot={expired({ online: false })} />);
    const title = screen.getByRole("heading", { level: 1 });
    const icon = title.querySelector("svg");
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
    expect(title.firstElementChild?.contains(icon ?? null)).toBe(true);
    expect(
      screen.getByRole("heading", { level: 1, name: ACCESS_EXPIRED_TITLE })
    ).toBe(title);
  });

  it("gives the 404 the way home first and the history second, as links", () => {
    render(<NotFoundPage pathname="/nada" />);
    const links = screen.getAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual([
      "Ir para o Início",
      "Ver o histórico",
    ]);
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/",
      "/sales/history",
    ]);
    expect(
      screen.getByRole("heading", { level: 1, name: "Página não encontrada" })
    ).toBeTruthy();
    expect(screen.getByText("Erro 404")).toBeTruthy();
  });

  it("gives the failure of a screen a button to try again and a link home, announced as an alert", () => {
    renderFailedBoundary();
    expect(
      screen.getByRole("heading", { level: 1, name: "Esta tela não abriu" })
    ).toBeTruthy();
    expect(
      screen.getAllByRole("button").map((button) => button.textContent)
    ).toEqual(["Tentar novamente"]);
    const link = screen.getByRole("link", { name: "Ir para o Início" });
    expect(link.getAttribute("href")).toBe("/");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Esta tela não abriu");
    expect(alert.textContent).toContain("Se continuar, recarregue a página.");
  });

  it("gives the access that expired one button, only while it can try to renew", () => {
    const { unmount } = render(
      <OfflineAccessExpiredView onRetry={noop} snapshot={expired()} />
    );
    expect(screen.getByRole("button", { name: "Tentar agora" })).toBeTruthy();
    unmount();

    const withoutButton = [
      { onRetry: undefined, snapshot: expired() },
      { onRetry: noop, snapshot: expired({ online: false }) },
      { onRetry: noop, snapshot: expired({ syncing: true }) },
      { onRetry: noop, snapshot: expired({ renewalRefused: true }) },
    ];
    for (const { onRetry, snapshot } of withoutButton) {
      const view = render(
        <OfflineAccessExpiredView onRetry={onRetry} snapshot={snapshot} />
      );
      expect(screen.queryByRole("button")).toBeNull();
      view.unmount();
    }
  });

  it("says the 404 in one sentence and keeps the address on a line of its own", () => {
    const { container } = render(<NotFoundPage pathname={LONG_ADDRESS} />);
    expect(screen.getByText("Esta página não existe.")).toBeTruthy();
    expect(
      screen.queryByText("não existe no Polaris", { exact: false })
    ).toBeNull();
    const address = screen.getByText(LONG_ADDRESS);
    expect(address.tagName).toBe("CODE");
    expect(address.parentElement?.textContent).toBe(LONG_ADDRESS);
    expect(address.closest("[title]")).toBeNull();
    expect(container.querySelector("svg")).toBeNull();
  });

  it("names the failure of a screen once, and tells only what to do", () => {
    renderFailedBoundary();
    expect(screen.getByText("Esta tela não abriu")).toBeTruthy();
    expect(screen.getByText("Se continuar, recarregue a página.")).toBeTruthy();
    expect(
      screen.queryByText("Não foi possível exibir esta tela", { exact: false })
    ).toBeNull();
    expect(screen.queryByText("Tente novamente;", { exact: false })).toBeNull();
  });

  it("warns of the sale that was not kept only when the access ended with the screen open", () => {
    const { unmount } = render(
      <OfflineAccessExpiredView
        snapshot={expired({ expiredWhileOpen: true })}
      />
    );
    const panel = screen.getByRole("alert");
    expect(
      within(panel).getByText(
        "A venda que você estava montando não foi guardada.",
        {
          exact: false,
        }
      )
    ).toBeTruthy();
    expect(panel.hasAttribute("tabindex")).toBe(false);
    unmount();

    render(<OfflineAccessExpiredView snapshot={expired()} />);
    expect(screen.queryByText("não foi guardada", { exact: false })).toBeNull();
  });
});

describe("the menu of the account with no store read", () => {
  it("names the button with the e-mail, with only the circle of the initials on the bar", () => {
    render(
      <StoreMenu
        email="maria.souza@exemplo.com"
        logout={LOGOUT}
        organization={null}
        trigger={{ current: null }}
      />
    );
    const button = screen.getByRole("button", {
      name: "Loja, conta e ajuda: maria.souza@exemplo.com",
    });
    expect(
      button.querySelector("[data-initials]")?.getAttribute("data-initials")
    ).toBe("MS");
    expect(button.textContent).not.toContain("maria.souza@exemplo.com");
  });
});

describe("the card of the entry, of the acceptance and of the first access", () => {
  const SPLIT_ART = "[data-entry-art]";
  const RENDERED = {
    narrow: { art: true, readingTitle: false },
    reading: { art: false, readingTitle: true },
    wide: { art: false, readingTitle: false },
  } as const;

  it.each(["narrow", "reading", "wide"] as const)(
    "the %s card is the main landmark with the h1 over its content, and only the width it was given brings its parts",
    (width) => {
      render(
        <EntryScreen title="Titulo" width={width}>
          <p>Texto.</p>
        </EntryScreen>
      );
      const main = screen.getByRole("main");
      expect(main.id).toBe("conteudo");
      const title = within(main).getByRole("heading", {
        level: 1,
        name: "Titulo",
      });
      expect(within(main).getByText("Texto.")).toBeTruthy();

      const { art, readingTitle } = RENDERED[width];
      expect(document.querySelector(SPLIT_ART) !== null).toBe(art);
      expect(title.className.includes(H1_CLASS)).toBe(readingTitle);
    }
  );

  it("brings the drawing back on a wide card that asks for the two halves, and takes it from the narrow one that does not", () => {
    const { unmount } = render(
      <EntryScreen halves title="Titulo" width="wide">
        <p>Texto.</p>
      </EntryScreen>
    );
    expect(document.querySelector(SPLIT_ART)).not.toBeNull();
    unmount();

    render(
      <EntryScreen halves={false} title="Titulo" width="narrow">
        <p>Texto.</p>
      </EntryScreen>
    );
    expect(document.querySelector(SPLIT_ART)).toBeNull();
  });
});
