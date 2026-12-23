import { readFileSync } from "node:fs";
import { PLATFORM_CAPABILITIES } from "@polaris/domain/admin/platform-capabilities";
import { expect, it } from "vitest";
import { createAdminPage } from "./page";

/**
 * The rules for a very large default text are asked of a container named `header`: without one on the header itself
 * they match nothing, and only a browser at that text size would show it.
 */

const sheet = readFileSync(
  new URL("../../ui/admin.css", import.meta.url),
  "utf8"
);

const APP_HEADER = /<header\b[^>]*\sdata-app-header=""[^>]*>/;
const CLASSES = /\sclass="([^"]*)"/;
const CONTAINER_CLASS = /\.\\@container\\\/header \{([^}]*)\}/;

it("makes the header of the page the container its large-text rules ask for", async () => {
  const page = await createAdminPage({ css: sheet, js: "" })();
  const html = page.render({
    capabilities: PLATFORM_CAPABILITIES,
    environment: "staging",
    forbidden: false,
    id: null,
    listState: "abertos",
    screen: "inicio",
    store: null,
  });
  const header = APP_HEADER.exec(html)?.[0] ?? "";

  expect(CLASSES.exec(header)?.[1]?.split(" ")).toContain("@container/header");
  expect(
    CONTAINER_CLASS.exec(sheet)?.[1]
      ?.split(";")
      .map((line) => line.trim())
  ).toEqual(
    expect.arrayContaining([
      "container-type: inline-size",
      "container-name: header",
    ])
  );
});
