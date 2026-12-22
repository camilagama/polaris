import type { DeviceReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { deviceRows, listUpdatePromise } from "./devices-model";

const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const device = (n: number): DeviceReadModel => ({
  createdAt: "2026-10-01T12:00:00.000Z",
  id: uuid(n),
  label: null,
  lastSeenAt: "2026-10-12T12:00:00.000Z",
  revokedAt: null,
});

describe("devices seen at the same instant", () => {
  it("keep a stable order by id, whatever order the server sent them", () => {
    const now = new Date("2026-10-14T15:00:00.000Z");
    const forward = deviceRows([device(1), device(2), device(3)], null, now);
    const backward = deviceRows([device(3), device(2), device(1)], null, now);

    expect(forward.map((row) => row.id)).toEqual([uuid(1), uuid(2), uuid(3)]);
    expect(backward.map((row) => row.id)).toEqual([uuid(1), uuid(2), uuid(3)]);
  });
});

describe("the promise of an updated list", () => {
  it("splits the refusal text exactly before the promised sentence", () => {
    expect(listUpdatePromise("Não deu certo. Atualizamos a lista.")).toEqual({
      full: "Não deu certo. Atualizamos a lista.",
      unread: "Não deu certo.",
    });
  });

  it("is null for a text that promised nothing", () => {
    expect(listUpdatePromise("Nada foi alterado.")).toBeNull();
  });

  it("is null when the promised sentence is not the end of the text", () => {
    expect(
      listUpdatePromise("Não deu certo. Atualizamos a lista. Tente de novo.")
    ).toBeNull();
  });
});
