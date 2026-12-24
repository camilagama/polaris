import { activationFunnelResponse } from "@polaris/contracts/admin-activation-funnel";
import { describe, expect, it } from "vitest";
import { PROBLEM_TEXT } from "./api";
import {
  buttons,
  byId,
  byTag,
  type FakeElement,
  visibleText,
} from "./test-dom";
import { alertOf, flush, json, mount, screenContext } from "./test-page";

/**
 * The funnel's time-to-first-sale bands, its count of internal stores and the sentence it keeps on screen after a read
 * that failed or while one is on its way.
 */

const shown = (value: number) => ({ reason: null, value });

/** One week whose numbers are all different, so a column that reads its neighbour's number is seen. */
function funnel(weeks: number, internalStoresExcluded = 3) {
  const week = { inProgress: false, week: "2026-W41", weekStart: "2026-10-05" };
  return activationFunnelResponse.parse({
    activeStores: [{ ...week, stores: shown(31) }],
    cohorts: [
      {
        ...week,
        activatedIn7Days: shown(6),
        percent: {
          activatedIn7Days: shown(60),
          retentionWeek2: shown(40),
          retentionWeek3: shown(30),
          retentionWeek5: shown(20),
          withFirstProduct: shown(70),
          withFirstSale: shown(50),
        },
        retention: { week2: shown(8), week3: shown(7), week5: shown(6) },
        stores: shown(100),
        timeToFirstSale: {
          after7Days: shown(15),
          upTo1Day: shown(13),
          upTo1Hour: shown(12),
          upTo7Days: shown(14),
          upTo10Minutes: shown(11),
        },
        withFirstProduct: shown(7),
        withFirstSale: shown(5),
        withoutSale: shown(35),
      },
    ],
    internalStoresExcluded,
    minimumStores: 5,
    notCounted: {
      internalStores:
        "Lojas internas (de teste, do dono e do time) ficam fora de todos os números de lojas; internalStoresExcluded diz quantas foram criadas na janela.",
      purgedStores: "Lojas já apagadas não entram em nenhum número.",
      signups:
        "Cadastros contam só contas verificadas que ainda existem, e incluem as contas internas (elas não têm marcador).",
    },
    signups: [
      {
        ...week,
        accounts: shown(12),
        percentWithStore: shown(75),
        withStore: shown(9),
      },
    ],
    timezone: "America/Sao_Paulo",
    updatedAt: "2026-10-28T14:00:00.000Z",
    weeks,
  });
}

async function openFunnel(answers: Parameters<typeof mount>[0]) {
  const page = await mount(
    answers,
    undefined,
    undefined,
    screenContext({ screen: "funil" })
  );
  buttons(page.root, "Abrir o funil")[0]?.click();
  await flush();
  return page;
}

const readAgain = async (root: FakeElement) => {
  buttons(root, "Atualizar")[0]?.click();
  await flush();
};

const pickWeeks = (root: FakeElement, weeks: string) => {
  const select = byId(root, "funil-semanas");
  select.value = weeks;
  select.dispatch("change");
};

const statusOf = (root: FakeElement) =>
  byTag(byId(root, "funil-corpo"), "p").find(
    (line) => line.getAttribute("role") === "status"
  )?.textContent;

describe("what the funnel says of a week and of the internal stores", () => {
  it("shows each time-to-first-sale band under its own column, and the stores with no sale last", async () => {
    const { root } = await openFunnel([json(funnel(12))]);
    const table = byTag(root, "table").find(
      (found) =>
        found.querySelector("caption")?.textContent ===
        "Tempo até a 1ª venda, por semana de criação da loja"
    ) as FakeElement;
    const row = byTag(table, "tr")[1] as FakeElement;

    expect(
      byTag(row, "td")
        .slice(1)
        .map((cell) => cell.textContent)
    ).toEqual(["11", "12", "13", "14", "15", "35"]);
  });

  it("counts one internal store in the singular", async () => {
    const { root } = await openFunnel([json(funnel(12, 1))]);

    expect(visibleText(root)).toContain(
      "Fora de todos os números de lojas: 1 loja interna criada nas semanas escolhidas (de teste, do dono e do time)."
    );
  });
});

describe("the sentence of the funnel after a read", () => {
  it("says the Admin failed when the server refuses the request as invalid, not that a search was refused", async () => {
    const { root } = await openFunnel([
      json({ error: "invalid_request" }, 400),
    ]);

    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.failed);
  });

  it("takes the tables away and keeps the failure when an answer cannot be drawn, even if the weeks change", async () => {
    const { root } = await openFunnel([json(funnel(12)), json({ weeks: 12 })]);
    await readAgain(root);

    pickWeeks(root, "4");

    expect(byTag(byId(root, "funil-corpo"), "table")).toEqual([]);
    expect(alertOf(root)?.textContent).toBe(PROBLEM_TEXT.failed);
    expect(statusOf(root)).toBe("");
  });

  it("says again which weeks are shown once a good read follows a failed one", async () => {
    const { root } = await openFunnel([
      json({ error: "unavailable" }, 503),
      json(funnel(12)),
    ]);
    await readAgain(root);

    pickWeeks(root, "4");

    expect(statusOf(root)).toBe(
      "Mostrando 12 semanas. Use Atualizar para ler 4 semanas."
    );
  });

  it("keeps saying it reads when the weeks change meanwhile, and names the weeks that were asked", async () => {
    let answer: (response: Response) => void = () => undefined;
    const pending = () =>
      new Promise<Response>((resolve) => {
        answer = resolve;
      });
    const { root } = await openFunnel([json(funnel(12)), pending]);
    pickWeeks(root, "26");
    await readAgain(root);

    pickWeeks(root, "4");
    expect(statusOf(root)).toBe("Lendo o funil…");

    answer(json(funnel(26)));
    await flush();
    pickWeeks(root, "8");
    expect(statusOf(root)).toBe(
      "Mostrando 26 semanas. Use Atualizar para ler 8 semanas."
    );
  });
});
