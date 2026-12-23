import { describe, expect, it } from "vitest";
import {
  createApi,
  giveAccess,
  readCustomers,
  revealField,
  sendClosureNotice,
  sendProviderCommand,
} from "./api";

const CASE = "0199a0a0-0000-7000-8000-00000000c0de";
const STORE = "0199a0a0-0000-7000-8000-0000000000a1";
const GRANT = "0199a0a0-0000-7000-8000-0000000000b1";
const CUSTOMER = "0199a0a0-0000-7000-8000-0000000000c1";

const answering = (body: unknown) =>
  createApi(() => Promise.resolve(Response.json(body)));

const failed = { ok: false, problem: "failed" };

const customer = {
  archived: false,
  email: null,
  hasNotes: false,
  id: CUSTOMER,
  name: "Cliente",
  phone: null,
};

describe("an answer that is not what the route promises is a failure, never data", () => {
  it("does not take a closure notice with an empty id as done", async () => {
    const outcome = await sendClosureNotice(
      answering({ dismissed: false, noticeId: "", reissue: 1 }),
      CASE,
      STORE,
      { kind: "reissue" }
    );

    expect(outcome).toEqual({ kind: "problem", problem: "failed" });
  });

  it("does not take an access whose end is not a date", async () => {
    const answer = await giveAccess(
      answering({ expiresAt: "em breve", id: GRANT }),
      CASE,
      15
    );

    expect(answer).toEqual(failed);
  });

  it.each([
    ["a phone that is not text", { phone: 11_999_999_999 }],
    ["an archived mark that is not yes or no", { archived: "false" }],
  ])("does not list a customer with %s", async (_, wrong) => {
    const answer = await readCustomers(
      answering({ customers: [{ ...customer, ...wrong }], next: null }),
      CASE,
      null
    );

    expect(answer).toEqual(failed);
  });

  it("does not follow a next page cursor that is not an id", async () => {
    const answer = await readCustomers(
      answering({ customers: [customer], next: "proxima" }),
      CASE,
      null
    );

    expect(answer).toEqual(failed);
  });

  it("does not show a revealed value that is not text", async () => {
    const answer = await revealField(
      answering({ customerId: CUSTOMER, field: "phone", value: 11 }),
      CASE,
      CUSTOMER,
      "phone"
    );

    expect(answer).toEqual(failed);
  });
});

describe("a full page of customers", () => {
  it("lists all 50 the server may send at once", async () => {
    const customers = Array.from({ length: 50 }, () => customer);

    const answer = await readCustomers(
      answering({ customers, next: null }),
      CASE,
      null
    );

    expect(answer).toEqual({ data: { customers, next: null }, ok: true });
  });
});

describe("a provider command's outcome is recorded only when the server says so", () => {
  it.each([
    ["says nothing", {}, false],
    ["says something that is not true", { outcomeRecorded: "sim" }, false],
    ["says false", { outcomeRecorded: false }, false],
    ["says true", { outcomeRecorded: true }, true],
  ])("when the server %s", async (_, said, outcomeRecorded) => {
    const outcome = await sendProviderCommand(
      answering({ result: "cancelled", ...said }),
      "/api/comando",
      {}
    );

    expect(outcome).toEqual({
      kind: "result",
      outcomeRecorded,
      result: "cancelled",
    });
  });
});
