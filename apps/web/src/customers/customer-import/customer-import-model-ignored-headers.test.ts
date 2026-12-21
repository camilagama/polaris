import { describe, expect, it } from "vitest";
import { readCustomerFile } from "./customer-import-model";

const encode = (text: string) => new TextEncoder().encode(text);

describe("the columns of a customer file that the import does not use", () => {
  it("lists each one by its text without the spaces around it, and leaves out the blank ones", () => {
    const read = readCustomerFile(
      encode("Nome;Telefone; Origem ;;  ;Cidade \nAna;11911111111;a;;;b")
    );
    if (read.kind !== "ok") {
      throw new Error(`problem: ${read.problem}`);
    }
    expect(read.ignoredHeaders).toEqual(["Origem", "Cidade"]);
  });
});
