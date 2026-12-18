import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const connection = vi.hoisted(() => ({ online: true }));

vi.mock("@/lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/browser-connection")>()),
  useConnectionOnline: () => connection.online,
}));

const { ChartFailedNote } = await import("./chart-failed");

const FAILED = "frase com conexão";
const OFFLINE = "frase sem conexão";

function render() {
  return renderToStaticMarkup(
    <ChartFailedNote failedText={FAILED} offlineText={OFFLINE} />
  );
}

describe("ChartFailedNote", () => {
  it("com conexão, diz a frase passada e oferece Tentar novamente", () => {
    connection.online = true;
    const html = render();
    expect(html).toContain(FAILED);
    expect(html).not.toContain(OFFLINE);
    expect(html).toContain("Tentar novamente");
  });

  it("sem conexão, diz a outra frase e não oferece Tentar novamente", () => {
    connection.online = false;
    const html = render();
    expect(html).toContain(OFFLINE);
    expect(html).not.toContain(FAILED);
    expect(html).not.toContain("Tentar novamente");
  });
});
