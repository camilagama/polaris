import { describe, expect, it } from "vitest";
import {
  detailOf,
  hasConstraint,
  raised,
  sqlStateOf,
  violated,
} from "./database-refusal";

interface Wrapped {
  cause?: unknown;
  code?: unknown;
  constraint?: unknown;
  detail?: unknown;
  message?: string;
}

function wrapped(fields: Wrapped): Wrapped {
  return fields;
}

const MAX_CAUSE_READS = 50;

function cycle(first: Wrapped, second: Wrapped): Wrapped {
  let reads = 0;
  const link = (target: Wrapped) => () => {
    reads += 1;
    if (reads > MAX_CAUSE_READS) {
      throw new Error("the causes were followed around the loop again");
    }
    return target;
  };
  Object.defineProperty(first, "cause", { get: link(second) });
  Object.defineProperty(second, "cause", { get: link(first) });
  return first;
}

describe("raised", () => {
  it("is true when the SQLSTATE and the message are both the ones asked for", () => {
    const error = wrapped({
      code: "42501",
      message: "legal_acceptance_required",
    });

    expect(raised(error, "42501", "legal_acceptance_required")).toBe(true);
  });

  it("is false for the same SQLSTATE with another message, so a missing grant is not a refusal", () => {
    const error = wrapped({
      code: "42501",
      message: "permission denied for table organizations",
    });

    expect(raised(error, "42501", "legal_acceptance_required")).toBe(false);
  });

  it("is false for the same message with another SQLSTATE", () => {
    const error = wrapped({
      code: "23505",
      message: "legal_acceptance_required",
    });

    expect(raised(error, "42501", "legal_acceptance_required")).toBe(false);
  });

  it("finds the refusal two causes below the error the ORM throws", () => {
    const error = wrapped({
      cause: wrapped({
        cause: wrapped({
          code: "42501",
          message: "legal_acceptance_required",
        }),
        message: "driver wrapper",
      }),
      message: "Failed query: select ...",
    });

    expect(raised(error, "42501", "legal_acceptance_required")).toBe(true);
  });

  it("stops at the first error that has a five-letter code, even when a deeper cause is the refusal", () => {
    const error = wrapped({
      cause: wrapped({ code: "42501", message: "legal_acceptance_required" }),
      code: "08006",
      message: "connection failure",
    });

    expect(raised(error, "42501", "legal_acceptance_required")).toBe(false);
  });

  it("ignores a code that is not five characters long and keeps looking", () => {
    const error = wrapped({
      cause: wrapped({
        cause: wrapped({ code: "42501", message: "legal_acceptance_required" }),
        code: "4250",
        message: "short code",
      }),
      code: "ECONNRESET",
      message: "read ECONNRESET",
    });

    expect(raised(error, "42501", "legal_acceptance_required")).toBe(true);
  });

  it("ignores a code that is not a string", () => {
    const error = wrapped({
      cause: wrapped({ code: "42501", message: "legal_acceptance_required" }),
      code: 42_501,
      message: "legal_acceptance_required",
    });

    expect(raised(error, "42501", "legal_acceptance_required")).toBe(true);
  });

  it("ignores a code that is an array of five items, which has the length of a SQLSTATE", () => {
    const error = wrapped({
      cause: wrapped({ code: "42501", message: "legal_acceptance_required" }),
      code: ["4", "2", "5", "0", "1"],
      message: "legal_acceptance_required",
    });

    expect(raised(error, "42501", "legal_acceptance_required")).toBe(true);
  });

  it("is false, without hanging, when the causes loop back", () => {
    const error = cycle(
      { code: "ECONNRESET", message: "a" },
      { code: "X", message: "b" }
    );

    expect(raised(error, "42501", "legal_acceptance_required")).toBe(false);
  });

  it("is false when no error along the causes has a SQLSTATE", () => {
    const error = wrapped({
      cause: wrapped({ message: "inner" }),
      message: "outer",
    });

    expect(raised(error, "42501", "legal_acceptance_required")).toBe(false);
  });

  it("is false for null, a string and undefined", () => {
    expect(raised(null, "42501", "legal_acceptance_required")).toBe(false);
    expect(
      raised("legal_acceptance_required", "42501", "legal_acceptance_required")
    ).toBe(false);
    expect(raised(undefined, "42501", "legal_acceptance_required")).toBe(false);
  });
});

