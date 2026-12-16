// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OrganizationSetup } from "./organization-setup";

const api = vi.hoisted(() => ({
  createInitial: vi.fn(),
  startWithoutTimezone: { value: false },
}));

vi.mock("../lib/orpc", () => ({
  orpcClient: { organization: { createInitial: api.createInitial } },
}));

vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  browserSessionLookup: {
    read: () => Promise.resolve({ body: null, status: 401 }),
  },
}));

vi.mock("./organization-setup-model", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("./organization-setup-model")>();
  return {
    ...original,
    initialTimezone: () =>
      api.startWithoutTimezone.value ? "" : original.initialTimezone(),
  };
});

const NAME_ERROR = "Informe o nome da loja.";
const TIMEZONE_ERROR = "Escolha o horário da loja.";
const SLOW_FIND = { timeout: 10_000 };
const LONG_JOURNEY = 20_000;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  api.startWithoutTimezone.value = false;
});

const nameField = () => screen.getByLabelText("Nome da loja");
const submit = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole("button", { name: "Abrir loja" }));

describe("the first access clears each error when its field changes", () => {
  it("takes the name error, its aria-invalid and aria-describedby away on the first letter", async () => {
    const user = userEvent.setup();
    render(<OrganizationSetup onOpened={vi.fn()} />);

    await submit(user);
    expect(screen.getByText(NAME_ERROR)).toBeTruthy();
    expect(nameField().getAttribute("aria-invalid")).toBe("true");
    expect(nameField().getAttribute("aria-describedby")).toBe(
      "organization-name-error"
    );
    expect(document.activeElement).toBe(nameField());

    await user.type(nameField(), "L");

    expect(screen.queryByText(NAME_ERROR)).toBeNull();
    expect(nameField().getAttribute("aria-invalid")).toBeNull();
    expect(nameField().getAttribute("aria-describedby")).toBeNull();
  });

  it("does not bring the error back by erasing the name, only the next submit does", async () => {
    const user = userEvent.setup();
    render(<OrganizationSetup onOpened={vi.fn()} />);

    await submit(user);
    await user.type(nameField(), "L");
    await user.clear(nameField());

    expect(screen.queryByText(NAME_ERROR)).toBeNull();
    expect(nameField().getAttribute("aria-invalid")).toBeNull();

    await submit(user);
    expect(screen.getByText(NAME_ERROR)).toBeTruthy();
    expect(nameField().getAttribute("aria-invalid")).toBe("true");
  });

  it("keeps the failure of the server on screen while the person types", {
    timeout: LONG_JOURNEY,
  }, async () => {
    api.createInitial.mockRejectedValue(
      Object.assign(new Error("organization_limit_reached"), {
        code: "CONFLICT",
        data: { reason: "organization_limit_reached" },
        status: 409,
      })
    );
    const user = userEvent.setup();
    render(<OrganizationSetup onOpened={vi.fn()} />);

    await user.type(nameField(), "Loja");
    await submit(user);
    const alert = await screen.findByRole("alert", {}, SLOW_FIND);

    await user.type(nameField(), " Nova");

    expect(screen.getByRole("alert").textContent).toBe(alert.textContent);

    await user.click(screen.getByRole("combobox", { name: "Horário da loja" }));
    await user.click(
      await screen.findByRole(
        "option",
        { name: "Horário de Manaus" },
        SLOW_FIND
      )
    );

    expect(screen.getByRole("alert").textContent).toBe(alert.textContent);
  });

  it("clears the name error without touching the timezone error, and the other way round", {
    timeout: LONG_JOURNEY,
  }, async () => {
    api.startWithoutTimezone.value = true;
    const user = userEvent.setup();
    render(<OrganizationSetup onOpened={vi.fn()} />);
    const timezone = () =>
      screen.getByRole("combobox", { name: "Horário da loja" });

    await submit(user);
    expect(screen.getByText(NAME_ERROR)).toBeTruthy();
    expect(screen.getByText(TIMEZONE_ERROR)).toBeTruthy();

    await user.type(nameField(), "L");
    expect(screen.queryByText(NAME_ERROR)).toBeNull();
    expect(screen.getByText(TIMEZONE_ERROR)).toBeTruthy();
    expect(timezone().getAttribute("aria-invalid")).toBe("true");

    await user.clear(nameField());
    await submit(user);
    expect(screen.getByText(NAME_ERROR)).toBeTruthy();

    await user.click(timezone());
    await user.click(
      await screen.findByRole(
        "option",
        { name: "Horário de Manaus" },
        SLOW_FIND
      )
    );

    expect(screen.queryByText(TIMEZONE_ERROR)).toBeNull();
    expect(timezone().getAttribute("aria-invalid")).toBeNull();
    expect(screen.getByText(NAME_ERROR)).toBeTruthy();
    expect(nameField().getAttribute("aria-invalid")).toBe("true");
  });
});
