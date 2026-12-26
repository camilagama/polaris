// @vitest-environment happy-dom
import type { ProductMediaAssetReadModel } from "@polaris/contracts";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useCallback, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type ConfirmKind,
  type ConfirmRequest,
  ProductMediaList,
} from "./product-media-list";

const VARIANTS_STOP = /As variantes que a usam deixam de mostrá-la\./;

const asset = (
  n: number,
  variantIds: string[] = []
): ProductMediaAssetReadModel => ({
  assetId: `0199c2d0-0000-7000-8000-0000000000${10 + n}`,
  byteSize: 300_000,
  contentType: "image/webp",
  createdAt: "2026-10-14T12:00:00.000Z",
  height: 800,
  position: n,
  variantIds,
  width: 1000,
});

const noop = () => undefined;
const onMove = vi.fn();

afterEach(() => {
  cleanup();
  onMove.mockReset();
});

/** The list on a parent that opens and closes the confirmation, as the panel does. */
function Host() {
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const handleAsk = useCallback(
    (assetId: string, kind: ConfirmKind) => setConfirm({ assetId, kind }),
    []
  );
  const handleKeep = useCallback(() => setConfirm(null), []);
  return (
    <ProductMediaList
      assets={[asset(0), asset(1)]}
      busy={false}
      confirm={confirm}
      onAsk={handleAsk}
      onConfirm={noop}
      onKeep={handleKeep}
      onMove={onMove}
      organizationId="org"
      productName="Camiseta lisa"
      running={null}
    />
  );
}

const confirming = (
  kind: ConfirmKind,
  { running = false, variantIds = [] as string[] } = {}
) =>
  render(
    <ProductMediaList
      assets={[asset(0, variantIds), asset(1)]}
      busy={running}
      confirm={{ assetId: asset(0).assetId, kind }}
      onAsk={noop}
      onConfirm={noop}
      onKeep={noop}
      onMove={onMove}
      organizationId="org"
      productName="Camiseta lisa"
      running={running ? { assetId: asset(0).assetId, kind } : null}
    />
  );

const off = (name: string) =>
  (screen.getByRole("button", { name }) as HTMLButtonElement).disabled;

describe("a ordem das imagens", () => {
  it("a seta para antes pede para mover para antes", async () => {
    render(<Host />);
    await userEvent.click(
      screen.getByRole("button", { name: "Mover imagem 2 para antes" })
    );
    expect(onMove).toHaveBeenCalledExactlyOnceWith(asset(1).assetId, "earlier");
  });
});

describe("desistir da confirmação de uma imagem", () => {
  it("Manter imagem fecha a confirmação e devolve o foco ao menu daquela imagem", async () => {
    render(<Host />);
    await userEvent.click(
      screen.getByRole("button", { name: "Mais ações para a imagem 2" })
    );
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Remover imagem 2" })
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Manter imagem" })
    );
    expect(screen.queryByRole("group")).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Mais ações para a imagem 2" })
      )
    );
  });
});

describe("a confirmação de uma imagem", () => {
  it.each([
    ["remove", "Removendo…"],
    ["replace", "Substituindo…"],
  ] as const)(
    "%s em andamento: os dois botões ficam travados",
    (kind, busyLabel) => {
      confirming(kind, { running: true });
      expect(off(busyLabel)).toBe(true);
      expect(off("Manter imagem")).toBe(true);
    }
  );

  it("substituir uma imagem ligada a variantes avisa que elas deixam de mostrá-la", () => {
    confirming("replace", { variantIds: ["v1"] });
    expect(screen.getByRole("group").textContent).toMatch(VARIANTS_STOP);
  });

  it("substituir uma imagem sem variante não fala delas", () => {
    confirming("replace");
    expect(screen.getByRole("group").textContent).not.toMatch(VARIANTS_STOP);
  });
});
