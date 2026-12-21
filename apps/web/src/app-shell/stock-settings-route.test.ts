import { CLIENT_ERROR_ROUTE_IDS } from "@polaris/contracts/client-error-fields";
import { describe, expect, it } from "vitest";
import {
  listedTabs,
  requestedTab,
  resolveRoute,
  SCREEN_TABS,
  screenKeyOf,
} from "./navigation-model";

describe("a aba Estoque de Configurações", () => {
  it("fica depois de Catálogo público e antes de Assinatura", () => {
    const values = SCREEN_TABS.settings.map((tab) => tab.value);
    const at = values.indexOf("estoque");

    expect(values[at - 1]).toBe("catalogo-publico");
    expect(values[at + 1]).toBe("assinatura");
  });

  it("a lista do celular a traz na mesma posição, para quem tem as abas", () => {
    const listed = listedTabs("settings", [
      "formas-de-receber",
      "catalogo-publico",
      "estoque",
      "assinatura",
      "seus-dados",
    ]).map((tab) => tab.label);

    expect(listed).toEqual([
      "Formas de receber",
      "Catálogo público",
      "Estoque",
      "Assinatura",
      "Seus dados",
    ]);
  });

  it("?aba=estoque abre a aba, com o nome dela no título e só com conexão", () => {
    expect(requestedTab("settings", "?aba=estoque").label).toBe("Estoque");
    expect(resolveRoute("/configuracoes", "?aba=estoque")).toMatchObject({
      connectionForm: false,
      id: "stock-settings",
      kind: "page",
      onlineOnly: true,
      title: "Estoque",
    });
  });

  it("um relatório de erro da aba tem tela conhecida do contrato", () => {
    const key = screenKeyOf("/configuracoes", "?aba=estoque");

    expect(key).toBe("settings:estoque");
    expect(CLIENT_ERROR_ROUTE_IDS).toContain(key);
  });
});
