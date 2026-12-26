import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { RuntimeContext } from "../offline/runtime/runtime-context";
import { OrganizationSetup } from "./organization-setup";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const noop = () => undefined;

describe("the support line of the first access", () => {
  // no screen or procedure renames a store, so the card must not promise it
  it("asks for a name without saying it can be changed later", () => {
    const html = renderToStaticMarkup(
      <RuntimeContext.Provider value={null}>
        <OrganizationSetup onOpened={noop} />
      </RuntimeContext.Provider>
    );
    expect(html).toContain(">Dê um nome à sua loja.<");
    expect(html).not.toContain("mudar depois");
  });
});
