import { describe, expect, it } from "vitest";
import { closedStoreQuery, isClosedStorePath } from "./closed-store-path";

describe("isClosedStorePath", () => {
  it.each(["/loja-encerrada", "/loja-encerrada/", "/loja-encerrada///"])(
    "reconhece %s",
    (pathname) => {
      expect(isClosedStorePath(pathname)).toBe(true);
    }
  );

  it.each(["/", "", "/loja", "/loja-encerrada/x", "/Loja-Encerrada"])(
    "não reconhece %j",
    (pathname) => {
      expect(isClosedStorePath(pathname)).toBe(false);
    }
  );
});

describe("closedStoreQuery", () => {
  it("sem parâmetros: não acabou de encerrar e não há loja", () => {
    expect(closedStoreQuery("")).toEqual({ justClosed: false, storeId: null });
  });

  it("encerrou=1 marca o encerramento recente", () => {
    expect(closedStoreQuery("?encerrou=1")).toEqual({
      justClosed: true,
      storeId: null,
    });
  });

  it.each(["?encerrou=0", "?encerrou=true"])(
    "só o valor 1 conta: %s",
    (search) => {
      expect(closedStoreQuery(search).justClosed).toBe(false);
    }
  );

  it("lê a loja do parâmetro loja", () => {
    expect(closedStoreQuery("?loja=abc")).toEqual({
      justClosed: false,
      storeId: "abc",
    });
  });

  it("loja vazia devolve texto vazio, não null", () => {
    expect(closedStoreQuery("?loja=")).toEqual({
      justClosed: false,
      storeId: "",
    });
  });

  it("lê os dois juntos", () => {
    expect(closedStoreQuery("?loja=abc&encerrou=1")).toEqual({
      justClosed: true,
      storeId: "abc",
    });
  });

  it("lê sem o ? inicial", () => {
    expect(closedStoreQuery("loja=abc&encerrou=1")).toEqual({
      justClosed: true,
      storeId: "abc",
    });
  });
});
