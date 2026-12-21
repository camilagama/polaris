import { afterEach, describe, expect, it, vi } from "vitest";
import {
  BRASILIA_TIMEZONE,
  defaultTimezone,
  initialTimezone,
} from "./organization-setup-model";

const realResolvedOptions = Intl.DateTimeFormat.prototype.resolvedOptions;

// Only resolvedOptions is spied: replacing Intl.DateTimeFormat itself would break isValidTimezone, which builds its own formatter.
function deviceZone(zone: string): void {
  vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockImplementation(
    function (this: Intl.DateTimeFormat) {
      return { ...realResolvedOptions.call(this), timeZone: zone };
    }
  );
}

describe("the zone the first access starts on", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("is the zone of the device when the list has it", () => {
    deviceZone("America/Manaus");
    expect(defaultTimezone()).toBe("America/Manaus");
    expect(initialTimezone()).toBe("America/Manaus");
  });

  it("maps a device zone with the same hour to the one in the list", () => {
    deviceZone("America/Porto_Velho");
    expect(defaultTimezone()).toBe("America/Porto_Velho");
    expect(initialTimezone()).toBe("America/Manaus");
  });

  it("is Brasília when the device says no zone", () => {
    deviceZone("");
    expect(defaultTimezone()).toBe(BRASILIA_TIMEZONE);
    expect(initialTimezone()).toBe(BRASILIA_TIMEZONE);
  });
});
