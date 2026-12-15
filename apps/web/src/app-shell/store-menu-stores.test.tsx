// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StoreMenu } from "./store-card";

vi.mock("../sign-in/sign-in-model", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../sign-in/sign-in-model")>()),
  loadAuthMethods: () => new Promise(() => undefined),
}));

const noop = () => undefined;

const MENU_BUTTON = /^Loja, conta e ajuda/;

const LOGOUT = {
  blocked: null,
  busy: false,
  message: null,
  start: noop,
} as unknown as Parameters<typeof StoreMenu>[0]["logout"];

const STORE_A = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Mercearia da Ana",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const STORE_B = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Padaria do Bento",
  role: "owner",
  timezone: "America/Sao_Paulo",
};

function organizationOf(
  stores: readonly (typeof STORE_A)[],
  select: (id: string) => void = noop
) {
  return {
    billingSelfService: false,
    organization: stores[0],
    organizationId: stores[0]?.id,
    organizations: stores,
    select,
  } as unknown as Parameters<typeof StoreMenu>[0]["organization"];
}

async function openMenu(
  organization: Parameters<typeof StoreMenu>[0]["organization"],
  email: string | null
) {
  const user = userEvent.setup();
  render(
    <StoreMenu
      email={email}
      logout={LOGOUT}
      organization={organization}
      trigger={{ current: null }}
    />
  );
  await user.click(screen.getByRole("button", { name: MENU_BUTTON }));
  return user;
}

afterEach(cleanup);

describe("the stores in the menu of the account", () => {
  it("offers to switch only when the person has more than one store", async () => {
    await openMenu(organizationOf([STORE_A]), "ana@exemplo.com");
    expect(await screen.findByText("Aparência")).toBeTruthy();
    expect(screen.queryByText("Trocar de loja")).toBeNull();
    cleanup();

    await openMenu(organizationOf([STORE_A, STORE_B]), "ana@exemplo.com");
    expect(await screen.findByText("Trocar de loja")).toBeTruthy();
    expect(
      screen.getByRole("menuitemradio", { name: "Padaria do Bento" })
    ).toBeTruthy();
  });

  it("switches to the store that was chosen", async () => {
    const select = vi.fn();
    const user = await openMenu(
      organizationOf([STORE_A, STORE_B], select),
      "ana@exemplo.com"
    );
    await user.click(
      await screen.findByRole("menuitemradio", { name: "Padaria do Bento" })
    );
    expect(select).toHaveBeenCalledExactlyOnceWith(STORE_B.id);
  });

  it("puts the e-mail under the name of the store only when there is a store and an e-mail, and never an empty line or the same name twice", async () => {
    await openMenu(organizationOf([STORE_A]), "ana@exemplo.com");
    await screen.findByText("Aparência");
    expect(screen.getAllByText("ana@exemplo.com")).toHaveLength(2);
    cleanup();

    await openMenu(organizationOf([STORE_A]), null);
    await screen.findByText("Aparência");
    const identity = document.querySelector("[data-store-identity]");
    expect(identity?.querySelectorAll("p")).toHaveLength(1);
    cleanup();

    await openMenu(null, "ana@exemplo.com");
    await screen.findByText("Aparência");
    expect(
      document.querySelector("[data-store-identity]")?.querySelectorAll("p")
    ).toHaveLength(1);
  });
});
