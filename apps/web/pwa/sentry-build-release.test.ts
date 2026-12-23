import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  appShellHeadersPlugin,
  clientErrorsBuildDefine,
  sentryBuildSettings,
} from "./sentry-build";
import { serviceWorkerPlugin } from "./service-worker-plugin";

/** Made-up values: the key is invented and the project does not exist. */
const env = {
  VITE_SENTRY_DSN: "https://chavefalsa@o1.ingest.sentry.io/1",
  VITE_SENTRY_ENVIRONMENT: "staging",
};
const INGEST = "https://o1.ingest.sentry.io";
const CI_SHA = "9b3d37ed5c223fba78109e32e9196bb294b35358";
const RELEASE_KEY = "import.meta.env.VITE_SENTRY_RELEASE";
const BUILD_ID = /"id":"([0-9a-f]{12})"/;

let root = "";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "polaris-release-"));
  // inherited from a hook or a shell, they would point the test's git at another repository
  for (const name of ["GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_WORK_TREE"]) {
    vi.stubEnv(name, undefined);
  }
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { force: true, recursive: true });
});

/** A repository of its own with one commit, which the `git` of the build then reads. */
function commitInTemporaryRepository(): string {
  vi.stubEnv("GIT_DIR", join(root, ".git"));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" });
  git("init", "--quiet");
  git(
    "-c",
    "user.name=Teste",
    "-c",
    "user.email=teste@example.com",
    "-c",
    "commit.gpgsign=false",
    "-c",
    "core.hooksPath=/dev/null",
    "commit",
    "--quiet",
    "--allow-empty",
    "--message=um"
  );
  return git("rev-parse", "HEAD").trim();
}

describe("the release of a build outside the CI", () => {
  it("is the whole SHA of the commit of the working tree, with no line break", () => {
    const head = commitInTemporaryRepository();

    expect(sentryBuildSettings(env, {}).define).toEqual({
      [RELEASE_KEY]: JSON.stringify(head),
    });
  });

  it("is absent where there is no repository", () => {
    vi.stubEnv("GIT_DIR", join(root, "nada"));

    expect(sentryBuildSettings(env, {}).define).toEqual({});
    expect(
      clientErrorsBuildDefine({ VITE_CLIENT_ERRORS_ENABLED: "true" }, {})
    ).toEqual({});
  });
});

describe("the release of a build of the CI", () => {
  it("is the SHA of the run when the caller passes no process environment", () => {
    vi.stubEnv("GITHUB_SHA", CI_SHA);

    expect(sentryBuildSettings(env).define).toEqual({
      [RELEASE_KEY]: JSON.stringify(CI_SHA),
    });
    expect(
      clientErrorsBuildDefine({ VITE_CLIENT_ERRORS_ENABLED: "true" })
    ).toEqual({
      "import.meta.env.VITE_RELEASE": JSON.stringify(CI_SHA.slice(0, 12)),
    });
  });

  it.each(["", "   "])(
    "is the SHA of the run when VITE_SENTRY_RELEASE is %j",
    (VITE_SENTRY_RELEASE) => {
      expect(
        sentryBuildSettings(
          { ...env, VITE_SENTRY_RELEASE },
          { GITHUB_SHA: CI_SHA }
        ).define
      ).toEqual({ [RELEASE_KEY]: JSON.stringify(CI_SHA) });
    }
  );
});

describe("a real build of the shell with an ingest origin", () => {
  async function buildShell(connectSources: string[], outDir: string) {
    await build({
      build: { outDir },
      configFile: false,
      logLevel: "silent",
      // the worker's plugin comes first on purpose: the headers must be rewritten before it reads them
      plugins: [
        serviceWorkerPlugin({ source: join(root, "sw.ts") }),
        appShellHeadersPlugin(connectSources),
      ],
      root,
    });
    const read = (file: string) =>
      readFileSync(join(root, outDir, file), "utf8");
    return {
      headers: read("_headers"),
      id: BUILD_ID.exec(read("sw.js"))?.[1],
    };
  }

  it("opens the origin in _headers and gives the worker another build id", async () => {
    writeFileSync(join(root, "index.html"), "<!doctype html><head></head>");
    writeFileSync(join(root, "sw.ts"), "self.skipWaiting();");
    mkdirSync(join(root, "public"));
    copyFileSync(
      fileURLToPath(new URL("../public/_headers", import.meta.url)),
      join(root, "public", "_headers")
    );
    vi.stubEnv("POLARIS_BUILD_TIME", "1797220818000");

    const without = await buildShell([], "sem");
    const withOrigin = await buildShell([INGEST], "com");

    expect(without.headers).not.toContain(INGEST);
    expect(withOrigin.headers).toContain(INGEST);
    expect(without.id).toBeDefined();
    expect(withOrigin.id).not.toBe(without.id);
  }, 30_000);
});
