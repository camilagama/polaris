import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TabPanelScope } from "../app-shell/screen-title";
import { ChangePasswordForm } from "./change-password-page";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const REGION =
  /role="region"[^>]*aria-labelledby="([^"]+)"|aria-labelledby="([^"]+)"[^>]*role="region"/u;

const BLOCK_HEADING = /<h[1-6][^>]*>Senha<\/h[1-6]>/u;

describe("o bloco Nova senha da aba Senha", () => {
  it("é uma região nomeada pelo título, com os dois campos e os dois botões dentro", () => {
    const html = renderToStaticMarkup(<ChangePasswordForm />);
    const labelled = REGION.exec(html)?.slice(1).find(Boolean);
    expect(labelled).toBeDefined();
    expect(html).toContain('data-slot="card-frame"');
    expect(html).toContain("Nova senha");
    expect(html).toContain('name="current-password"');
    expect(html).toContain('name="new-password"');
    expect(html).toContain("Trocar senha");
    expect(html).toContain("Cancelar");
  });

  it("o bloco não traz o cabeçalho Senha, nem na página sozinha nem dentro da aba", () => {
    const alone = renderToStaticMarkup(<ChangePasswordForm />);
    expect(alone).not.toMatch(BLOCK_HEADING);
    const inTab = renderToStaticMarkup(
      <TabPanelScope>
        <ChangePasswordForm />
      </TabPanelScope>
    );
    expect(inTab).not.toMatch(BLOCK_HEADING);
  });
});
