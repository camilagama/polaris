import { readFileSync } from "node:fs";
import { createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ResultNotice } from "@/ui/result-notice";
import { REGISTRY_LIST_WIDTH } from "./screen-parts";

const REGION = /<div[^>]*role="group"[^>]*>/;
const NOTICE_ELEMENT = /<ResultNotice\b[\s\S]*?\/>/g;
const WIDTH_PROP = "className={REGISTRY_LIST_WIDTH}";

const SCREENS = [
  "../customers/customers-page.tsx",
  "./products-page.tsx",
  "./categories-page.tsx",
] as const;

const noticesOf = (source: string) => source.match(NOTICE_ELEMENT) ?? [];
const withoutWidth = (source: string) =>
  noticesOf(source).filter((element) => !element.includes(WIDTH_PROP));

const regionOf = (className?: string) =>
  REGION.exec(
    renderToStaticMarkup(
      <ResultNotice
        className={className}
        notice="Salvo."
        regionRef={createRef()}
      />
    )
  )?.[0] ?? "";

describe("o aviso das listas de cadastro acompanha a moldura da lista", () => {
  it("soma a classe recebida à região e sem ela não muda nada", () => {
    expect(regionOf(REGISTRY_LIST_WIDTH)).toContain(
      `focus-ring grid gap-2 rounded-lg ${REGISTRY_LIST_WIDTH}`
    );
    expect(regionOf()).toContain('class="focus-ring grid gap-2 rounded-lg"');
  });

  for (const screen of SCREENS) {
    it(`${screen} passa a largura da lista ao aviso, sem embrulhá-lo`, () => {
      const source = readFileSync(new URL(screen, import.meta.url), "utf8");
      expect(noticesOf(source).length).toBeGreaterThan(0);
      expect(withoutWidth(source)).toEqual([]);
    });
  }

  it("reprova o aviso que perdeu a classe (caso de controle)", () => {
    const lost = "<ResultNotice error={error} regionRef={ref} />";
    const kept = `<ResultNotice ${WIDTH_PROP} error={error} regionRef={ref} />`;
    expect(withoutWidth(lost)).toEqual([lost]);
    expect(withoutWidth(kept)).toEqual([]);
  });
});
