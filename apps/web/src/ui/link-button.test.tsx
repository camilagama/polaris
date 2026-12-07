// @vitest-environment happy-dom
import { act, createRef } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { cn } from "@/lib/utils";
import { buttonVariants } from "./button";
import { LinkButton } from "./link-button";
import { NEW_TAB_HINT } from "./new-tab-hint";

const classOf = (html: string) =>
  new DOMParser()
    .parseFromString(html, "text/html")
    .body.firstElementChild?.getAttribute("class") ?? undefined;

function mount(node: React.ReactNode) {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  act(() => root.render(node));
  return {
    host,
    unmount: () => act(() => root.unmount()),
  };
}

describe("LinkButton", () => {
  it("is an <a> with the class of the button and the slot of the button", () => {
    const html = renderToStaticMarkup(
      <LinkButton href="/sales">Ir</LinkButton>
    );
    expect(html.startsWith("<a ")).toBe(true);
    expect(classOf(html)).toBe(buttonVariants());
    expect(html).toContain('data-slot="button"');
    expect(html).toContain('href="/sales"');
    expect(html.endsWith(">Ir</a>")).toBe(true);
  });

  it("has the border of the outline Button, without the transparent border of the base", () => {
    const classes = classOf(
      renderToStaticMarkup(
        <LinkButton href="/x" variant="outline">
          Ir
        </LinkButton>
      )
    )?.split(" ");
    expect(classes).toContain("border-border");
    expect(classes).not.toContain("border-transparent");
  });

  it.each([
    ["default", { variant: "default" }],
    ["ghost", { variant: "ghost" }],
    ["outline", { variant: "outline" }],
    ["xl", { size: "xl" }],
    ["xl outline", { size: "xl", variant: "outline" }],
  ] as const)(
    "the %s link has the class of the Button of the same look",
    (_name, look) => {
      const html = renderToStaticMarkup(
        <LinkButton href="/x" {...look}>
          Ir
        </LinkButton>
      );
      expect(classOf(html)).toBe(cn(buttonVariants(look)));
    }
  );

  it.each(["sm", "xs"] as const)(
    "has the gap of the %s size, which wins over the gap of the base",
    (size) => {
      const classes = classOf(
        renderToStaticMarkup(
          <LinkButton href="/x" size={size}>
            Ir
          </LinkButton>
        )
      )?.split(" ");
      expect(classes).toContain("gap-1");
      expect(classes).not.toContain("gap-1.5");
    }
  );

  it("lets the class of the place win over the class of the variant, as in Button", () => {
    const html = renderToStaticMarkup(
      <LinkButton
        className="text-muted-foreground hover:text-foreground"
        href="/x"
        size="icon"
        variant="ghost"
      >
        Ir
      </LinkButton>
    );
    const classes = classOf(html)?.split(" ");
    expect(classes).toContain("text-muted-foreground");
    expect(classes).toContain("hover:text-foreground");
    expect(classes).not.toContain("text-foreground");
  });

  it("puts the class of the place after the class of the button, and nothing else changes", () => {
    const html = renderToStaticMarkup(
      <LinkButton className="grow min-[47.5rem]:w-auto" href="/x">
        Ir
      </LinkButton>
    );
    expect(classOf(html)).toBe(`${buttonVariants()} grow min-[47.5rem]:w-auto`);
  });

  it("passes aria-*, data-* and the other attributes of the <a> through", () => {
    const html = renderToStaticMarkup(
      <LinkButton
        aria-describedby="why"
        data-testid="go"
        href="/x"
        id="go-link"
        title="Ir"
      >
        Ir
      </LinkButton>
    );
    expect(html).toContain('aria-describedby="why"');
    expect(html).toContain('data-testid="go"');
    expect(html).toContain('id="go-link"');
    expect(html).toContain('title="Ir"');
  });

  it("has no target and no rel without `external`, and no hint", () => {
    const html = renderToStaticMarkup(<LinkButton href="/x">Ir</LinkButton>);
    expect(html).not.toContain("target=");
    expect(html).not.toContain("rel=");
    expect(html).not.toContain(NEW_TAB_HINT);
  });

  it("with `external` opens another tab, with noopener noreferrer and the hint after the children", () => {
    const html = renderToStaticMarkup(
      <LinkButton external href="https://example.com/ajuda">
        Ajuda
      </LinkButton>
    );
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(
      html.endsWith(`>Ajuda<span class="sr-only"> (${NEW_TAB_HINT})</span></a>`)
    ).toBe(true);
  });

  it("calls onClick and gives the <a> to the ref", () => {
    const onClick = vi.fn((event: React.MouseEvent) => event.preventDefault());
    const ref = createRef<HTMLAnchorElement>();
    const { host, unmount } = mount(
      <LinkButton href="/x" onClick={onClick} ref={ref}>
        Ir
      </LinkButton>
    );
    const anchor = host.querySelector("a");
    act(() => anchor?.click());
    const given = ref.current;
    unmount();
    expect(given).toBe(anchor);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("refuses variant link, target, rel, style and a missing href in the type", () => {
    const refused = [
      // @ts-expect-error the text link is `TextLink`: `link` is not a variant of this piece
      <LinkButton href="/x" variant="link">
        Ir
      </LinkButton>,
      // @ts-expect-error `external` sets the target
      <LinkButton href="/x" target="_blank">
        Ir
      </LinkButton>,
      // @ts-expect-error `external` sets the rel
      <LinkButton href="/x" rel="noopener">
        Ir
      </LinkButton>,
      // @ts-expect-error a link without an address is not a link
      <LinkButton>Ir</LinkButton>,
      // @ts-expect-error the look of the link is the class of the button, not an inline style
      <LinkButton href="/x" style={{ color: "red" }}>
        Ir
      </LinkButton>,
    ];
    expect(refused).toHaveLength(5);
  });
});
