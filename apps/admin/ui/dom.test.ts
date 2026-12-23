import { describe, expect, it } from "vitest";
import { checkAttribute, checkTag, createDom, labelName } from "./dom";
import { FakeDocument } from "./test-dom";

/**
 * `dom.el` makes only the elements and sets only the attributes the page uses: a
 * handler, a style, a frame's document or an image's source is refused whatever its value, an element that navigates
 * or loads (`meta`, `link`, `iframe`…) is refused by name, and an `href` takes only a path of the Admin's page. The
 * page's policy refuses most of these too; this is the refusal that does not need a browser.
 */

const dom = () => createDom(new FakeDocument() as unknown as Document);

describe("the elements dom.el makes", () => {
  it.each([
    "meta",
    "link",
    "iframe",
    "frame",
    "object",
    "embed",
    "base",
    "script",
    "style",
    "svg",
    "template",
    "META",
  ])("refuses %s", (tag) => {
    expect(() => checkTag(tag)).toThrow();
    expect(() => dom().el(tag as "p")).toThrow();
  });

  it("makes the elements of text, forms and tables", () => {
    for (const tag of [
      "section",
      "table",
      "button",
      "select",
      "bdi",
      "details",
      "summary",
    ] as const) {
      expect(dom().el(tag).tagName).toBe(tag);
    }
  });
});

describe("the attributes dom.el sets", () => {
  it.each([
    ["onclick", "alert(1)"],
    ["ONERROR", "x"],
    ["onfocus", ""],
    ["style", "color: red"],
    ["Style", "x"],
    ["srcdoc", "<script>alert(1)</script>"],
    ["srcset", "/ui/a.png 1x"],
    ["src", "/ui/a.png"],
    ["action", "/"],
    ["formaction", "/"],
    ["xlink:href", "/"],
    ["http-equiv", "refresh"],
    ["content", "0;url=https://elsewhere.example"],
    ["imagesrcset", "/a.png"],
    ["usemap", "#m"],
    ["data-x", "1"],
  ])("refuses %s whatever its value", (name, value) => {
    expect(() => checkAttribute(name, value)).toThrow();
    expect(() => dom().el("span", { [name]: value })).toThrow();
  });

  it.each([
    "https://elsewhere.example/",
    "http://elsewhere.example/",
    "//elsewhere.example/x",
    "/\\elsewhere.example/x",
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "mailto:alguem@exemplo.com",
    "ui/admin.css",
    " /ui/admin.css",
    "/ui/admin .css",
    "/ui/\tadmin.css",
    "/ui/\u0000",
    "/ui/\u0085",
    "/api",
    "/API",
    "/Api/funnel?weeks=26",
    "/aPi?x",
    "/API#x",
    "/api/funnel?weeks=26",
    "/api?x",
    "/api#x",
    "/./api/funnel",
    "/x/../api/funnel",
    "/x/..",
    "/%61pi/funnel",
    "",
  ])("refuses %j as an href: only a path of the Admin's page", (value) => {
    for (const name of ["href", "HREF"]) {
      expect(() => checkAttribute(name, value)).toThrow();
    }
    expect(() => dom().el("a", { href: value })).toThrow();
  });

  it.each([
    "/",
    "/ui/admin-1a2b3c.css",
    "/apis",
    "/api-docs",
    "/cdn-cgi/access/logout",
  ])("takes %s, a path of the Admin's page", (value) => {
    const link = dom().el("a", { href: value }, "Admin");
    expect(link.getAttribute("href")).toBe(value);
  });

  it("sets every attribute of the list as it is, and the text as text", () => {
    const element = dom().el(
      "button",
      {
        "aria-describedby": "dica",
        "data-label": "<b>x</b>",
        title: 'onclick="x"',
        type: "button",
      },
      "<img src=x onerror=alert(1)>"
    );
    expect(element.getAttribute("data-label")).toBe("<b>x</b>");
    expect(element.getAttribute("title")).toBe('onclick="x"');
    expect(element.textContent).toBe("<img src=x onerror=alert(1)>");
  });
});

/**
 * The one image the page shows is made of bytes it already holds: `src` is taken only by an `img`, and only the URL
 * `dom.objectUrl` returned. The Admin's policy (`img-src blob:`) refuses every other source in the browser too.
 */
describe("the image dom.el makes", () => {
  const bytes = () => new Blob(["x"], { type: "image/jpeg" });

  it.each(["span", "a", "button", "input"] as const)(
    "refuses src on %s, even with a URL of dom.objectUrl",
    (tag) => {
      const page = dom();
      const src = page.objectUrl(bytes());
      expect(() => page.el(tag, { src })).toThrow();
      expect(() => checkAttribute("src", src, tag, new Set([src]))).toThrow();
    }
  );

  it("refuses an input of type image with a URL of dom.objectUrl", () => {
    const page = dom();
    const src = page.objectUrl(bytes());
    expect(() => page.el("input", { src, type: "image" })).toThrow();
  });

  it.each([
    "data:image/png;base64,iVBORw0KGgo=",
    "https://elsewhere.example/a.png",
    "//elsewhere.example/a.png",
    "/ui/a.png",
    "/api/entry-art/x/image",
    "javascript:alert(1)",
    "",
    "blob:https://admin.example.invalid/0199a0a0-0000-7000-8000-000000000001",
  ])("refuses %j as the src of an img", (src) => {
    const page = dom();
    page.objectUrl(bytes());
    for (const name of ["src", "SRC"]) {
      expect(() => page.el("img", { [name]: src })).toThrow();
    }
  });

  it("refuses a blob URL the script did not make through this dom.objectUrl", () => {
    const page = dom();
    const elsewhere = URL.createObjectURL(bytes());
    expect(() => page.el("img", { src: elsewhere })).toThrow();
    expect(() => page.el("img", { src: dom().objectUrl(bytes()) })).toThrow();
    URL.revokeObjectURL(elsewhere);
  });

  it.each([
    ["srcset", "/ui/a.png 1x"],
    ["onerror", "alert(1)"],
    ["style", "color: red"],
  ])("refuses %s on an img", (name, value) => {
    expect(() => dom().el("img", { [name]: value })).toThrow();
    expect(() => checkAttribute(name, value, "img")).toThrow();
  });

  it("takes the URL of dom.objectUrl, and refuses it once it is revoked", () => {
    const page = dom();
    const src = page.objectUrl(bytes());
    expect(src.startsWith("blob:")).toBe(true);
    expect(page.el("img", { src }).getAttribute("src")).toBe(src);
    page.revokeObjectUrl(src);
    expect(() => page.el("img", { src })).toThrow();
  });

  it.each([
    ["alt", "Imagem 1"],
    ["width", "64"],
    ["height", "80"],
  ])("sets %s on an img and on nothing else", (name, value) => {
    expect(
      dom()
        .el("img", { [name]: value })
        .getAttribute(name)
    ).toBe(value);
    expect(() => dom().el("span", { [name]: value })).toThrow();
    expect(() => dom().el("input", { [name]: value })).toThrow();
    expect(() => checkAttribute(name, value)).toThrow();
  });
});

describe("a name in an attribute", () => {
  it.each([
    "\u00ad",
    "\u061c",
    "\u200b",
    "\u200f",
    "\u202e",
    "\u2060",
    "\u2064",
    "\u2066",
    "\u2069",
    "\ufeff",
    "\u0007",
    "\u009b",
  ])("shows the invisible character %j as one that is seen", (character) => {
    expect(labelName(`Loja${character}Ana`)).toBe("Loja\uFFFDAna");
  });
});
