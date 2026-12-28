import { createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { OfflineNotice } from "../app-shell/offline-notice";
import { ResultNotice } from "@/ui/result-notice";
import type { ProductReadModel } from "@polaris/contracts";
import {
  editNotice,
  importedNotice,
  OFFLINE_NOTICE_ID,
  ProductsHeader,
} from "./products-page-parts";
import { REGISTRY_LIST_WIDTH } from "./screen-parts";

/** The notice of the last action (drawn without a browser): "Desfazer" only where the screen hands an undo. */
const regionRef = createRef<HTMLDivElement>();
const noop = () => undefined;
/** The `xl` height (at least) and padding on a phone, the common ones back from 760 px, the whole line under the title. */
const CREATE_BUTTON = [
  "h-auto",
  "min-h-ctl-xl",
  "whitespace-normal",
  "min-[47.5rem]:whitespace-nowrap",
  "min-[47.5rem]:min-h-0",
  "px-4",
  "min-[47.5rem]:h-ctl-md",
  "min-[47.5rem]:px-3",
  "min-[47.5rem]:has-data-[icon=inline-start]:pl-2.5",
  "w-full",
  "min-[47.5rem]:w-auto",
];
const NEW_PRODUCT =
  /<button[^>]*class="([^"]*)"[^>]*>(?:(?!<\/button>).)*Novo produto<\/button>/;
const ANY_DISABLED_BUTTON = /<button[^>]*aria-disabled="true"/;
const DISABLED_UNDO = /<button[^>]*aria-disabled="true"[^>]*>Desfazer/;
const NATIVE_DISABLED = /<button[^>]*\sdisabled(?:=|\s|>)/;
const TITLE_LINE = /<div class="([^"]*)" data-title-line=""/;
const POINTS_AT_REASON =
  /<button[^>]*aria-describedby="products-offline-notice"/;

describe("ResultNotice", () => {
  it("has no button on a notice without an undo (the restored one)", () => {
    const markup = renderToStaticMarkup(
      <ResultNotice
        error={null}
        notice="Produto “Camiseta” restaurado."
        regionRef={regionRef}
      />
    );
    expect(markup).toContain("restaurado.");
    expect(markup).not.toContain("Desfazer");
    expect(markup).not.toContain("<button");
  });

  it("offers Desfazer on the archived notice, and switches it off when it cannot start", () => {
    const on = renderToStaticMarkup(
      <ResultNotice
        error={null}
        notice="Produto “Camiseta” arquivado."
        onUndo={noop}
        regionRef={regionRef}
        undoDisabled={false}
      />
    );
    expect(on).toContain("Desfazer");
    expect(on).not.toMatch(ANY_DISABLED_BUTTON);
    const off = renderToStaticMarkup(
      <ResultNotice
        error={null}
        notice="Produto “Camiseta” arquivado."
        onUndo={noop}
        regionRef={regionRef}
        undoDisabled
        undoReasonId={OFFLINE_NOTICE_ID}
      />
    );
    expect(off).toMatch(DISABLED_UNDO);
    // not `disabled`: the button stays reachable by keyboard and reads the reason (the offline notice)
    expect(off).not.toMatch(NATIVE_DISABLED);
    expect(off).toMatch(POINTS_AT_REASON);
    expect(
      renderToStaticMarkup(
        <OfflineNotice id={OFFLINE_NOTICE_ID}>Corpo.</OfflineNotice>
      )
    ).toContain(`id="${OFFLINE_NOTICE_ID}"`);
  });

  it("does not point at the offline notice while only an action is running", () => {
    const busy = renderToStaticMarkup(
      <ResultNotice
        error={null}
        notice="Produto “Camiseta” arquivado."
        onUndo={noop}
        regionRef={regionRef}
        undoDisabled
      />
    );
    expect(busy).toMatch(DISABLED_UNDO);
    expect(busy).not.toContain("aria-describedby");
  });
});

