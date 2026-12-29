import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import rootConfig from "../vitest.config.ts";
import { globToRegExp } from "./check-protegidos.ts";

const SOURCE = fileURLToPath(new URL("../apps/web/src/", import.meta.url));
const SPECIFIER =
  /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'](@base-ui\/react(?:\/[\w./-]+)?)["']/g;
const MODULE = /\.tsx?$/;
const TEST = /\.test\.tsx?$/;
const WORKERD_TEST = /\.workerd(-db)?\.test\.ts$/;

const specifiersOf = (source) =>
  [...source.matchAll(SPECIFIER)].map((match) => match[1]);

function imported() {
  const found = new Set();
  for (const file of readdirSync(SOURCE, { recursive: true })) {
    if (MODULE.test(file)) {
      for (const name of specifiersOf(
        readFileSync(join(SOURCE, file), "utf8")
      )) {
        found.add(name);
      }
    }
  }
  return [...found].sort();
}

function prebundleProblems(used, listed) {
  return [
    ...used
      .filter((name) => !listed.includes(name))
      .map(
        (name) =>
          `ponha "${name}" em deps.optimizer.client.include do projeto web (vitest.config.ts): apps/web/src o importa`
      ),
    ...listed
      .filter((name) => !used.includes(name))
      .map(
        (name) =>
          `tire "${name}" de deps.optimizer.client.include do projeto web (vitest.config.ts): nada em apps/web/src o importa`
      ),
  ];
}

describe("pacote do @base-ui/react nos testes de tela", () => {
  it("lista no include exatamente o que apps/web/src importa", () => {
    const web = rootConfig.test.projects.find(
      (project) => project.test?.name === "web"
    );
    const used = imported();
    expect(used.length).toBeGreaterThan(0);
    expect(
      prebundleProblems(used, web.test.deps.optimizer.client.include)
    ).toEqual([]);
  });

  it("roda no projeto web os testes de apps/web/src, que o node deixa", () => {
    const [node, web] = rootConfig.test.projects;
    expect(web.root).toBe("apps/web");
    expect(web.test.include).toEqual(["src/**/*.test.{ts,tsx}"]);
    expect(node.test.exclude).toEqual([...web.test.exclude, "apps/web/src/**"]);
    expect(web.test.deps.optimizer.client).toMatchObject({
      enabled: true,
      exclude: ["react", "react-dom"],
    });
  });

  // The `web` globs count from apps/web and `protegidos:check` reads them from the repository root, so it cannot see
  // one that drops a screen test.
  it("o exclude do projeto web não tira nenhum teste de apps/web/src", () => {
    const web = rootConfig.test.projects.find(
      (project) => project.test?.name === "web"
    );
    const tests = readdirSync(SOURCE, { recursive: true }).filter(
      (file) => TEST.test(file) && !WORKERD_TEST.test(file)
    );
    expect(tests.length).toBeGreaterThan(0);
    const skip = web.test.exclude.map(globToRegExp);
    expect(
      tests.filter((file) => skip.some((re) => re.test(`src/${file}`)))
    ).toEqual([]);
  });

  it("diz o que pôr e o que tirar", () => {
    expect(
      prebundleProblems(["@base-ui/react/a"], ["@base-ui/react/b"])
    ).toEqual([
      expect.stringContaining('ponha "@base-ui/react/a"'),
      expect.stringContaining('tire "@base-ui/react/b"'),
    ]);
  });

  it("enxerga import estático, dinâmico, de efeito e reexportação", () => {
    const source = [
      'import { A } from "@base-ui/react/a";',
      "const b = await import('@base-ui/react/b');",
      'import "@base-ui/react/c";',
      'export * from "@base-ui/react/d";',
      'import { E } from "@base-ui/react";',
      'const text = "@base-ui/react/not-an-import";',
    ].join("\n");
    expect(specifiersOf(source)).toEqual([
      "@base-ui/react/a",
      "@base-ui/react/b",
      "@base-ui/react/c",
      "@base-ui/react/d",
      "@base-ui/react",
    ]);
  });
});
