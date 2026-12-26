// @vitest-environment happy-dom
import type { ProductMediaAssetReadModel } from "@polaris/contracts";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ProductMediaList, type RunningCommand } from "./product-media-list";

const asset = (n: number) =>
  ({
    assetId: `0199c2d0-0000-7000-8000-0000000000${10 + n}`,
    byteSize: 300_000,
    contentType: "image/webp",
    createdAt: "2026-10-14T12:00:00.000Z",
    height: 800,
    position: n,
    variantIds: [],
    width: 1000,
  }) satisfies ProductMediaAssetReadModel;

const ASSETS = [asset(0), asset(1), asset(2)];
const noop = () => undefined;

function draw(busy: boolean, running: RunningCommand | null) {
  render(
    <ProductMediaList
      assets={ASSETS}
      busy={busy}
      confirm={null}
      onAsk={noop}
      onConfirm={noop}
      onKeep={noop}
      onMove={noop}
      organizationId="org"
      productName="Camiseta lisa"
      running={running}
    />
  );
  return {
    list: screen.getByRole("list").getAttribute("aria-busy"),
    rows: screen
      .getAllByRole("listitem")
      .map((row) => row.getAttribute("aria-busy")),
  };
}

afterEach(cleanup);

describe("a lista de imagens diz ao leitor de tela o que está em andamento", () => {
  it("parada, nem a lista nem as linhas ficam ocupadas", () => {
    expect(draw(false, null)).toEqual({
      list: "false",
      rows: ["false", "false", "false"],
    });
  });

  it.each(["move", "remove", "replace"] as const)(
    "durante o envio do comando %s, a lista e só a linha dele ficam ocupadas",
    (kind) => {
      expect(draw(true, { assetId: asset(1).assetId, kind })).toEqual({
        list: "true",
        rows: ["false", "true", "false"],
      });
    }
  );

  it("durante o envio de uma imagem nova, a lista fica ocupada e nenhuma linha", () => {
    expect(draw(true, null)).toEqual({
      list: "true",
      rows: ["false", "false", "false"],
    });
  });
});
