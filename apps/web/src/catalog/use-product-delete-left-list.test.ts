// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const deleteCall = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: { listBalances: vi.fn() },
    product: { delete: deleteCall, getVariants: vi.fn() },
  },
}));
vi.mock("./product-commands", () => ({
  keepLocalRow: () => Promise.resolve(),
}));

import { useProductDelete } from "./use-product-delete";

const jacket: ProductReadModel = {
  archivedAt: "2026-10-14T12:00:00.000Z",
  categoryId: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  deletedAt: null,
  description: null,
  id: "0199c2d0-0000-7000-8000-000000000021",
  name: "Jaqueta",
  organizationId: "org",
  status: "archived",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 3,
};

const LEFT_LIST = "“Jaqueta” mudou em outro aparelho e saiu desta lista.";
const LEFT_LIST_UNCONFIRMED =
  "“Jaqueta” saiu desta lista. A exclusão pode ter sido concluída.";

interface Props {
  products: ProductReadModel[];
}

function mount(onLeftList: (message: string) => void) {
  return renderHook(
    ({ products }: Props) =>
      useProductDelete({
        isLoading: false,
        onDeleted: () => undefined,
        onLeftList,
        onStart: () => undefined,
        organizationId: "org",
        products,
        refresh: () => undefined,
        workspace: null,
      }),
    { initialProps: { products: [jacket] } }
  );
}

beforeEach(() => {
  deleteCall.mockReset();
});

afterEach(cleanup);

describe("o diálogo de Excluir fecha porque o produto saiu da lista", () => {
  it("aberto sem envio, avisa a página com a frase geral e fecha", () => {
    const onLeftList = vi.fn();
    const hook = mount(onLeftList);
    act(() => hook.result.current.ask(jacket, [jacket]));

    hook.rerender({ products: [] });

    expect(onLeftList).toHaveBeenCalledExactlyOnceWith(LEFT_LIST);
    expect(hook.result.current.target).toBeNull();
  });

  it("depois de uma recusa de conflito, usa a frase geral", async () => {
    const onLeftList = vi.fn();
    const hook = mount(onLeftList);
    deleteCall.mockRejectedValue(
      Object.assign(new Error("CONFLICT"), {
        code: "CONFLICT",
        data: { reason: "product_lifecycle_conflict" },
      })
    );
    act(() => hook.result.current.ask(jacket, [jacket]));
    await act(async () => {
      await hook.result.current.confirm();
    });
    expect(onLeftList).not.toHaveBeenCalled();

    hook.rerender({ products: [] });

    expect(onLeftList).toHaveBeenCalledExactlyOnceWith(LEFT_LIST);
  });

  it("depois de um envio sem resposta, usa a frase de exclusão possível", async () => {
    const onLeftList = vi.fn();
    const hook = mount(onLeftList);
    deleteCall.mockRejectedValue(new TypeError("Failed to fetch"));
    act(() => hook.result.current.ask(jacket, [jacket]));
    await act(async () => {
      await hook.result.current.confirm();
    });

    hook.rerender({ products: [] });

    expect(onLeftList).toHaveBeenCalledExactlyOnceWith(LEFT_LIST_UNCONFIRMED);
  });

  it("depois de sem resposta e de uma nova abertura, volta à frase geral", async () => {
    const onLeftList = vi.fn();
    const hook = mount(onLeftList);
    deleteCall.mockRejectedValue(new TypeError("Failed to fetch"));
    act(() => hook.result.current.ask(jacket, [jacket]));
    await act(async () => {
      await hook.result.current.confirm();
    });
    act(() => hook.result.current.cancel());
    act(() => hook.result.current.ask(jacket, [jacket]));

    hook.rerender({ products: [] });

    expect(onLeftList).toHaveBeenCalledExactlyOnceWith(LEFT_LIST);
  });

  it("depois de falha do servidor, usa a frase de exclusão possível", async () => {
    const onLeftList = vi.fn();
    const hook = mount(onLeftList);
    deleteCall.mockRejectedValue(
      Object.assign(new Error("SERVICE_UNAVAILABLE"), {
        code: "SERVICE_UNAVAILABLE",
      })
    );
    act(() => hook.result.current.ask(jacket, [jacket]));
    await act(async () => {
      await hook.result.current.confirm();
    });

    hook.rerender({ products: [] });

    expect(onLeftList).toHaveBeenCalledExactlyOnceWith(LEFT_LIST_UNCONFIRMED);
  });

  it("um segundo envio com conflito depois de um sem resposta mantém a frase de exclusão possível", async () => {
    const onLeftList = vi.fn();
    const hook = mount(onLeftList);
    deleteCall.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    deleteCall.mockRejectedValueOnce(
      Object.assign(new Error("CONFLICT"), {
        code: "CONFLICT",
        data: { reason: "product_lifecycle_conflict" },
      })
    );
    act(() => hook.result.current.ask(jacket, [jacket]));
    await act(async () => {
      await hook.result.current.confirm();
    });
    await act(async () => {
      await hook.result.current.confirm();
    });

    hook.rerender({ products: [] });

    expect(onLeftList).toHaveBeenCalledExactlyOnceWith(LEFT_LIST_UNCONFIRMED);
  });

  it("a nova abertura depois de um envio sem resposta volta à frase geral", async () => {
    const onLeftList = vi.fn();
    const hook = mount(onLeftList);
    deleteCall.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    deleteCall.mockRejectedValueOnce(
      Object.assign(new Error("CONFLICT"), {
        code: "CONFLICT",
        data: { reason: "product_lifecycle_conflict" },
      })
    );
    act(() => hook.result.current.ask(jacket, [jacket]));
    await act(async () => {
      await hook.result.current.confirm();
    });
    await act(async () => {
      await hook.result.current.confirm();
    });
    act(() => hook.result.current.cancel());
    act(() => hook.result.current.ask(jacket, [jacket]));

    hook.rerender({ products: [] });

    expect(onLeftList).toHaveBeenCalledExactlyOnceWith(LEFT_LIST);
  });

  it("cancelar e excluir com sucesso não avisam", async () => {
    const onLeftList = vi.fn();
    const hook = mount(onLeftList);
    act(() => hook.result.current.ask(jacket, [jacket]));
    act(() => hook.result.current.cancel());
    hook.rerender({ products: [] });
    expect(onLeftList).not.toHaveBeenCalled();

    hook.rerender({ products: [jacket] });
    deleteCall.mockResolvedValue({ product: { ...jacket, status: "deleted" } });
    act(() => hook.result.current.ask(jacket, [jacket]));
    await act(async () => {
      await hook.result.current.confirm();
    });
    hook.rerender({ products: [] });

    expect(onLeftList).not.toHaveBeenCalled();
  });
});
