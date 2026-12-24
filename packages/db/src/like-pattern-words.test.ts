import { sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { containsEveryPiece, searchWords } from "./like-pattern";

const dialect = new PgDialect();

describe("searchWords", () => {
  it("separa por qualquer espaço, sem palavra vazia nem repetida", () => {
    expect(searchWords("  camiseta \t azul\u00a0azul ")).toEqual([
      "camiseta",
      "azul",
    ]);
  });

  it("texto só de espaços é busca vazia", () => {
    expect(searchWords("")).toEqual([]);
    expect(searchWords(" \n\u00a0 ")).toEqual([]);
  });

  it("os 100 caracteres do contrato dão no máximo 50 palavras", () => {
    const text = Array.from({ length: 50 }, (_, index) =>
      String.fromCodePoint(0x4e_00 + index)
    ).join(" ");
    expect(text).toHaveLength(99);
    expect(searchWords(text)).toHaveLength(50);
  });
});

describe("containsEveryPiece", () => {
  it("manda cada palavra como parâmetro escapado e lê a coluna uma vez só", () => {
    const query = dialect.sqlToQuery(
      containsEveryPiece(sql`coluna`, ["100%", "a_b", "'; DROP"])
    );
    expect(query.params).toEqual(["%100\\%%", "%a\\_b%", "%'; DROP%"]);
    expect(query.sql.match(/coluna/g)).toHaveLength(1);
    expect(query.sql).toContain("LIKE ALL (ARRAY[");
    expect(query.sql).not.toContain("DROP");
  });
});