describe("hasConstraint", () => {
  it("finds the constraint on the error itself", () => {
    const error = wrapped({ code: "23505", constraint: "products_name_key" });

    expect(hasConstraint(error, "products_name_key")).toBe(true);
  });

  it("finds the constraint on a nested cause", () => {
    const error = wrapped({
      cause: wrapped({
        cause: wrapped({ code: "23505", constraint: "products_name_key" }),
        message: "driver",
      }),
      message: "Failed query",
    });

    expect(hasConstraint(error, "products_name_key")).toBe(true);
  });

  it("is false for another constraint", () => {
    const error = wrapped({
      cause: wrapped({ constraint: "customers_phone_key" }),
      code: "23505",
      constraint: "customers_email_key",
    });

    expect(hasConstraint(error, "products_name_key")).toBe(false);
  });

  it("goes past an error that has a SQLSTATE until it finds the constraint or runs out", () => {
    const error = wrapped({
      cause: wrapped({ constraint: "products_name_key" }),
      code: "23505",
      constraint: "customers_email_key",
    });

    expect(hasConstraint(error, "products_name_key")).toBe(true);
  });

  it("is false, without hanging, when the causes loop back", () => {
    const error = cycle(
      { constraint: "customers_email_key" },
      { constraint: "customers_phone_key" }
    );

    expect(hasConstraint(error, "products_name_key")).toBe(false);
  });

  it("is false for null, a string and undefined", () => {
    expect(hasConstraint(null, "products_name_key")).toBe(false);
    expect(hasConstraint("products_name_key", "products_name_key")).toBe(false);
    expect(hasConstraint(undefined, "products_name_key")).toBe(false);
  });
});

describe("sqlStateOf", () => {
  it("returns the code of the error itself", () => {
    expect(sqlStateOf(wrapped({ code: "23505" }))).toBe("23505");
  });

  it("returns the code of the first error that has a five-letter one", () => {
    const error = wrapped({
      cause: wrapped({
        cause: wrapped({ code: "23505" }),
        code: "40001",
      }),
      message: "Failed query",
    });

    expect(sqlStateOf(error)).toBe("40001");
  });

  it("ignores a code of another length and keeps looking", () => {
    const error = wrapped({
      cause: wrapped({ cause: wrapped({ code: "23505" }), code: "4000" }),
      code: "ECONNRESET",
    });

    expect(sqlStateOf(error)).toBe("23505");
  });

  it("is undefined when no error has a code", () => {
    const error = wrapped({
      cause: wrapped({ message: "inner" }),
      message: "outer",
    });

    expect(sqlStateOf(error)).toBeUndefined();
  });

  it("is undefined, without hanging, when the causes loop back", () => {
    const error = cycle({ code: "ECONNRESET" }, { code: "X" });

    expect(sqlStateOf(error)).toBeUndefined();
  });

  it("is undefined for null, a string and undefined", () => {
    expect(sqlStateOf(null)).toBeUndefined();
    expect(sqlStateOf("23505")).toBeUndefined();
    expect(sqlStateOf(undefined)).toBeUndefined();
  });
});

