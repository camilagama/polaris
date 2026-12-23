import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Plugin } from "vite";
import { describe, expect, it, vi } from "vitest";
import { legalBuildGuardPlugin } from "./legal-build-guard-plugin";
import { checkLegalDocuments } from "./legal-guard";

// The real texts always give several problems at once, so one problem alone only comes from a stand-in check.
vi.mock("./legal-guard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./legal-guard")>()),
  checkLegalDocuments: vi.fn(),
}));

type Hooks = Plugin & {
  buildStart: (this: {
    error: (message: string) => void;
    warn: (message: string) => void;
  }) => void;
  configResolved: (config: { command: string }) => void;
  load: (id: string) => string | null;
};

function building(): Hooks {
  const plugin = legalBuildGuardPlugin({}) as Hooks;
  plugin.configResolved({ command: "build" });
  return plugin;
}

describe("the legal check of the build", () => {
  it("stops the build when it finds a single problem", () => {
    vi.mocked(checkLegalDocuments).mockReturnValue({
      errors: ["um problema só"],
      warnings: [],
    });
    const error = vi.fn<(message: string) => void>();

    building().buildStart.call({ error, warn: vi.fn() });

    expect(error).toHaveBeenCalledExactlyOnceWith("um problema só");
  });
});

describe("the text of a version with two digits", () => {
  it("is filled like the text of any other version", () => {
    const root = mkdtempSync(join(tmpdir(), "polaris-legal-"));
    try {
      const folder = join(root, "legal", "content", "termos");
      mkdirSync(folder, { recursive: true });
      const file = join(folder, "v10.md");
      writeFileSync(file, "Fale com {{CONTATO_EMAIL}}.\n");
      vi.stubEnv("CLOUDFLARE_ENV", "staging");

      expect(building().load(`${file}?raw`)).toBe(
        'export default "Fale com contato-exemplo@example.com.\\n";'
      );
    } finally {
      vi.unstubAllEnvs();
      rmSync(root, { force: true, recursive: true });
    }
  });
});
