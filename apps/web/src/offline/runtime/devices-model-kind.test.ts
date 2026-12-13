import { describe, expect, it } from "vitest";
import { deviceKind } from "./devices-model";

describe("a device name the person typed gets no kind, even when it ends in a system", () => {
  it("leaves the neutral icon for a name whose browser is not one of the server's", () => {
    for (const label of [
      "Loja no Mac",
      "Celular da Ana no iPhone",
      "Caixa no Windows",
      "Tablet no iPad",
    ]) {
      expect(deviceKind(label)).toBe("unknown");
    }
  });

  it("leaves the neutral icon for a name with more than one 'no' in it", () => {
    expect(deviceKind("Chrome no Android no Mac")).toBe("unknown");
  });

  it("still reads the kind of the server's own names, as typed", () => {
    expect(deviceKind(" Chrome no Android ")).toBe("phone");
    expect(deviceKind("Safari no Mac")).toBe("computer");
  });
});