describe("detailOf", () => {
  it("returns the detail of the error that has the SQLSTATE", () => {
    const error = wrapped({
      code: "42501",
      detail: "version=3",
      message: "legal_acceptance_required",
    });

    expect(detailOf(error)).toBe("version=3");
  });

  it("returns the detail of the first error with a SQLSTATE, found along the causes", () => {
    const error = wrapped({
      cause: wrapped({
        cause: wrapped({ code: "23505", detail: "deeper" }),
        code: "42501",
        detail: "version=3",
      }),
      detail: "not the database",
      message: "Failed query",
    });

    expect(detailOf(error)).toBe("version=3");
  });

  it("is undefined when that error has no string detail, even if a deeper cause has one", () => {
    const error = wrapped({
      cause: wrapped({ code: "23505", detail: "deeper" }),
      code: "42501",
      detail: 3,
    });

    expect(detailOf(error)).toBeUndefined();
    expect(
      detailOf(
        wrapped({
          cause: wrapped({ code: "23505", detail: "deeper" }),
          code: "42501",
        })
      )
    ).toBeUndefined();
  });

  it("ignores a code of another length when looking for the error that has the detail", () => {
    const error = wrapped({
      cause: wrapped({ code: "42501", detail: "version=3" }),
      code: "ECONNRESET",
      detail: "not a SQLSTATE",
    });

    expect(detailOf(error)).toBe("version=3");
  });

  it("is undefined, without hanging, when the causes loop back", () => {
    const error = cycle(
      { code: "ECONNRESET", detail: "a" },
      { code: "X", detail: "b" }
    );

    expect(detailOf(error)).toBeUndefined();
  });

  it("is undefined for null, a string and undefined", () => {
    expect(detailOf(null)).toBeUndefined();
    expect(detailOf("version=3")).toBeUndefined();
    expect(detailOf(undefined)).toBeUndefined();
  });
});

describe("violated", () => {
  it("is true when the SQLSTATE and the constraint are both the ones asked for, down the causes", () => {
    const error = wrapped({
      cause: wrapped({
        cause: wrapped({ code: "23505", constraint: "customers_pkey" }),
        message: "driver",
      }),
      message: "Failed query",
    });

    expect(violated(error, "23505", "customers_pkey")).toBe(true);
  });

  it("is true for a constraint that is in the list", () => {
    const error = wrapped({
      cause: wrapped({ code: "23505", constraint: "product_variants_pkey" }),
    });

    expect(
      violated(error, "23505", ["products_pkey", "product_variants_pkey"])
    ).toBe(true);
  });

  it("is false when the constraint is right but the SQLSTATE is another (23503 against 23505)", () => {
    const error = wrapped({
      cause: wrapped({ code: "23503", constraint: "customers_pkey" }),
    });

    expect(violated(error, "23505", "customers_pkey")).toBe(false);
    expect(violated(error, "23505", ["customers_pkey"])).toBe(false);
  });

  it("is false when the SQLSTATE is right but the constraint is not in the list", () => {
    const error = wrapped({
      cause: wrapped({ code: "23505", constraint: "customers_email_key" }),
    });

    expect(violated(error, "23505", "customers_pkey")).toBe(false);
    expect(violated(error, "23505", ["products_pkey", "customers_pkey"])).toBe(
      false
    );
  });

  it("does not pair the SQLSTATE of one error with the constraint of another", () => {
    const error = wrapped({
      cause: wrapped({ constraint: "customers_pkey" }),
      code: "23505",
    });

    expect(violated(error, "23505", "customers_pkey")).toBe(false);
  });

  it("is false for an empty list and for an error without a constraint", () => {
    expect(
      violated(wrapped({ code: "23505", constraint: "a" }), "23505", [])
    ).toBe(false);
    expect(violated(wrapped({ code: "23505" }), "23505", "a")).toBe(false);
  });

  it("is false, without hanging, when the causes loop back", () => {
    const error = cycle(
      { code: "23503", constraint: "customers_email_key" },
      { code: "23505", constraint: "customers_phone_key" }
    );

    expect(violated(error, "23505", "customers_pkey")).toBe(false);
  });

  it("is false for null, a string and undefined", () => {
    expect(violated(null, "23505", "customers_pkey")).toBe(false);
    expect(violated("23505", "23505", "customers_pkey")).toBe(false);
    expect(violated(undefined, "23505", "customers_pkey")).toBe(false);
  });
});
