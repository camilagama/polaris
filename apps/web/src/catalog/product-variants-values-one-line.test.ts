import { describe, expect, it } from "vitest";
import { optionValuesHint, parseOptionValues } from "./product-variants-model";

const HINT =
  "Um valor por linha. Maiúsculas e minúsculas ficam como você digitar.";
const notice = (line: string) =>
  `“${line}” vai virar um valor só. Para serem valores separados, escreva um em cada linha.`;

describe("a dica do campo de valores quando vários valores estão na mesma linha", () => {
  it.each([
    "P, M, G",
    "P;M",
    "36,38,40",
    "P,M",
    "36, 38",
    "36 ,38",
    "P;",
    "1,5;2,5",
    "36;38",
    "1,5 L; 2 L",
    "1,5 L, 2 L",
    ",5",
    "5,",
  ])("avisa e cita a linha: %j", (line) => {
    expect(optionValuesHint(line)).toBe(notice(line));
  });

  it.each([
    "",
    "P",
    "2,5",
    "1,5 L",
    "36,38",
    "Azul 1,5 m",
    "P\nM\nG",
    "1,5 L\n2,5 L",
  ])("mantém a dica: %j", (lines) => {
    expect(optionValuesHint(lines)).toBe(HINT);
  });

  it("cita a primeira linha nessa situação, sem os espaços das pontas", () => {
    expect(optionValuesHint("XG\r\n\r\n  P, M  \nG;GG")).toBe(notice("P, M"));
  });

  it("separa as linhas como a leitura dos valores, que não muda", () => {
    const lines = " P, M, G \r\n\r\nGG ";
    expect(parseOptionValues(lines)).toEqual(["P, M, G", "GG"]);
    expect(optionValuesHint(lines)).toBe(notice("P, M, G"));
  });
});
