import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { build } from "vite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildId,
  precacheList,
  serviceWorkerPlugin,
} from "./service-worker-plugin";

const MANIFEST_LINE = /^const POLARIS_BUILD=(\{.*\});$/m;
const HASHED_ASSET = /^\/assets\/.+\.js$/;
/** A worker with an export, as `src/pwa/sw.ts` has: it only runs as a classic script once compiled to one. */
const SOURCE = `export const NAME: string = "polaris";
self.addEventListener("install", () => undefined);`;

let root = "";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "polaris-worker-"));
  // inherited from a hook or a shell, they would point the test's git at another repository
  for (const name of ["GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_WORK_TREE"]) {
    vi.stubEnv(name, undefined);
  }
  writeFileSync(join(root, "index.html"), "<!doctype html><head></head>");
  writeFileSync(join(root, "main.js"), "console.log(1);");
  writeFileSync(join(root, "sw.ts"), SOURCE);
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { force: true, recursive: true });
});

/** A real build of a shell with one hashed asset, and what it wrote as the worker. */
async function builtWorker() {
  writeFileSync(
    join(root, "index.html"),
    '<!doctype html><head></head><script type="module" src="/main.js"></script>'
  );
  await build({
    configFile: false,
    logLevel: "silent",
    plugins: [serviceWorkerPlugin({ source: join(root, "sw.ts") })],
    root,
  });
  const worker = readFileSync(join(root, "dist", "sw.js"), "utf8");
  return {
    manifest: JSON.parse(MANIFEST_LINE.exec(worker)?.[1] ?? "null"),
    worker,
  };
}

describe("the sw.js of a real build", () => {
  it("runs as a classic script and listens for what its source listens for", async () => {
    const { worker } = await builtWorker();
    const events: string[] = [];

    runInNewContext(worker, {
      self: { addEventListener: (name: string) => events.push(name) },
    });

    expect(events).toEqual(["install"]);
  }, 30_000);

  it("precaches the hashed files under assets/", async () => {
    const { manifest } = await builtWorker();

    expect(manifest.precache).toContainEqual(
      expect.stringMatching(HASHED_ASSET)
    );
  }, 30_000);

  it("is urgent only when the build asks for it", async () => {
    vi.stubEnv("POLARIS_SWAP_URGENT", "");
    expect((await builtWorker()).manifest.urgent).toBe(false);

    vi.stubEnv("POLARIS_SWAP_URGENT", "1");
    expect((await builtWorker()).manifest.urgent).toBe(true);
  }, 30_000);

  it("changes its worker id when only the code of the worker changes", async () => {
    const first = (await builtWorker()).manifest;
    writeFileSync(
      join(root, "sw.ts"),
      `${SOURCE}\nself.addEventListener("fetch", () => undefined);`
    );
    const second = (await builtWorker()).manifest;

    expect(second.id).toBe(first.id);
    expect(second.workerId).not.toBe(first.workerId);
  }, 30_000);
});

describe("the time of publication of a build with no POLARIS_BUILD_TIME", () => {
  const git = (env: Record<string, string>, ...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Teste",
        "-c",
        "user.email=teste@example.com",
        "-c",
        "commit.gpgsign=false",
        "-c",
        "core.hooksPath=/dev/null",
        ...args,
      ],
      { cwd: root, env: { ...process.env, ...env } }
    );

  it("is the time the commit was made, not the time it was first written", async () => {
    vi.stubEnv("POLARIS_BUILD_TIME", "");
    vi.stubEnv("GIT_DIR", join(root, ".git"));
    git({}, "init", "--quiet");
    git(
      {
        GIT_AUTHOR_DATE: "1790000000 +0000",
        GIT_COMMITTER_DATE: "1792504800 +0000",
      },
      "commit",
      "--quiet",
      "--allow-empty",
      "--message=um"
    );

    expect((await builtWorker()).manifest.publishedAt).toBe(1_792_504_800_000);
  }, 30_000);

  it("is unknown where there is no repository", async () => {
    vi.stubEnv("POLARIS_BUILD_TIME", "");
    vi.stubEnv("GIT_DIR", join(root, "nada"));

    expect((await builtWorker()).manifest.publishedAt).toBeNull();
  }, 30_000);
});

describe("the files of the output that the shell is made of", () => {
  it("leaves out _redirects, a file of the host that it does not serve", () => {
    expect(precacheList({ files: ["_redirects", "a.css"] })).toEqual([
      "/",
      "/a.css",
    ]);
  });

  it("gets another id when a public file with no hash in its name changes", () => {
    const idWith = (content: string) =>
      buildId(["manifest.webmanifest"], () => Buffer.from(content));

    expect(idWith("um")).not.toBe(idWith("dois"));
  });
});
