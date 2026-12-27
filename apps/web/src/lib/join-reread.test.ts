import { describe, expect, it } from "vitest";
import {
  isSameDraft,
  joinReread,
  type SameFields,
  sameTrimmed,
} from "./join-reread";

interface Draft {
  name: string;
  rules: { fee: string; id: number }[];
}

const feesOf = (rules: Draft["rules"]) => rules.map(({ fee }) => fee).join();
const same: SameFields<Draft> = {
  name: sameTrimmed,
  rules: (one, other) => feesOf(one) === feesOf(other),
};

const opened: Draft = { name: "Maquininha", rules: [{ fee: "3", id: 1 }] };

describe("joinReread", () => {
  it("o campo não mexido mostra o valor relido e o mexido fica", () => {
    const typed = { ...opened, name: "Maquininha azul" };
    const reread = { name: "Maquininha 2", rules: [{ fee: "4", id: 9 }] };

    expect(joinReread(same, { opened, reread, typed })).toEqual({
      name: "Maquininha azul",
      rules: [{ fee: "4", id: 9 }],
    });
  });

  it("espaço nas pontas não conta como mexido", () => {
    const typed = { ...opened, name: "Maquininha " };
    const reread = { ...opened, name: "Maquininha 2" };

    expect(joinReread(same, { opened, reread, typed }).name).toBe(
      "Maquininha 2"
    );
  });

  it("campo apagado é campo mexido", () => {
    const typed = { ...opened, name: "" };
    const reread = { ...opened, name: "Maquininha 2" };

    expect(joinReread(same, { opened, reread, typed }).name).toBe("");
  });

  it("o valor que não mudou fica escrito como estava, com as mesmas linhas", () => {
    const typed = { ...opened, name: "Maquininha " };
    const reread = { name: "Maquininha", rules: [{ fee: "3", id: 9 }] };

    const joined = joinReread(same, { opened, reread, typed });

    expect(joined.name).toBe("Maquininha ");
    expect(joined.rules).toBe(typed.rules);
  });

  it("não altera os rascunhos recebidos", () => {
    const typed = { ...opened };
    const reread = { name: "Maquininha 2", rules: [] };

    joinReread(same, { opened, reread, typed });

    expect(typed).toEqual(opened);
    expect(reread).toEqual({ name: "Maquininha 2", rules: [] });
  });
});

describe("isSameDraft", () => {
  it("compara cada campo pela regra dele", () => {
    expect(
      isSameDraft(same, opened, {
        name: " Maquininha",
        rules: [{ fee: "3", id: 7 }],
      })
    ).toBe(true);
    expect(
      isSameDraft(same, opened, { ...opened, rules: [{ fee: "4", id: 1 }] })
    ).toBe(false);
  });
});
