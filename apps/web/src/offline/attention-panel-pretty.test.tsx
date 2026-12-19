import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AttentionItem, AttentionSummary } from "./attention";

vi.mock("@/lib/hidden-values", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hidden-values")>()),
  useHiddenValues: () => [false, () => undefined],
}));

const { AttentionPanel, refusedText } = await import("./attention-panel");

const CLASS_ATTRIBUTE = /class="([^"]*)"/;
const none = () => undefined;
const DETAIL = "O estoque do Polaris não cobre esta venda.";
const item: AttentionItem = {
  actions: ["resubmit", "discard"],
  blocksQueue: true,
  cause: "insufficient_stock",
  code: "insufficient_stock",
  commandId: "0199c2d0-0000-7000-8000-000000000101",
  detail: DETAIL,
  kind: "sale",
  redone: false,
  title: "Venda de 2 itens",
};
const summary: AttentionSummary = { items: [item], waitingBehind: 3 };

function render(): string {
  return renderToStaticMarkup(
    <AttentionPanel
      onDiscard={none}
      onResubmit={none}
      onSignInAgain={none}
      summary={summary}
    />
  );
}

function classesOf(html: string, tag: string, text: string): string[] {
  const found = [
    ...html.matchAll(new RegExp(`<${tag}([^>]*)>([^<]*)</${tag}>`, "g")),
  ].find((match) => match[2] === text);
  expect(found, `<${tag}> com o texto "${text}"`).toBeDefined();
  const classes = CLASS_ATTRIBUTE.exec(found?.[1] ?? "");
  return (classes?.[1] ?? "").split(" ");
}

describe("attention panel text balance", () => {
  it("the explanation paragraph of the card avoids a lone last word", () => {
    expect(classesOf(render(), "p", DETAIL)).toContain("text-pretty");
  });

  it("the strip text avoids a lone last word and keeps the exact refusedText", () => {
    const classes = classesOf(render(), "span", refusedText(summary));
    expect(classes).toContain("text-pretty");
    expect(classes).toContain("block");
  });
});
