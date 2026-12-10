import { describe, expect, it } from "vitest";
import { likePattern } from "./like-pattern";

describe("likePattern", () => {
  it("envolve o texto comum em % para a busca por trecho achar o produto", () => {
    expect(likePattern("camisa")).toBe("%camisa%");
  });

  it("escapa o % do lojista: buscar 100% não traz a loja inteira", () => {
    expect(likePattern("100%")).toBe("%100\\%%");
  });

  it("escapa o _ do lojista: buscar azul_m não casa qualquer letra no lugar do _", () => {
    expect(likePattern("azul_m")).toBe("%azul\\_m%");
  });

  it("escapa a barra invertida antes de ela virar escape do que vem depois", () => {
    expect(likePattern("a\\b")).toBe("%a\\\\b%");
    expect(likePattern("\\%")).toBe("%\\\\\\%%");
  });

  it("escapa cada ocorrência, não só a primeira", () => {
    expect(likePattern("%%__")).toBe("%\\%\\%\\_\\_%");
  });

  it("vazio vira %%, sem escape nem texto", () => {
    expect(likePattern("")).toBe("%%");
  });

  it("texto misto escapa só os três caracteres especiais", () => {
    expect(likePattern("100% azul_m")).toBe("%100\\% azul\\_m%");
    expect(likePattern("a.b*c'd")).toBe("%a.b*c'd%");
  });
});
