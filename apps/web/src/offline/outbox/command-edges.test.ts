import { describe, expect, it } from "vitest";
import {
  assertOutboxCommandInput,
  assertRejectionCode,
  InvalidOutboxCommandError,
  OUTBOX_MAX_PAYLOAD_BYTES,
  type OutboxCommandInput,
} from "./command";

const base: OutboxCommandInput = {
  baseVersion: null,
  commandId: "0199c2d0-0000-7000-8000-000000000001",
  deviceId: "0199c2d0-0000-7000-8000-0000000000d1",
  lease: "lease",
  organizationId: "org-1",
  payload: {},
  type: "sale.confirm",
};

function reasonOf(run: () => void): string | null {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(InvalidOutboxCommandError);
    return (error as InvalidOutboxCommandError).reason;
  }
  return null;
}

function reasonFor(change: Partial<OutboxCommandInput>): string | null {
  return reasonOf(() => assertOutboxCommandInput({ ...base, ...change }));
}

function nestedArrays(count: number): OutboxCommandInput["payload"] {
  let value: OutboxCommandInput["payload"] = [];
  for (let index = 1; index < count; index += 1) {
    value = [value];
  }
  return value;
}

function idWith(version: string, variant: string): string {
  return `0199c2d0-0000-${version}000-${variant}000-000000000001`;
}

const idFields = [
  ["commandId", "command_id"],
  ["deviceId", "device_id"],
] as const;

describe.each(idFields)(
  "%s: version and variant of the UUID",
  (field, reason) => {
    it.each(["1", "7", "8"])("accepts version %s", (version) => {
      expect(reasonFor({ [field]: idWith(version, "8") })).toBeNull();
    });

    it.each(["0", "9"])(`refuses version %s with ${reason}`, (version) => {
      expect(reasonFor({ [field]: idWith(version, "8") })).toBe(reason);
    });

    it.each(["8", "9", "a", "b", "A", "B"])("accepts variant %s", (variant) => {
      expect(reasonFor({ [field]: idWith("7", variant) })).toBeNull();
    });

    it.each(["7", "c"])(`refuses variant %s with ${reason}`, (variant) => {
      expect(reasonFor({ [field]: idWith("7", variant) })).toBe(reason);
    });
  }
);

describe("type: dotted lowercase segments, at least two", () => {
  it.each(["a.b", "sale.confirm", "sale.confirm.v2", "sale_x.confirm_2"])(
    "accepts %s",
    (type) => {
      expect(reasonFor({ type })).toBeNull();
    }
  );

  it.each(["sale.", ".sale", "sale..x", "sale.2x", "Sale.confirm", "sale-x.y"])(
    "refuses %j with type",
    (type) => {
      expect(reasonFor({ type })).toBe("type");
    }
  );
});

describe("organization_id and lease: size limits", () => {
  it("accepts an organizationId of 255 characters", () => {
    expect(reasonFor({ organizationId: "o".repeat(255) })).toBeNull();
  });

  it.each([256, 0])(
    "refuses an organizationId of %i characters with organization_id",
    (size) => {
      expect(reasonFor({ organizationId: "o".repeat(size) })).toBe(
        "organization_id"
      );
    }
  );

  it("accepts a lease of 4096 characters", () => {
    expect(reasonFor({ lease: "l".repeat(4096) })).toBeNull();
  });

  it.each([4097, 0])("refuses a lease of %i characters with lease", (size) => {
    expect(reasonFor({ lease: "l".repeat(size) })).toBe("lease");
  });
});

describe("base_version: null or a safe integer from 0", () => {
  it.each([null, 0, 1, Number.MAX_SAFE_INTEGER])(
    "accepts %s",
    (baseVersion) => {
      expect(reasonFor({ baseVersion })).toBeNull();
    }
  );

  it.each([-1, 1.5, Number.NaN, 2 ** 53, Number.MAX_SAFE_INTEGER + 3])(
    "refuses %s with base_version",
    (baseVersion) => {
      expect(reasonFor({ baseVersion })).toBe("base_version");
    }
  );
});

describe("payload_not_json: nesting depth", () => {
  it("accepts 33 nested arrays with an empty innermost one", () => {
    expect(reasonFor({ payload: nestedArrays(33) })).toBeNull();
  });

  it("refuses 34 nested arrays with payload_not_json", () => {
    expect(reasonFor({ payload: nestedArrays(34) })).toBe("payload_not_json");
  });
});

describe("payload_not_json: plain JSON only", () => {
  it.each([
    ["undefined value", { a: undefined }],
    ["Date", { a: new Date(0) }],
    ["Map", { a: new Map() }],
    ["Infinity", { a: Number.POSITIVE_INFINITY }],
    ["NaN inside an array", [Number.NaN]],
  ])("refuses %s", (_name, payload) => {
    expect(
      reasonFor({ payload: payload as OutboxCommandInput["payload"] })
    ).toBe("payload_not_json");
  });

  it("accepts an object without prototype", () => {
    const payload = Object.create(null) as Record<string, string>;
    payload.key = "value";
    expect(reasonFor({ payload })).toBeNull();
  });

  it("accepts an object nested in arrays", () => {
    expect(reasonFor({ payload: [[{ a: [1, "b", true, null] }]] })).toBeNull();
  });
});

describe("payload_too_large: canonical bytes, not characters", () => {
  const exact = OUTBOX_MAX_PAYLOAD_BYTES;
  const wrapper = '{"b":""}'.length;

  it("accepts a payload of exactly 262144 bytes", () => {
    expect(
      reasonFor({ payload: { b: "x".repeat(exact - wrapper) } })
    ).toBeNull();
  });

  it("refuses a payload of 262145 bytes with payload_too_large", () => {
    expect(reasonFor({ payload: { b: "x".repeat(exact - wrapper + 1) } })).toBe(
      "payload_too_large"
    );
  });

  it("accepts 131068 two-byte characters (262144 bytes)", () => {
    expect(
      reasonFor({ payload: { b: "é".repeat((exact - wrapper) / 2) } })
    ).toBeNull();
  });

  it("refuses 131069 two-byte characters, fewer characters than the limit, by bytes", () => {
    const characters = (exact - wrapper) / 2 + 1;
    expect(reasonFor({ payload: { b: "é".repeat(characters) } })).toBe(
      "payload_too_large"
    );
  });
});

describe("rejection_code: [a-z][a-z0-9_] up to 64 characters", () => {
  it.each(["a", "conflict", "a_1", `a${"b".repeat(63)}`])(
    "accepts %s",
    (code) => {
      expect(reasonOf(() => assertRejectionCode(code))).toBeNull();
    }
  );

  it.each([`a${"b".repeat(64)}`, "", "1abc", "_abc", "Abc", "a-b", "a b"])(
    "refuses %j with rejection_code",
    (code) => {
      expect(reasonOf(() => assertRejectionCode(code))).toBe("rejection_code");
    }
  );
});
