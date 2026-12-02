// @vitest-environment happy-dom
import type { ProductMediaAssetReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProductMediaList } from "./product-media-list";
const REMOVE_BUTTON = /Remover imagem/;
const REPLACE_BUTTON = /Substituir imagem/;
const noop = () => undefined;

/**
 * The actions of an image: the order is two icon buttons, and Substituir and Remover are items of the menu of the
 * row ("Mais ações para a imagem N"). Opening the menu and choosing an item asks the same questions as before.
 */
const asset = (n: number): ProductMediaAssetReadModel => ({
  assetId: `0199c2d0-0000-7000-8000-0000000000${10 + n}`,
  byteSize: 300_000,
  contentType: "image/webp",
  createdAt: "2026-10-14T12:00:00.000Z",
  height: 800,
  position: n,
  variantIds: [],
  width: 1000,
});

const onAsk = vi.fn();
const onMove = vi.fn();

afterEach(() => {
  cleanup();
  onAsk.mockReset();
  onMove.mockReset();
});

const show = () =>
  render(
    <ProductMediaList
      assets={[asset(0), asset(1)]}
      busy={false}
      confirm={null}
      onAsk={onAsk}
      onConfirm={noop}
      onKeep={noop}
      onMove={onMove}
      organizationId="org"
      productName="Camiseta lisa"
      running={null}
    />
  );

describe("the menu of the actions of an image", () => {
  it("the menu closed shows only the order and the trigger; no Substituir and no Remover on the row", () => {
    show();
    expect(screen.queryByRole("button", { name: REMOVE_BUTTON })).toBeNull();
    expect(screen.queryByRole("button", { name: REPLACE_BUTTON })).toBeNull();
    expect(screen.queryByRole("menuitem")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Mais ações para a imagem 2" })
    ).toBeTruthy();
  });

  it("Remover and Substituir are items of the menu, named with the image, and ask before acting", async () => {
    show();
    await userEvent.click(
      screen.getByRole("button", { name: "Mais ações para a imagem 2" })
    );
    const items = screen.getAllByRole("menuitem");
    expect(items.map((item) => item.getAttribute("aria-label"))).toEqual([
      "Substituir imagem 2",
      "Remover imagem 2",
    ]);
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Remover imagem 2" })
    );
    expect(onAsk).toHaveBeenCalledTimes(1);
    expect(onAsk).toHaveBeenCalledWith(asset(1).assetId, "remove");
  });

  it("Substituir asks to replace", async () => {
    show();
    await userEvent.click(
      screen.getByRole("button", { name: "Mais ações para a imagem 1" })
    );
    await userEvent.click(
      screen.getByRole("menuitem", { name: "Substituir imagem 1" })
    );
    expect(onAsk).toHaveBeenCalledWith(asset(0).assetId, "replace");
  });

  it("the arrows move the image, and the one that leads nowhere is off", async () => {
    show();
    const up = screen.getByRole("button", {
      name: "Mover imagem 1 para antes",
    });
    expect((up as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(
      screen.getByRole("button", { name: "Mover imagem 1 para depois" })
    );
    expect(onMove).toHaveBeenCalledWith(asset(0).assetId, "later");
  });
});
