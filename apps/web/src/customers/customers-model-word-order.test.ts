import type { CustomerReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { filterCustomers } from "./customers-model";

type Row = Pick<CustomerReadModel, "email" | "name" | "phone">;

const row = (name: string, contact: Partial<Row> = {}): Row => ({
  email: null,
  name,
  phone: null,
  ...contact,
});

const mariaSilva = row("Maria de Souza Silva");
const mariaSouza = row("Maria Souza");
const customers = [mariaSilva, mariaSouza];

const names = (query: string, rows: readonly Row[] = customers) =>
  filterCustomers(rows, query).map((found) => found.name);

describe("a busca de cliente por palavras em qualquer ordem", () => {
  it.each(["maria silva", "silva maria", "  SILVA \t\u00a0 María "])(
    "AC-1: %j acha Maria de Souza Silva e não acha Maria Souza",
    (query) => {
      expect(names(query)).toEqual(["Maria de Souza Silva"]);
    }
  );

  it("AC-1: todas as palavras precisam estar no nome", () => {
    expect(names("maria silva lima")).toEqual([]);
  });

  it("AC-4: uma palavra só acha os dois, na ordem em que vieram", () => {
    expect(names("souza")).toEqual(["Maria de Souza Silva", "Maria Souza"]);
  });

  it("AC-4: o e-mail vale pelo texto inteiro, sem trocar a ordem", () => {
    const rows = [row("Ana", { email: "ana lima@exemplo.com" })];
    expect(names("ana lima@", rows)).toEqual(["Ana"]);
    expect(names("lima@ ana", rows)).toEqual([]);
  });

  it("AC-4: o telefone vale só pelos dígitos", () => {
    const rows = [row("Bia", { phone: "11900001234" })];
    expect(names("(11) 90000-1234", rows)).toEqual(["Bia"]);
    expect(names("1234 11", rows)).toEqual([]);
  });

  it("uma palavra não se completa em outro campo", () => {
    const rows = [row("Maria Souza", { email: "silva@exemplo.com" })];
    expect(names("maria silva", rows)).toEqual([]);
  });

  it("%, _ e \\ são texto", () => {
    const rows = [row("Loja 50% da_Ana \\ Filial"), mariaSouza];
    for (const query of ["% loja", "_ana 50", "\\ ana"]) {
      expect(names(query, rows)).toEqual(["Loja 50% da_Ana \\ Filial"]);
    }
  });
});
