import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The platform bucket (ADR 0108) is bound to the web Worker for one read: the public entry-art route gets the manifest
 * and the pictures. R2 has no read-only binding, so the Worker could `put`, `delete` or `list` if any code asked; this
 * keeps every mention of `PLATFORM_ASSETS` in the files below, and in the route module every use a `get`. The type of
 * the binding declares `get` and nothing else. Another use asks for a new ADR first.
 */

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SELF = "src/server/platform-assets-boundary.test.ts";
const ROUTE = "src/server/routes/entry-art.ts";
const ENVIRONMENT = "src/server/environment.ts";
/** The only files of apps/web that may name the binding: the route, its tests, the type, the config and this test. */
const ALLOWED_FILES = [
  ENVIRONMENT,
  ROUTE,
  "src/server/routes/entry-art-edges.test.ts",
  "src/server/routes/entry-art.test.ts",
  SELF,
  "wrangler.jsonc",
];
const SKIPPED_DIRECTORIES = new Set([
  ".turbo",
  ".wrangler",
  "dist",
  "dist-e2e",
  "generated",
  "node_modules",
  "playwright-report",
  "test-results",
]);
const TEXT_FILE = /\.(?:c|m)?(?:j|t)sx?$|\.jsonc?$|\.toml$/;
const BINDING = /PLATFORM_ASSETS/g;
/** The one shape a use may take in the route module: the binding of the request's env, read with `get`. */
const GET_USE = /\.PLATFORM_ASSETS\?\.get\(/y;
const BINDING_TYPE = /export interface PlatformAssetsBinding \{([^}]*)\}/;
const TYPE_MEMBER = /^\s*(\w+)\??\s*[:(]/gm;

function walk(directory: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (SKIPPED_DIRECTORIES.has(entry.name)) {
      continue;
    }
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      found.push(...walk(path));
    } else if (TEXT_FILE.test(entry.name)) {
      found.push(path);
    }
  }
  return found;
}

interface SourceFile {
  path: string;
  text: string;
}

const scanned: SourceFile[] = walk(webRoot).map((path) => ({
  path: relative(webRoot, path),
  text: readFileSync(path, "utf8"),
}));

/** The files outside the allowed list that name the binding. */
function namingOutside(files: readonly SourceFile[]): string[] {
  return files
    .filter(
      (file) =>
        !ALLOWED_FILES.includes(file.path) &&
        file.text.includes("PLATFORM_ASSETS")
    )
    .map((file) => file.path)
    .sort();
}

/** Each mention of the binding in the route that is not `.PLATFORM_ASSETS?.get(`, by line. */
function usesOtherThanGet(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(BINDING)) {
    GET_USE.lastIndex = Math.max(match.index - 1, 0);
    if (!GET_USE.test(text)) {
      const line = text.slice(0, match.index).split("\n").length;
      found.push(`line ${line}`);
    }
  }
  return found;
}

/** The members the binding's type declares, in the interface `PlatformAssetsBinding` of the environment. */
function declaredMembers(text: string): string[] | null {
  const block = BINDING_TYPE.exec(text);
  if (block === null) {
    return null;
  }
  return [...(block[1] ?? "").matchAll(TYPE_MEMBER)].map(
    ([, name]) => name ?? ""
  );
}

function sourceOf(path: string): string {
  return scanned.find((file) => file.path === path)?.text ?? "";
}

describe("PLATFORM_ASSETS in apps/web: the public entry-art route reads it, and only with get", () => {
  it("walks apps/web (the scan is not vacuous) and skips builds and dependencies", () => {
    const paths = scanned.map((file) => file.path);
    expect(paths).toContain(ROUTE);
    expect(paths).toContain("worker/index.ts");
    expect(paths).toContain("src/sign-in/entry-ui.tsx");
    expect(paths.filter((path) => path.includes("node_modules"))).toEqual([]);
  });

  it("is named by no file outside the route, its test, the type and the config", () => {
    expect(
      namingOutside(scanned),
      "the platform bucket is read by /api/public/entry-art only (ADR 0108): another use asks for a new ADR"
    ).toEqual([]);
  });

  it("is used in the route only as .PLATFORM_ASSETS?.get(", () => {
    const route = sourceOf(ROUTE);
    expect(route.match(BINDING)?.length ?? 0).toBeGreaterThan(0);
    expect(usesOtherThanGet(route)).toEqual([]);
  });

  it("has a type with get and nothing else", () => {
    expect(declaredMembers(sourceOf(ENVIRONMENT))).toEqual(["get"]);
  });

  it.each([
    ["a put", "await env.PLATFORM_ASSETS.put(key, bytes);"],
    ["a delete", "await context.env.PLATFORM_ASSETS?.delete(key);"],
    ["a list", "context.env.PLATFORM_ASSETS?.list({ prefix })"],
    [
      "an alias",
      "const bucket = context.env.PLATFORM_ASSETS;\nbucket.put(k, v);",
    ],
    ["a destructuring", "const { PLATFORM_ASSETS } = context.env;"],
    ["an index by name", 'context.env["PLATFORM_ASSETS"].get(key)'],
    [
      "a get without the optional chain",
      "context.env.PLATFORM_ASSETS.get(key)",
    ],
  ])("refuses %s in the route", (_name, code) => {
    expect(usesOtherThanGet(`const x = 1;\n${code}\n`)).not.toEqual([]);
  });

  it("accepts the get of the route", () => {
    expect(
      usesOtherThanGet("const o = await context.env.PLATFORM_ASSETS?.get(key);")
    ).toEqual([]);
  });

  it("refuses a file outside the list that names the binding, a comment included", () => {
    expect(
      namingOutside([
        {
          path: "src/server/routes/media.ts",
          text: "env.PLATFORM_ASSETS?.get(k)",
        },
        { path: "worker/index.ts", text: "// PLATFORM_ASSETS is not ours" },
        { path: "src/server/app.ts", text: "nothing here" },
      ])
    ).toEqual(["src/server/routes/media.ts", "worker/index.ts"]);
  });

  it("refuses a type that grows another member", () => {
    expect(
      declaredMembers(
        "export interface PlatformAssetsBinding {\n  get: (key: string) => Promise<X>;\n  put: (key: string) => Promise<void>;\n}"
      )
    ).toEqual(["get", "put"]);
    expect(declaredMembers("interface Other {}")).toBeNull();
  });
});
