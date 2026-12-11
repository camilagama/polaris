import type { GoalReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import type { PreferenceStorage } from "../lib/current-organization-model";
import {
  HOME_COPY_KEY_PREFIX,
  type StoredPeriodSummary,
  writePeriodSummaryCache,
} from "../lib/period-summary-cache";
import {
  copiedFigures,
  type HomeCopy,
  offlineHome,
  readHomeCopy,
  writeHomeCopy,
} from "./home-copy";
import { type GoalView, homePeriods } from "./home-model";
import { writeRhythmCopy } from "./rhythm-copy";

const ORG = "0199c2d0-0000-7000-8000-00000000a001";
const ZONE = "America/Sao_Paulo";
const ALLOWED = { offlineRuntimeEnabled: true, signingOut: false };
const KEY = `${HOME_COPY_KEY_PREFIX}${ORG}`;
const DAY = 86_400_000;
/** The map's series as `report.dailySales` returns it (three days are enough for the copy). */
const SERIES = {
  count: [0, 2, 1],
  from: "2026-09-28",
  net: ["0.00", "130.00", "12.50"],
};

function memoryStorage() {
  const values = new Map<string, string>();
  const storage: PreferenceStorage & Pick<Storage, "key" | "length"> = {
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    get length() {
      return values.size;
    },
    removeItem: (key) => {
      values.delete(key);
    },
    setItem: (key, value) => {
      values.set(key, value);
    },
  };
  return { storage, values };
}

/** Every date from `from` to `to`, both included. */
function datesOf(from: string, to: string): string[] {
  const dates: string[] = [];
  for (
    let time = Date.parse(`${from}T00:00:00.000Z`);
    time <= Date.parse(`${to}T00:00:00.000Z`);
    time += DAY
  ) {
    dates.push(new Date(time).toISOString().slice(0, 10));
  }
  return dates;
}

/** A summary of `from`..`to` read at `generatedAt`; `daily` can be left out, as in a copy written before the series. */
function summary(
  from: string,
  to: string,
  generatedAt: string,
  withDaily = true
): StoredPeriodSummary {
  return {
    cards: {
      items: 3,
      marginPercent: "52.69",
      netSales: "130.00",
      operatingResult: "38.50",
      salesCount: 2,
      ticket: "65.00",
    },
    chain: {
      anticipationFees: "0.00",
      cogs: "60.00",
      commercialSurcharges: "5.00",
      contributionMargin: "68.50",
      discounts: "10.00",
      estimatedOperatingResult: "38.50",
      grossProfit: "70.00",
      grossSales: "150.00",
      linkedExpenses: "2.00",
      netSales: "130.00",
      operatingExpenses: "30.00",
      processingFees: "4.50",
      returns: "10.00",
    },
    ...(withDaily
      ? {
          daily: datesOf(from, to).map((date) => ({
            date,
            netSales: "0.00",
            salesCount: 0,
          })),
        }
      : {}),
    generatedAt,
    period: { from, to },
    quality: {
      anticipationFeesUnknown: 0,
      itemLines: 2,
      itemLinesWithUnknownCost: 0,
      level: "complete",
      linkedExpenses: 1,
      missing: [],
      operatingExpenses: 1,
      processingFeesUnknown: 0,
      salesCount: 2,
    },
  };
}

// October 2026 read on `15/10` at noon of the store, and the September before it
const READ_A = "2026-10-15T15:00:00.000Z";
const READ_B = "2026-10-15T14:00:00.000Z";
const DECEMBER_READ = "2027-01-01T12:00:00.000Z";
const october = (generatedAt = READ_A, withDaily = true) =>
  summary("2026-10-01", "2026-10-31", generatedAt, withDaily);
const september = (generatedAt = READ_B, withDaily = true) =>
  summary("2026-09-01", "2026-09-30", generatedAt, withDaily);

function goal(overrides: Partial<GoalReadModel> = {}): GoalReadModel {
  return {
    achievedValue: null,
    createdAt: "2026-10-01T12:00:00.000Z",
    endsOn: "2026-10-31",
    id: "0199c2d0-0000-7000-8000-000000000001",
    kind: "net_sales",
    name: null,
    organizationId: "org",
    paused: false,
    progress: {
      percent: "40.0",
      periodEnded: false,
      reached: false,
      value: "400.00",
    },
    settledAt: null,
    startsOn: "2026-10-01",
    status: "active",
    target: "1000.00",
    updatedAt: "2026-10-01T12:00:00.000Z",
    version: 1,
    ...overrides,
  };
}

const activeView = (overrides: Partial<GoalReadModel> = {}): GoalView => ({
  goal: goal(overrides),
  kind: "active",
  others: 0,
});

/** The goal as the copy keeps it: the view and when the device read it. */
const keptGoal = (view: GoalView = activeView(), at = READ_B) => ({ at, view });

/** What is stored under the key of the Início, as an object. */
const stored = (values: Map<string, string>): HomeCopy =>
  JSON.parse(values.get(KEY) as string);

describe("keeping the Início's copy (writeHomeCopy)", () => {
  it("guarda o que o servidor disse numa organização sem cópia anterior", () => {
    const { storage, values } = memoryStorage();
    writeHomeCopy(storage, ORG, { before: september(), goal: keptGoal() });

    expect(stored(values)).toEqual({
      before: september(),
      goal: keptGoal(),
    });
  });

  it("troca o B pelo B novo e mantém a meta já guardada", () => {
    const { storage, values } = memoryStorage();
    writeHomeCopy(storage, ORG, {
      before: september(),
      goal: keptGoal(),
    });
    const newer = september("2026-10-16T14:00:00.000Z");
    writeHomeCopy(storage, ORG, { before: newer });

    expect(stored(values)).toEqual({
      before: newer,
      goal: keptGoal(),
    });
  });

  it("troca a meta pela meta nova e mantém o B", () => {
    const { storage, values } = memoryStorage();
    writeHomeCopy(storage, ORG, { before: september(), goal: keptGoal() });
    writeHomeCopy(storage, ORG, { goal: keptGoal({ kind: "none" }) });

    expect(stored(values)).toEqual({
      before: september(),
      goal: keptGoal({ kind: "none" }),
    });
  });

  it("uma meta null explícita apaga a meta guardada", () => {
    const { storage, values } = memoryStorage();
    writeHomeCopy(storage, ORG, { goal: keptGoal() });
    writeHomeCopy(storage, ORG, { goal: null });

    expect(stored(values).goal).toBeNull();
  });

  it("regravar uma cópia antiga com hadSale não leva o campo adiante", () => {
    const { storage, values } = memoryStorage();
    values.set(
      KEY,
      JSON.stringify({ before: september(), goal: null, hadSale: true })
    );
    writeHomeCopy(storage, ORG, { goal: keptGoal() });

    expect(stored(values)).toEqual({
      before: september(),
      goal: keptGoal(),
    });
  });

  it("não grava uma cópia fora do formato nem sem armazenamento", () => {
    const { storage, values } = memoryStorage();
    writeHomeCopy(storage, ORG, {
      before: { ...september(), generatedAt: "ontem" },
    });
    expect(values.size).toBe(0);
    expect(() => writeHomeCopy(null, ORG, { goal: keptGoal() })).not.toThrow();
  });

  it("não quebra quando o armazenamento recusa a gravação", () => {
    const refusing: PreferenceStorage = {
      getItem: () => null,
      removeItem: () => undefined,
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(() =>
      writeHomeCopy(refusing, ORG, { goal: keptGoal() })
    ).not.toThrow();
  });

  it("uma cópia guardada corrompida é refeita a partir do que chegou", () => {
    const { storage, values } = memoryStorage();
    values.set(KEY, "{not json");
    writeHomeCopy(storage, ORG, { goal: keptGoal() });

    expect(stored(values)).toEqual({ before: null, goal: keptGoal() });
  });
});

describe("reading the Início's copy back (readHomeCopy)", () => {
  const read = (value: unknown) => {
    const { storage, values } = memoryStorage();
    values.set(KEY, typeof value === "string" ? value : JSON.stringify(value));
    return readHomeCopy(storage, ORG);
  };
  const valid = (): Record<string, unknown> => ({
    before: september(),
    goal: keptGoal(),
  });

  it("devolve o que foi gravado", () => {
    const { storage } = memoryStorage();
    writeHomeCopy(storage, ORG, {
      before: september(),
      goal: keptGoal(),
    });

    expect(readHomeCopy(storage, ORG)).toEqual({
      before: september(),
      goal: keptGoal(),
    });
  });

  it("devolve null sem cópia, sem armazenamento ou de outra organização", () => {
    const { storage } = memoryStorage();
    writeHomeCopy(storage, ORG, { goal: keptGoal() });

    expect(readHomeCopy(null, ORG)).toBeNull();
    expect(readHomeCopy(storage, "0199c2d0-0000-7000-8000-00000000a002")).toBe(
      null
    );
  });

  it("aceita a cópia antiga em que o B não tem a série diária", () => {
    expect(
      read({ ...valid(), before: september(READ_B, false) })
    ).not.toBeNull();
  });

  it("descarta JSON inválido e o que não é um objeto", () => {
    expect(read("{not json")).toBeNull();
    expect(read("[]")).toBeNull();
    expect(read("null")).toBeNull();
  });

  it("descarta a cópia cujo B tem uma série fora de ordem ou faltando um dia", () => {
    const outOfOrder = september();
    const [first, second] = outOfOrder.daily ?? [];
    outOfOrder.daily = [
      second,
      first,
      ...(outOfOrder.daily ?? []).slice(2),
    ] as NonNullable<StoredPeriodSummary["daily"]>;
    expect(read({ ...valid(), before: outOfOrder })).toBeNull();

    const skipping = september();
    skipping.daily = (skipping.daily ?? []).filter(
      (day) => day.date !== "2026-09-10"
    );
    expect(read({ ...valid(), before: skipping })).toBeNull();
  });

  it("descarta a cópia cujo B não é um resumo válido", () => {
    expect(read({ ...valid(), before: { period: september().period } })).toBe(
      null
    );
    expect(read({ ...valid(), before: "september" })).toBeNull();
  });

  it.each([
    ["um alvo que não é texto", { target: 1000 }],
    ["uma data de fim impossível de ler", { endsOn: "31/10/2026" }],
    ["uma data de fim que não existe", { endsOn: "2026-13-45" }],
    ["um 30 de fevereiro", { endsOn: "2026-02-30" }],
    ["uma data de começo que não existe", { startsOn: "2026-13-45" }],
    ["um alvo que não é dinheiro", { target: "mil reais" }],
    ["um valor atingido que não é dinheiro", { achievedValue: "R$ 400,00" }],
    [
      "um andamento cujo valor não é dinheiro",
      {
        progress: {
          percent: "40.0",
          periodEnded: false,
          reached: false,
          value: "quatrocentos",
        },
      },
    ],
    [
      "um andamento cujo percentual não é número",
      {
        progress: {
          percent: "40%",
          periodEnded: false,
          reached: false,
          value: "400.00",
        },
      },
    ],
    ["um campo paused que não é booleano", { paused: "no" }],
    ["um tipo de meta desconhecido", { kind: "visits" }],
    ["um status desconhecido", { status: "done" }],
    ["um andamento sem o campo reached", { progress: { periodEnded: false } }],
    ["um settledAt que não é um instante", { settledAt: "ontem" }],
  ])("descarta a cópia cuja meta tem %s", (_label, broken) => {
    expect(
      read({
        ...valid(),
        goal: keptGoal(activeView(broken as Partial<GoalReadModel>)),
      })
    ).toBeNull();
  });

  it("descarta a cópia cujo B tem texto que não é dinheiro nem percentual", () => {
    const withCards = (change: Record<string, unknown>) => {
      const before = september();
      return {
        ...valid(),
        before: { ...before, cards: { ...before.cards, ...change } },
      };
    };
    expect(read(withCards({ marginPercent: "52,69 %" }))).toBeNull();
    expect(read(withCards({ ticket: "R$ 65,00" }))).toBeNull();
    expect(read(withCards({ netSales: "<b>130</b>" }))).toBeNull();
    expect(
      read(withCards({ marginPercent: null, ticket: null }))
    ).not.toBeNull();
  });

  it("descarta a cópia cujo B tem uma data que não existe", () => {
    const before = september();
    expect(
      read({
        ...valid(),
        before: { ...before, period: { from: "2026-09-01", to: "2026-13-45" } },
      })
    ).toBeNull();
  });

  it("descarta uma meta ativa com outras metas que não é um inteiro", () => {
    expect(
      read({
        ...valid(),
        goal: keptGoal({ ...activeView(), others: 1.5 } as never),
      })
    ).toBeNull();
    expect(
      read({
        ...valid(),
        goal: keptGoal({ ...activeView(), others: -1 } as never),
      })
    ).toBeNull();
    expect(
      read({ ...valid(), goal: keptGoal({ kind: "other" } as never) })
    ).toBeNull();
  });

  it("descarta a cópia cuja meta tem um at que não é um instante", () => {
    expect(
      read({ ...valid(), goal: keptGoal(activeView(), "ontem") })
    ).toBeNull();
    expect(read({ ...valid(), goal: keptGoal(activeView(), "") })).toBeNull();
    expect(read({ ...valid(), goal: { view: activeView() } })).toBeNull();
  });

  it("descarta a cópia antiga em que a meta era o GoalView sem o at", () => {
    expect(read({ ...valid(), goal: activeView() })).toBeNull();
  });

  it("lê sem erro a cópia antiga, com hadSale de qualquer valor ou sem o campo", () => {
    for (const hadSale of [true, false, "true", 1, null]) {
      expect(read({ ...valid(), hadSale })).toMatchObject({
        before: september(),
        goal: keptGoal(),
      });
    }
    expect(read(valid())).toEqual({ before: september(), goal: keptGoal() });
  });
});

describe("the figures of the copy (copiedFigures)", () => {
  /** A stored under the key the Resultado also uses, and the Início's copy with this B. */
  function keep(options: {
    a?: StoredPeriodSummary;
    b?: StoredPeriodSummary | null;
    month?: string;
  }) {
    const { storage } = memoryStorage();
    if (options.a) {
      writePeriodSummaryCache(
        storage,
        ORG,
        options.month ?? options.a.period.from.slice(0, 7),
        options.a,
        ALLOWED
      );
    }
    const copy: HomeCopy = {
      before: options.b === undefined ? september() : options.b,
      goal: null,
    };
    return { copy, storage };
  }

  it("junta o A do mês seguinte ao B com o B, no dia da loja da leitura do A", () => {
    const { copy, storage } = keep({ a: october() });
    const figures = copiedFigures(storage, ORG, copy, ZONE);

    expect(figures).toEqual({
      before: september(),
      confirmedAt: READ_B,
      month: october(),
      today: "2026-10-15",
    });
  });

  it("junta o A de janeiro ao B de dezembro na virada do ano", () => {
    const a = summary("2027-01-01", "2027-01-31", "2027-01-10T15:00:00.000Z");
    const b = summary("2026-12-01", "2026-12-31", DECEMBER_READ);
    const { copy, storage } = keep({ a, b });

    expect(homePeriods("2027-01-10").before).toEqual({
      from: b.period.from,
      to: b.period.to,
    });
    expect(copiedFigures(storage, ORG, copy, ZONE)).toEqual({
      before: b,
      confirmedAt: DECEMBER_READ,
      month: a,
      today: "2027-01-10",
    });
  });

  it.each([
    ["1º de janeiro", "2027-01-01", "2027-01-01T15:00:00.000Z"],
    ["31 de janeiro", "2027-01-31", "2027-01-31T15:00:00.000Z"],
  ])(
    "em %s o B tem de começar no 1º de dezembro, o mês anterior ao de A",
    (_label, today, read) => {
      const a = summary("2027-01-01", "2027-01-31", read);
      const whole = summary("2026-12-01", "2026-12-31", DECEMBER_READ);
      const late = summary("2026-12-02", "2026-12-31", DECEMBER_READ);

      expect(homePeriods(today).before.from).toBe("2026-12-01");
      const kept = keep({ a, b: whole });
      expect(copiedFigures(kept.storage, ORG, kept.copy, ZONE)).toEqual({
        before: whole,
        confirmedAt: DECEMBER_READ,
        month: a,
        today,
      });
      const missingFirstDay = keep({ a, b: late });
      expect(
        copiedFigures(missingFirstDay.storage, ORG, missingFirstDay.copy, ZONE)
      ).toBeNull();
    }
  );

  it("sem B não há números", () => {
    const { copy, storage } = keep({ a: october(), b: null });
    expect(copiedFigures(storage, ORG, copy, ZONE)).toBeNull();
  });

  it("sem o A do mês que segue o B não há números", () => {
    const { copy, storage } = keep({});
    expect(copiedFigures(storage, ORG, copy, ZONE)).toBeNull();
  });

  it("o A de outro mês não serve", () => {
    const november = summary(
      "2026-11-01",
      "2026-11-30",
      "2026-11-05T15:00:00.000Z"
    );
    const { copy, storage } = keep({ a: november });
    expect(copiedFigures(storage, ORG, copy, ZONE)).toBeNull();
  });

  it("um B que não cobre os 30 dias que a leitura de A pede não serve", () => {
    // read on 1 March: B has to start on 31 January, so a B from 1 February would draw a zero for `31/01`
    const a = summary("2027-03-01", "2027-03-31", "2027-03-01T15:00:00.000Z");
    const short = summary("2027-02-01", "2027-02-28", READ_B);
    const whole = summary("2027-01-31", "2027-02-28", READ_B);

    expect(
      copiedFigures(keep({ a }).storage, ORG, keep({ a, b: short }).copy, ZONE)
    ).toBeNull();
    const kept = keep({ a, b: whole });
    expect(copiedFigures(kept.storage, ORG, kept.copy, ZONE)).toMatchObject({
      today: "2027-03-01",
    });
  });

  it("um B que começa depois do começo do mês anterior não serve", () => {
    const { copy, storage } = keep({
      a: october(),
      b: summary("2026-09-02", "2026-09-30", READ_B),
    });
    expect(copiedFigures(storage, ORG, copy, ZONE)).toBeNull();
  });

  it("o dia de hoje nunca passa do fim do mês do A", () => {
    // read on `02/11` in the store, but the copy of A is October's: the series ends on `31/10`
    const { copy, storage } = keep({ a: october("2026-11-02T15:00:00.000Z") });
    expect(copiedFigures(storage, ORG, copy, ZONE)?.today).toBe("2026-10-31");
  });

  it("o dia da leitura vem do fuso da loja, não do UTC", () => {
    // 01:30 UTC of `16/10` is still `15/10` in São Paulo
    const { copy, storage } = keep({ a: october("2026-10-16T01:30:00.000Z") });
    expect(copiedFigures(storage, ORG, copy, ZONE)?.today).toBe("2026-10-15");
  });

  it("a confirmação é a leitura mais antiga dos dois, qualquer que seja a ordem", () => {
    const olderA = keep({
      a: october("2026-10-15T10:00:00.000Z"),
      b: september("2026-10-15T14:00:00.000Z"),
    });
    expect(
      copiedFigures(olderA.storage, ORG, olderA.copy, ZONE)?.confirmedAt
    ).toBe("2026-10-15T10:00:00.000Z");

    const olderB = keep({
      a: october("2026-10-15T15:00:00.000Z"),
      b: september("2026-10-14T09:00:00.000Z"),
    });
    expect(
      copiedFigures(olderB.storage, ORG, olderB.copy, ZONE)?.confirmedAt
    ).toBe("2026-10-14T09:00:00.000Z");
  });
});

describe("what the Início shows without a connection (offlineHome)", () => {
  const NOW = Date.parse("2026-10-15T18:00:00.000Z");

  function kept(copy: Partial<HomeCopy> = {}) {
    const { storage } = memoryStorage();
    writePeriodSummaryCache(storage, ORG, "2026-10", october(), ALLOWED);
    writeHomeCopy(storage, ORG, {
      before: september(),
      goal: keptGoal(),
      ...copy,
    });
    return storage;
  }

  it("com a cópia e permissão, mostra as figuras e a meta guardada", () => {
    const home = offlineHome(kept(), ORG, ZONE, NOW, true);

    expect(home.figures).toMatchObject({
      confirmedAt: READ_B,
      stale: false,
      today: "2026-10-15",
      todayShown: true,
    });
    expect(home.figures?.month.period).toEqual({
      from: "2026-10-01",
      to: "2026-10-31",
    });
    expect(home.goal).toEqual({
      ended: false,
      goal: goal(),
      kind: "active",
    });
  });

  it("sem permissão não mostra nada, mesmo com a cópia no aparelho", () => {
    const storage = kept();
    writeRhythmCopy(storage, ORG, SERIES, "2026-10-23", ALLOWED);
    const home = offlineHome(storage, ORG, ZONE, NOW, false);

    expect(home.figures).toBeNull();
    expect(home.goal).toEqual({ kind: "online-only" });
    expect(home.rhythm).toBeNull();
  });

  it("a série do mapa vem da sua cópia, ao lado das figuras; sem ela, null (o mapa abre com internet)", () => {
    const storage = kept();
    expect(offlineHome(storage, ORG, ZONE, NOW, true).rhythm).toBeNull();

    writeRhythmCopy(storage, ORG, SERIES, "2026-10-23", ALLOWED);

    expect(offlineHome(storage, ORG, ZONE, NOW, true).rhythm).toEqual(SERIES);
  });

  it("sem as figuras, a cópia do mapa não aparece sozinha", () => {
    const { storage } = memoryStorage();
    writeRhythmCopy(storage, ORG, SERIES, "2026-10-23", ALLOWED);

    expect(offlineHome(storage, ORG, ZONE, NOW, true).rhythm).toBeNull();
  });

  it("sem cópia do Início não há figuras e a meta só vem com conexão", () => {
    const { storage } = memoryStorage();
    writePeriodSummaryCache(storage, ORG, "2026-10", october(), ALLOWED);
    const home = offlineHome(storage, ORG, ZONE, NOW, true);

    expect(home.figures).toBeNull();
    expect(home.goal).toEqual({ kind: "online-only" });
  });

  it("sem o A do mês, a meta guardada também fica de fora", () => {
    const { storage } = memoryStorage();
    writeHomeCopy(storage, ORG, { before: september(), goal: keptGoal() });
    const home = offlineHome(storage, ORG, ZONE, NOW, true);

    expect(home.figures).toBeNull();
    expect(home.goal).toEqual({ kind: "online-only" });
  });

  it("avisa que está desatualizado depois de 24 h da leitura mais antiga", () => {
    const home = offlineHome(
      kept(),
      ORG,
      ZONE,
      Date.parse(READ_B) + 25 * 3_600_000,
      true
    );
    expect(home.figures).toMatchObject({ stale: true, todayShown: false });
  });

  it("o outubro regravado pelo Resultado em 05/11 não mostra 31/10 como hoje", () => {
    const { storage } = memoryStorage();
    const readAt = "2026-11-05T15:00:00.000Z";
    writePeriodSummaryCache(storage, ORG, "2026-10", october(readAt), ALLOWED);
    writeHomeCopy(storage, ORG, {
      before: september("2026-11-05T14:00:00.000Z"),
      goal: keptGoal(activeView(), readAt),
    });
    const home = offlineHome(
      storage,
      ORG,
      ZONE,
      Date.parse("2026-11-05T18:00:00.000Z"),
      true
    );

    expect(home.figures).toMatchObject({ stale: false, today: "2026-10-31" });
    expect(home.figures?.todayShown).toBe(false);
  });

  it("a confirmação e o desatualizado contam a meta lida há 25 h, com A e B de 1 h atrás", () => {
    const { storage } = memoryStorage();
    const hour = 3_600_000;
    const aAt = new Date(NOW - hour).toISOString();
    const bAt = new Date(NOW - hour).toISOString();
    const goalAt = new Date(NOW - 25 * hour).toISOString();
    writePeriodSummaryCache(storage, ORG, "2026-10", october(aAt), ALLOWED);
    writeHomeCopy(storage, ORG, {
      before: september(bAt),
      goal: keptGoal(activeView(), goalAt),
    });
    const home = offlineHome(storage, ORG, ZONE, NOW, true);
    expect(home.figures).toMatchObject({ confirmedAt: goalAt, stale: true });

    // the same figures with a goal read as recently as they were: not stale
    writeHomeCopy(storage, ORG, { goal: keptGoal(activeView(), aAt) });
    expect(offlineHome(storage, ORG, ZONE, NOW, true).figures).toMatchObject({
      confirmedAt: bAt,
      stale: false,
    });
  });

  it("um relógio do aparelho atrasado 3 dias não mantém 'em andamento' a meta que terminou antes da leitura", () => {
    // A read on `15/10`; the goal ended on `14/10`; the device says `12/10`
    const { storage } = memoryStorage();
    writePeriodSummaryCache(storage, ORG, "2026-10", october(), ALLOWED);
    writeHomeCopy(storage, ORG, {
      before: september(),
      goal: keptGoal(activeView({ endsOn: "2026-10-14" })),
    });
    const home = offlineHome(
      storage,
      ORG,
      ZONE,
      Date.parse("2026-10-12T18:00:00.000Z"),
      true
    );

    expect(home.goal).toMatchObject({ ended: true, kind: "active" });
  });

  describe("desvio do relógio do aparelho guardado com a cópia", () => {
    const SKEW = 6 * 60_000;
    const readNearMidnight = "2026-10-16T03:02:00.000Z";
    const nearMidnight = (copy: Partial<HomeCopy>) => {
      const { storage } = memoryStorage();
      writePeriodSummaryCache(
        storage,
        ORG,
        "2026-10",
        october(readNearMidnight),
        ALLOWED
      );
      writeHomeCopy(storage, ORG, {
        before: september("2026-10-16T03:01:00.000Z"),
        goal: keptGoal(activeView(), readNearMidnight),
        ...copy,
      });
      return storage;
    };
    // the store reads 00:04 on the day after the one the device still shows; the device is 6 min behind
    const deviceNow = Date.parse("2026-10-16T02:58:00.000Z");

    it("com o desvio, abrir sem conexão logo depois da meia-noite da loja mostra o Hoje do dia da leitura", () => {
      const home = offlineHome(
        nearMidnight({ clockSkewMs: SKEW }),
        ORG,
        ZONE,
        deviceNow,
        true
      );

      expect(home.figures).toMatchObject({
        stale: false,
        today: "2026-10-16",
        todayShown: true,
      });
    });

    it("cópia gravada antes do campo abre como sempre (desvio 0)", () => {
      const storage = nearMidnight({});

      expect(JSON.parse(storage.getItem(KEY) ?? "{}")).not.toHaveProperty(
        "clockSkewMs"
      );
      expect(readHomeCopy(storage, ORG)).not.toBeNull();
      expect(
        offlineHome(storage, ORG, ZONE, deviceNow, true).figures
      ).toMatchObject({ todayShown: false });
    });

    it("o dia da loja depois da meia-noite tira o Hoje, mesmo com o aparelho ainda no dia da leitura", () => {
      const { storage } = memoryStorage();
      writePeriodSummaryCache(storage, ORG, "2026-10", october(), ALLOWED);
      writeHomeCopy(storage, ORG, {
        before: september(),
        clockSkewMs: SKEW,
        goal: keptGoal(),
      });
      const device = Date.parse("2026-10-16T02:57:00.000Z");

      expect(
        offlineHome(storage, ORG, ZONE, device, true).figures
      ).toMatchObject({ todayShown: false });
      writeHomeCopy(storage, ORG, { clockSkewMs: 0 });
      expect(
        offlineHome(storage, ORG, ZONE, device, true).figures
      ).toMatchObject({ todayShown: true });
    });

    it("gravar de novo sem o desvio mantém o que estava; um valor que não é número torna a cópia inválida", () => {
      const storage = nearMidnight({ clockSkewMs: SKEW });
      writeHomeCopy(storage, ORG, { beforeStale: true });
      expect(readHomeCopy(storage, ORG)?.clockSkewMs).toBe(SKEW);

      storage.setItem(
        KEY,
        JSON.stringify({ before: null, clockSkewMs: "6", goal: null })
      );
      expect(readHomeCopy(storage, ORG)).toBeNull();
    });
  });

  it("uma exceção ao montar devolve 'sem números' e a meta só com conexão", () => {
    const throwing: PreferenceStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => undefined,
      setItem: () => undefined,
    };

    expect(offlineHome(throwing, ORG, ZONE, NOW, true)).toEqual({
      figures: null,
      goal: { kind: "online-only" },
      rhythm: null,
    });
  });

  it("uma meta guardada como 'none' vira meta só com conexão", () => {
    const home = offlineHome(
      kept({ goal: keptGoal({ kind: "none" }) }),
      ORG,
      ZONE,
      NOW,
      true
    );

    expect(home.figures).not.toBeNull();
    expect(home.goal).toEqual({ kind: "online-only" });
  });
});
