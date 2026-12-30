// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { type ReactNode, useContext } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  OrganizationProvider,
  useOrganizationLoad,
} from "./current-organization";
import type { Organization } from "./current-organization-model";
import { CurrentStoreContext } from "./current-store-context";

const listMine = vi.hoisted(() => vi.fn());

vi.mock("./orpc", () => ({
  orpcClient: { organization: { listMine: () => listMine() } },
}));

const alpha: Organization = {
  id: "a0000000-0000-4000-8000-000000000001",
  name: "Alfa Importados",
  role: "owner",
  timezone: "America/Sao_Paulo",
};
const beta: Organization = {
  id: "b0000000-0000-4000-8000-000000000002",
  name: "Beta Atacado",
  role: "seller",
  timezone: "America/Manaus",
};

const storeOf = ({ id, name, role, timezone }: Organization) => ({
  billingSelfService: false,
  name,
  organizationId: id,
  role,
  timezone,
});

function wrapper({ children }: { children: ReactNode }) {
  return <OrganizationProvider>{children}</OrganizationProvider>;
}

const renderStore = () =>
  renderHook(
    () => ({
      organizations: useOrganizationLoad(),
      store: useContext(CurrentStoreContext),
    }),
    { wrapper }
  );

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  listMine.mockResolvedValue({ organizations: [alpha, beta] });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("a loja que o provider entrega em CurrentStoreContext", () => {
  it("não entrega loja antes da resposta e depois entrega o nome, o id e o fuso da aberta", async () => {
    const { result } = renderStore();
    expect(result.current.store).toBeNull();

    await waitFor(() => expect(result.current.store).toEqual(storeOf(alpha)));
  });

  it("com o autoatendimento da assinatura ligado, a loja leva isso junto", async () => {
    listMine.mockResolvedValue({
      billingSelfService: true,
      organizations: [alpha, beta],
    });

    const { result } = renderStore();

    await waitFor(() =>
      expect(result.current.store).toEqual({
        ...storeOf(alpha),
        billingSelfService: true,
      })
    );
  });

  it("na troca de loja, entrega o nome, o id e o fuso da outra", async () => {
    const { result } = renderStore();
    await waitFor(() => expect(result.current.store).toEqual(storeOf(alpha)));

    act(() => result.current.organizations.select(beta.id));
    expect(result.current.store).toEqual(storeOf(beta));

    act(() => result.current.organizations.select(alpha.id));
    expect(result.current.store).toEqual(storeOf(alpha));
  });

  it("relida a lista com a loja renomeada, entrega o nome novo", async () => {
    const { result } = renderStore();
    await waitFor(() => expect(result.current.store).toEqual(storeOf(alpha)));
    const renamed = { ...alpha, name: "Alfa Comércio" };
    listMine.mockResolvedValue({ organizations: [renamed, beta] });

    act(() => result.current.organizations.reload());

    await waitFor(() => expect(result.current.store).toEqual(storeOf(renamed)));
  });
});
