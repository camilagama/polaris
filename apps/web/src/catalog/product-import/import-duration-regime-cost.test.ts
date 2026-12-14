import { describe, expect, it } from "vitest";
import { importDurationText } from "./import-model";

const KEEP_OPEN =
  "Deixe esta tela aberta. Se fechar, abra a mesma planilha de novo: o que já entrou não é repetido.";

/**
 * "Importar N produtos leva ..." before the import starts: the high end of the range adds 15 minutes for each regime
 * of the platform the run may meet, counted from 5 minutes of run up. The counts below are the ones where the high
 * end lands just under a step of 5 minutes or of an hour, so a regime that costs 16 minutes, or an hour that rounds
 * another way, would say something else. The texts are worked out by hand: 7 s a row plus 10 % of calls sent again,
 * and one regime for every 45 minutes.
 */
describe("the time before the start: the cost of one regime at the high end", () => {
  it.each([
    // 38 rows are 4.9 minutes: too short to meet a regime, one end only
    ["38", "até 5 minutos"],
    // 39 rows are 5.0 minutes, just past the shortest run that counts a regime: 20.0 at the high end, up to 25
    ["39", "de 10 a 25 minutos"],
    // 45 rows are 5.8 minutes; 20.8 with one regime: up to 25
    ["45", "de 10 a 25 minutos"],
    // 71 rows are 9.1 minutes; 24.1 with one regime: up to 25
    ["71", "de 10 a 25 minutos"],
    // 77 rows are 9.9 minutes; 24.9 with one regime: up to 25
    ["77", "de 10 a 25 minutos"],
    // 110 rows are 14.1 minutes; 29.1 with one regime: up to 30
    ["110", "de 15 a 30 minutos"],
    // 304 rows are 39.0 minutes; 54.0 with one regime: up to 55, still said in minutes
    ["304", "de 40 a 55 minutos"],
    // 312 rows are 40.0 minutes; 55.0 with one regime: a hair past 55, so 1 hour and not 60 minutes
    ["312", "de 45 minutos a 1 hora"],
    // 343 rows are 44.0 minutes; 59.0 with one regime: up to 1 hour
    ["343", "de 45 minutos a 1 hora"],
    // 429 rows are 55.1 minutes: the low end is 1 hour and not 60 minutes
    ["429", "de 1 a 2 horas"],
    // 686 rows are 88.0 minutes; 118.0 with two regimes: up to 2 hours
    ["686", "de 1 a 2 horas"],
    // 936 rows are 120.1 minutes: the low end is 2 hours, whole hours of 60 minutes
    ["936", "de 2 a 3 horas"],
    // 1029 rows are 132.1 minutes; 177.1 with three regimes: up to 3 hours
    ["1.029", "de 2 a 3 horas"],
  ])("says %s products take %s", (written, words) => {
    const count = Number(written.replace(".", ""));
    expect(importDurationText(count)).toBe(
      `Importar ${written} produtos leva ${words}. ${KEEP_OPEN}`
    );
  });
});
