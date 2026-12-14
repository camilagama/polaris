import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { serviceWorkerPlugin, withPageBuild } from "./service-worker-plugin";

const EMPTY_TAG = '<meta name="polaris-build" content="">';
const NO_META = /polaris-build/;
const WORKER_ID = /^const POLARIS_BUILD=\{"id":"([0-9a-f]{12})"/;
const ANY_WORKER_ID = /"id":"([0-9a-f]{12})"/;
const PAGE_ID = /content="([0-9a-f]{12})"/;
const PAGE_PUBLISHED = /data-published-at="(\d+)"/;
const SOURCE = fileURLToPath(new URL("../src/pwa/sw.ts", import.meta.url));

describe("withPageBuild: a meta do index.html com o id do build", () => {
  const html = `<head>${EMPTY_TAG}<title>x</title></head>`;

  it("escreve o id e a hora de publicação", () => {
    expect(
      withPageBuild(html, {
        id: "5eb3afbc34eb",
        publishedAt: 1_797_220_818_000,
      })
    ).toBe(
      '<head><meta name="polaris-build" content="5eb3afbc34eb" data-published-at="1797220818000"><title>x</title></head>'
    );
  });

  it("sem hora de publicação, só o id", () => {
    expect(withPageBuild(html, { id: "5eb3afbc34eb", publishedAt: null })).toBe(
      '<head><meta name="polaris-build" content="5eb3afbc34eb"><title>x</title></head>'
    );
  });

  it("aceita a meta com os atributos em outra ordem", () => {
    expect(
      withPageBuild('<meta content="" name="polaris-build">', { id: "abc" })
    ).toBe('<meta name="polaris-build" content="abc">');
  });

  it("reprova o build quando o index.html não tem a meta", () => {
    expect(() => withPageBuild("<head></head>", { id: "abc" })).toThrow(
      NO_META
    );
  });
});

describe("serviceWorkerPlugin: a página e o worker dizem o mesmo build", () => {
  const made: string[] = [];
  afterEach(() => {
    vi.unstubAllEnvs();
    for (const dir of made.splice(0)) {
      rmSync(dir, { force: true, recursive: true });
    }
  });

  async function build(shell: string, publishedAt = "1797220818000") {
    const dir = mkdtempSync(join(tmpdir(), "polaris-sw-"));
    made.push(dir);
    mkdirSync(join(dir, "assets"));
    writeFileSync(join(dir, "index.html"), shell);
    writeFileSync(join(dir, "assets", "app-1a2b3c.js"), "export {};");
    const plugin = serviceWorkerPlugin({ source: SOURCE });
    const write = plugin.writeBundle as (
      this: unknown,
      output: { dir: string }
    ) => Promise<void>;
    vi.stubEnv("POLARIS_BUILD_TIME", publishedAt);
    await write.call({ environment: { name: "client" } }, { dir });
    return {
      html: readFileSync(join(dir, "index.html"), "utf8"),
      worker: readFileSync(join(dir, "sw.js"), "utf8"),
    };
  }
  const idIn = (text: string, pattern: RegExp) => pattern.exec(text)?.[1];

  it("a meta do index.html traz o id e a hora do manifesto do sw.js", async () => {
    const { html, worker } = await build(`<head>${EMPTY_TAG}</head>`);
    const workerId = idIn(worker, WORKER_ID);
    expect(workerId).toBeDefined();
    expect(idIn(html, PAGE_ID)).toBe(workerId);
    expect(idIn(html, PAGE_PUBLISHED)).toBe("1797220818000");
    expect(worker).toContain('"publishedAt":1797220818000');
  });

  it("o id não depende do valor da meta: outra hora de publicação muda a meta e o manifesto, não o id", async () => {
    const first = await build(`<head>${EMPTY_TAG}</head>`, "1797220818000");
    const second = await build(`<head>${EMPTY_TAG}</head>`, "1797224418000");
    expect(idIn(second.html, PAGE_PUBLISHED)).toBe("1797224418000");
    expect(idIn(second.html, PAGE_PUBLISHED)).not.toBe(
      idIn(first.html, PAGE_PUBLISHED)
    );
    expect(idIn(second.worker, ANY_WORKER_ID)).toBe(
      idIn(first.worker, ANY_WORKER_ID)
    );
    expect(idIn(second.html, PAGE_ID)).toBe(idIn(first.html, PAGE_ID));
  });
});
