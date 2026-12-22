import { describe, expect, it } from "vitest";
import {
  copyShownText,
  SLOW_READ_TEXT,
  STALE_COPY_TITLE,
} from "./read-wait-text";

const TOKYO = "Asia/Tokyo";

describe("the words of a slow read", () => {
  it("keeps the line under the skeleton, byte by byte", () => {
    expect(SLOW_READ_TEXT).toBe("Demorando mais que o normal…");
  });

  it("keeps the title over the stale copy, byte by byte", () => {
    expect(STALE_COPY_TITLE).toBe("Não deu para atualizar");
  });
});

describe("copyShownText in a zone that is not the device's", () => {
  it("reads the hour and the day of the copy in the store's zone", () => {
    expect(
      copyShownText(
        "2026-10-23T16:30:00.000Z",
        TOKYO,
        new Date("2026-10-23T18:00:00.000Z")
      )
    ).toBe(
      "Mostrando os números de 01:30. Vendas feitas depois não estão aqui."
    );
  });

  it("puts the day when the zone of the store is already on the next day of the copy", () => {
    expect(
      copyShownText(
        "2026-10-23T14:30:00.000Z",
        TOKYO,
        new Date("2026-10-23T15:30:00.000Z")
      )
    ).toBe(
      "Mostrando os números de 23/10 às 23:30. Vendas feitas depois não estão aqui."
    );
  });
});