describe("ProductsHeader (T446-5)", () => {
  it("keeps Novo produto first in the reading order, Importar planilha beside it from 760 px, and the reason right under it", () => {
    const markup = renderToStaticMarkup(
      <ProductsHeader
        buttonRef={createRef()}
        importButtonRef={createRef()}
        isOffline
        onImport={noop}
        onNew={noop}
        showNew
      />
    );
    const newAt = markup.indexOf("Novo produto");
    const importAt = markup.indexOf("Importar planilha</button>");
    const reasonAt = markup.indexOf("Importar planilha precisa de conexão.");
    expect(newAt).toBeGreaterThan(-1);
    expect(newAt).toBeLessThan(importAt);
    expect(importAt).toBeLessThan(reasonAt);
    // the reason shares the box of its button, nothing between them
    expect(markup.slice(importAt, reasonAt)).not.toContain("<button");
  });

  it("draws Novo produto in the xl size on a phone and in the common one from 760 px", () => {
    const markup = renderToStaticMarkup(
      <ProductsHeader
        buttonRef={createRef()}
        importButtonRef={createRef()}
        isOffline={false}
        onImport={noop}
        onNew={noop}
        showNew
      />
    );
    const classes = NEW_PRODUCT.exec(markup)?.[1]?.split(" ");
    expect(classes).toEqual(expect.arrayContaining(CREATE_BUTTON));
  });

  it.each([true, false])(
    "draws the title line in the width of the list, with the action (%s) or without it",
    (showNew) => {
      const markup = renderToStaticMarkup(
        <ProductsHeader
          buttonRef={createRef()}
          importButtonRef={createRef()}
          isOffline={false}
          onImport={noop}
          onNew={noop}
          showNew={showNew}
        />
      );
      const line = TITLE_LINE.exec(markup);
      expect(line?.[1]?.split(" ")).toContain(REGISTRY_LIST_WIDTH);
    }
  );
});

describe("importedNotice (T446-1)", () => {
  it("says how many products the import brought, as Produtos announces it", () => {
    expect(importedNotice(12)).toBe("12 produtos importados.");
    expect(importedNotice(1)).toBe("1 produto importado.");
    expect(importedNotice(0)).toBe("Nenhum produto importado.");
  });
});

describe("editNotice", () => {
  const shirt = { name: "Camiseta" } as ProductReadModel;
  const price = { saves: ["Salvar preço"], tab: "variantes" } as const;

  it("com os dados mudados e nada pendente, diz só que o produto foi atualizado", () => {
    expect(editNotice(shirt, true, [])).toBe("Produto “Camiseta” atualizado.");
  });

  it("com nada mudado e nada pendente, diz Nada mudou.", () => {
    expect(editNotice(shirt, false, [])).toBe("Nada mudou.");
  });

  it("só a variante mudou: diz qual botão da aba salva e não diz Nada mudou.", () => {
    expect(editNotice(shirt, false, [price])).toBe(
      "Falta tocar em Salvar preço na aba Variantes."
    );
  });

  it("só os dados mudaram e a variante ficou pendente: diz o que foi salvo e o botão que falta", () => {
    expect(editNotice(shirt, true, [price])).toBe(
      "Produto “Camiseta” atualizado. Falta tocar em Salvar preço na aba Variantes."
    );
  });

  it("preço e SKU pendentes: os dois botões", () => {
    expect(
      editNotice(shirt, false, [
        { saves: ["Salvar preço", "Salvar SKU"], tab: "variantes" },
      ])
    ).toBe("Falta tocar em Salvar preço e Salvar SKU na aba Variantes.");
  });

  it("variantes e imagens pendentes, na ordem das abas e não na ordem em que chegaram", () => {
    expect(
      editNotice(shirt, false, [
        { saves: ["Enviar imagem"], tab: "imagens" },
        { saves: ["Salvar variantes"], tab: "variantes" },
      ])
    ).toBe(
      "Falta tocar em Salvar variantes na aba Variantes e em Enviar imagem na aba Imagens."
    );
  });

  it("aba pendente sem o nome do botão: manda ao botão de salvar da aba", () => {
    expect(editNotice(shirt, false, [{ saves: [], tab: "variantes" }])).toBe(
      "Falta tocar no botão de salvar da aba Variantes."
    );
  });
});
