import { describe, expect, it } from "vitest";
import { joinReread, type SameFields, sameTrimmed } from "./join-reread";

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

describe("joinReread quando só outro campo mudou na releitura", () => {
  it("o texto que não mudou fica como a pessoa deixou, com o espaço que ela digitou", () => {
    const typed = { ...opened, name: "Maquininha " };
    const reread = { ...opened, rules: [{ fee: "4", id: 9 }] };

    const joined = joinReread(same, { opened, reread, typed });

    expect(joined.name).toBe("Maquininha ");
    expect(joined.rules).toEqual([{ fee: "4", id: 9 }]);
  });

  it("as linhas que não mudaram continuam as mesmas quando o nome mudou", () => {
    const typed = { ...opened };
    const reread = { name: "Maquininha 2", rules: [{ fee: "3", id: 9 }] };

    const joined = joinReread(same, { opened, reread, typed });

    expect(joined.name).toBe("Maquininha 2");
    expect(joined.rules).toBe(typed.rules);
  });
});
