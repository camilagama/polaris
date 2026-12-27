// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShellLogoutNotices } from "./shell-header";
import { StoreMenu } from "./store-card";

const app = vi.hoisted(() => ({
  account: false,
  runtime: null as unknown,
}));

vi.mock("../offline/runtime/runtime-context", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../offline/runtime/runtime-context")
  >()),
  useOfflineRuntime: () => app.runtime,
}));
vi.mock("../settings/settings-tabs", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../settings/settings-tabs")>()),
  useHasAccountScreen: () => app.account,
}));

type Props = Parameters<typeof StoreMenu>[0];

const MENU_BUTTON = /^Loja, conta e ajuda/;
const TERMS = /^Termos de Uso/;
const PRIVACY = /^Política de Privacidade/;

const STORE_A = { id: "loja-a", name: "Mercearia da Ana", role: "owner" };
const STORE_B = { id: "loja-b", name: "Padaria do Bento", role: "owner" };

function organizationOf(current: typeof STORE_A): Props["organization"] {
  return {
    organization: current,
    organizationId: current.id,
    organizations: [STORE_A, STORE_B],
    select: () => undefined,
  } as unknown as Props["organization"];
}

function logoutOf(state: Partial<Props["logout"]> = {}): Props["logout"] {
  return {
    blocked: null,
    busy: false,
    message: null,
    start: () => undefined,
    ...state,
  } as unknown as Props["logout"];
}

function draw(props: Partial<Props> = {}) {
  return render(
    <StoreMenu
      email="zeca@exemplo.com"
      logout={logoutOf()}
      organization={organizationOf(STORE_A)}
      trigger={{ current: null }}
      {...props}
    />
  );
}

const button = () => screen.getByRole("button", { name: MENU_BUTTON });
const item = (name: string | RegExp) => screen.getByRole("menuitem", { name });
const checked = (name: string) =>
  screen.getByRole("menuitemradio", { name }).getAttribute("aria-checked");

async function openMenu(props: Partial<Props> = {}) {
  const user = userEvent.setup();
  draw(props);
  await user.click(button());
  await screen.findByRole("menu");
  return user;
}

/** The test browser would follow the link; the menu's own handler has already run when this one does. */
const stay = (event: Event) => event.preventDefault();

beforeEach(() => {
  app.account = true;
  app.runtime = {};
  window.localStorage.clear();
  document.documentElement.classList.remove("dark");
  document.addEventListener("click", stay);
});

afterEach(() => {
  cleanup();
  document.removeEventListener("click", stay);
});

describe("o botão do menu da loja", () => {
  it("leva as iniciais da loja, não as do e-mail", () => {
    draw();
    expect(
      button().querySelector("[data-initials]")?.getAttribute("data-initials")
    ).toBe("MA");
  });

  it("sem loja e sem e-mail ainda se chama pela conta", () => {
    draw({ email: null, organization: null });
    expect(button().getAttribute("aria-label")).toBe(
      "Loja, conta e ajuda: Sua conta"
    );
  });

  it("diz que está ocupado enquanto a saída acontece", () => {
    draw({ logout: logoutOf({ busy: true }) });
    expect(button().getAttribute("aria-busy")).toBe("true");
  });

  it("recebe o foco de volta quando Sair responde com uma falha", () => {
    const trigger = createRef<HTMLButtonElement>();
    const logout = logoutOf({ message: "Não foi possível sair." });
    render(
      <>
        <StoreMenu
          email={null}
          logout={logout}
          organization={organizationOf(STORE_A)}
          trigger={trigger}
        />
        <ShellLogoutNotices logout={logout} trigger={trigger} />
      </>
    );
    expect(document.activeElement).toBe(button());
  });
});

describe("o que o menu da loja oferece", () => {
  it("oferece Minha conta só a quem tem aba nela", async () => {
    await openMenu();
    expect(item("Minha conta").getAttribute("href")).toBe("/conta");
    cleanup();

    app.account = false;
    await openMenu();
    expect(screen.queryByRole("menuitem", { name: "Minha conta" })).toBeNull();
  });

  it("marca a loja que está aberta", async () => {
    await openMenu({ organization: organizationOf(STORE_B) });
    expect(checked("Padaria do Bento")).toBe("true");
    expect(checked("Mercearia da Ana")).toBe("false");
  });

  it("marca a aparência guardada", async () => {
    window.localStorage.setItem("polaris-tema", "escuro");
    await openMenu();
    expect(checked("Escuro")).toBe("true");
    expect(checked("Automático")).toBe("false");
  });

  it("aplica a aparência escolhida", async () => {
    const user = await openMenu();
    await user.click(screen.getByRole("menuitemradio", { name: "Escuro" }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(window.localStorage.getItem("polaris-tema")).toBe("escuro");
  });

  it("leva cada página ao endereço dela", async () => {
    await openMenu();
    expect(item("Ajuda e contato").getAttribute("href")).toBe("/ajuda");
    expect(item(TERMS).getAttribute("href")).toBe("/termos");
    expect(item(PRIVACY).getAttribute("href")).toBe("/privacidade");
  });

  it.each(["Minha conta", "Ajuda e contato", TERMS])(
    "se fecha ao escolher %s",
    async (name) => {
      const user = await openMenu();
      await user.click(item(name));
      await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    }
  );
});

describe("Sair no menu da loja", () => {
  it("começa a saída uma vez", async () => {
    const start = vi.fn();
    const user = await openMenu({ logout: logoutOf({ start }) });
    await user.click(item("Sair"));
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("fica desligado enquanto a saída acontece, sem pedir de novo", async () => {
    const start = vi.fn();
    const user = await openMenu({ logout: logoutOf({ busy: true, start }) });
    expect(item("Sair").getAttribute("aria-disabled")).toBe("true");
    await user.click(item("Sair"));
    expect(start).not.toHaveBeenCalled();
  });

  it("aparece por último também quando o aparelho não guarda nada", async () => {
    app.runtime = null;
    await openMenu();
    expect(screen.getAllByRole("menuitem").at(-1)?.textContent).toBe("Sair");
  });
});
