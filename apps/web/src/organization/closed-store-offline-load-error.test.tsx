import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  type ClosedStore,
  focusTitleAfterRetry,
  PANEL_LOAD_FAILED_TEXT,
  PANEL_OFFLINE_TEXT,
  type PanelLoad,
  panelLoadFailedText,
} from "./closed-store-model";
import { PanelBody } from "./closed-store-page";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const OFFLINE_FAILED_TEXT = "Não foi possível carregar os dados da loja.";
const ALERT_INSIDE = /<div[^>]*role="alert"[^>]*>(?<inside>.*?)<\/div><\/div>/;
const noop = () => undefined;

const errorBody = (online: boolean) =>
  renderToStaticMarkup(
    <PanelBody
      justClosed={false}
      load={{ status: "error" }}
      online={online}
      onRefresh={noop}
      reading={false}
    />
  );

const alertText = (html: string) =>
  (html.match(ALERT_INSIDE)?.groups?.inside ?? "").replace(/<[^>]+>/g, " ");

describe("the read error of the closed store panel without a connection", () => {
  const html = errorBody(false);
  const text = alertText(html);

  it("says only what did not happen, without the word conexão", () => {
    expect(panelLoadFailedText(false)).toBe(OFFLINE_FAILED_TEXT);
    expect(text).toContain(OFFLINE_FAILED_TEXT);
    expect(text).not.toContain("conexão");
    expect(text).not.toContain("Verifique");
  });

  it("keeps Tentar novamente once, inside the alert", () => {
    expect(text).toContain("Tentar novamente");
    expect(html.match(/Tentar novamente/g)).toHaveLength(1);
  });

  it("draws no connection notice of its own: the page owns the one band", () => {
    expect(html).not.toContain(PANEL_OFFLINE_TEXT);
    expect(html.match(/role="alert"/g)).toHaveLength(1);
  });
});

describe("the read error of the closed store panel with a connection", () => {
  it("keeps the sentence that asks to check the connection", () => {
    expect(panelLoadFailedText(true)).toBe(PANEL_LOAD_FAILED_TEXT);
    expect(alertText(errorBody(true))).toContain(PANEL_LOAD_FAILED_TEXT);
  });
});

describe("the focus after Tentar novamente is left as it was", () => {
  const STORE = {} as ClosedStore;
  const failed: PanelLoad = {
    refreshFailed: true,
    status: "loaded",
    stores: [STORE],
  };
  const read: PanelLoad = {
    refreshFailed: false,
    status: "loaded",
    stores: [STORE],
  };

  it("still takes the title when the notice of a failed refresh goes away", () => {
    expect(focusTitleAfterRetry(failed, read, true)).toBe(true);
    expect(focusTitleAfterRetry(failed, read, false)).toBe(false);
  });

  it("does not take the focus when the first read comes back after the error", () => {
    expect(focusTitleAfterRetry({ status: "error" }, read, true)).toBe(false);
  });
});
