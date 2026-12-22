import { describe, expect, it } from "vitest";
import { closedStorePath, closedStoreQuery } from "./closed-store-path";

describe("closedStorePath", () => {
  it("sem opções fica no endereço limpo", () => {
    expect(closedStorePath()).toBe("/loja-encerrada");
  });

  it("marca o encerramento recente com encerrou=1", () => {
    expect(closedStorePath({ justClosed: true })).toBe(
      "/loja-encerrada?encerrou=1"
    );
  });

  it("junta a loja e a marca, nessa ordem", () => {
    expect(closedStorePath({ justClosed: true, storeId: "abc" })).toBe(
      "/loja-encerrada?loja=abc&encerrou=1"
    );
  });

  it("o que escreve é o que closedStoreQuery lê de volta", () => {
    const address = closedStorePath({ justClosed: true, storeId: "abc" });
    const search = address.slice(address.indexOf("?"));

    expect(closedStoreQuery(search)).toEqual({
      justClosed: true,
      storeId: "abc",
    });
  });
});
