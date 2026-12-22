// @vitest-environment happy-dom
import type { ProductReadModel } from "@polaris/contracts";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Workspace } from "./product-commands";

const deleteCall = vi.hoisted(() => vi.fn());
const keepLocalRow = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: {
    inventory: { listBalances: vi.fn() },
    product: {
      delete: deleteCall,
      getVariants: vi.fn(() => ({ variants: [] })),
    },
  },
}));
vi.mock("./product-commands", () => ({ keepLocalRow }));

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

function deviceWorkspace() {
  const syncNow = vi.fn(() => Promise.resolve());
  const workspace = {
    runtime: { syncNow },
    stores: {},
  } as unknown as NonNullable<Workspace>;
  return { syncNow, workspace };
}

function mount(
  handlers: {
    onDeleted?: (product: ProductReadModel) => void;
    onLeftList?: (message: string) => void;
    onStart?: () => void;
    refresh?: () => void;
    workspace?: Workspace;
  } = {}
) {
  return renderHook(
    ({ products }: { products: ProductReadModel[] }) =>
      useProductDelete({
        isLoading: false,
        onDeleted: handlers.onDeleted ?? (() => undefined),
        ...(handlers.onLeftList ? { onLeftList: handlers.onLeftList } : {}),
        onStart: handlers.onStart ?? (() => undefined),
        organizationId: "org",
        products,
        refresh: handlers.refresh ?? (() => undefined),
        workspace: handlers.workspace ?? null,
      }),
    { initialProps: { products: [jacket] } }
  );
}

async function confirm(hook: ReturnType<typeof mount>) {
  act(() => hook.result.current.ask(jacket, [jacket]));
  await act(async () => {
    await hook.result.current.confirm();
  });
}

beforeEach(() => {
  deleteCall.mockReset();
  keepLocalRow.mockReset();
  keepLocalRow.mockResolvedValue(undefined);
});

afterEach(cleanup);

describe("abrir o diálogo de Excluir", () => {
  it("avisa a página que uma nova ação começou, para o aviso da anterior sair da tela", () => {
    const onStart = vi.fn();
    const hook = mount({ onStart });

    act(() => hook.result.current.ask(jacket, [jacket]));

    expect(onStart).toHaveBeenCalledOnce();
  });
});

describe("o servidor excluiu e a cópia do aparelho não aceitou a linha", () => {
  it("a exclusão vale: o produto sai, a lista é lida de novo e não aparece recusa", async () => {
    deleteCall.mockResolvedValue({ product: { ...jacket, status: "deleted" } });
    keepLocalRow.mockRejectedValue(new Error("quota"));
    const onDeleted = vi.fn();
    const refresh = vi.fn();
    const hook = mount({ onDeleted, refresh });

    await confirm(hook);

    expect(onDeleted).toHaveBeenCalledOnce();
    expect(refresh).toHaveBeenCalledOnce();
    expect(hook.result.current.refusal).toBeNull();
    expect(hook.result.current.target).toBeNull();
  });
});

describe("a recusa da exclusão que pede nova leitura", () => {
  const versionConflict = () =>
    Object.assign(new Error("CONFLICT"), {
      code: "CONFLICT",
      data: { reason: "product_version_conflict" },
    });

  it("conflito de versão lê a lista de novo e sincroniza o aparelho", async () => {
    deleteCall.mockRejectedValue(versionConflict());
    const refresh = vi.fn();
    const { syncNow, workspace } = deviceWorkspace();
    const hook = mount({ refresh, workspace });

    await confirm(hook);

    expect(hook.result.current.refusal?.reread).toBe(true);
    expect(refresh).toHaveBeenCalledOnce();
    expect(syncNow).toHaveBeenCalledOnce();
  });

  it("recusa por estoque não lê a lista nem sincroniza: o que a pessoa vê não mudou", async () => {
    deleteCall.mockRejectedValue(
      Object.assign(new Error("CONFLICT"), {
        code: "CONFLICT",
        data: { reason: "product_stock_not_empty" },
      })
    );
    const refresh = vi.fn();
    const { syncNow, workspace } = deviceWorkspace();
    const hook = mount({ refresh, workspace });

    await confirm(hook);

    expect(hook.result.current.refusal?.reread).toBe(false);
    expect(refresh).not.toHaveBeenCalled();
    expect(syncNow).not.toHaveBeenCalled();
  });
});

describe("falha do servidor sem código conhecido", () => {
  it("um 502 de código desconhecido deixa a dúvida: se o produto sumir, a frase diz que a exclusão pode ter sido concluída", async () => {
    deleteCall.mockRejectedValue(
      Object.assign(new Error("bad gateway"), {
        code: "SOMETHING_ELSE",
        status: 502,
      })
    );
    const onLeftList = vi.fn();
    const hook = mount({ onLeftList });
    await confirm(hook);

    hook.rerender({ products: [] });

    expect(onLeftList).toHaveBeenCalledExactlyOnceWith(LEFT_LIST_UNCONFIRMED);
    expect(onLeftList).not.toHaveBeenCalledWith(LEFT_LIST);
  });
});
