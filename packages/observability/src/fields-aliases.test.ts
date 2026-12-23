import { describe, expect, it } from "vitest";
import { canonicalNameFor, isOpaqueId, opaqueIdFields } from "./fields";

/**
 * Written by hand, not read from `forbiddenAliases`: an entry that leaves the
 * list would leave a table built from it too. Unless the name is also another
 * spelling of a canonical one, the logger would then write the field under it
 * (a concrete URL under `url`, for one).
 */
const aliases: Readonly<Record<string, readonly string[]>> = {
  actorId: ["actor", "principalId", "userId", "user_id"],
  attempt: ["attemptCount", "attemptNumber", "attempts"],
  commandId: ["cmdId", "command_id", "commandID"],
  correlationId: ["corrId", "correlation_id", "correlationID"],
  deviceId: ["device_id", "deviceID"],
  durationMs: [
    "duration",
    "duration_ms",
    "durationMS",
    "elapsed",
    "elapsedMs",
    "latency",
    "latencyMs",
    "ms",
    "tookMs",
  ],
  errorClass: [
    "error_name",
    "errorKind",
    "errorName",
    "errorType",
    "exception",
  ],
  errorCode: ["code", "err_code", "errCode", "error_code"],
  eventId: ["event_id"],
  eventType: ["event_type", "type"],
  httpStatus: ["httpStatusCode", "statusCode", "status_code"],
  job: ["jobId", "jobName", "job_id"],
  lane: ["laneId"],
  messageId: ["message_id", "msgId"],
  method: ["httpMethod", "verb"],
  operation: ["action", "command", "op", "operationName"],
  organizationId: [
    "orgId",
    "orgID",
    "org_id",
    "organization",
    "organization_id",
    "tenant",
    "tenantId",
    "tenant_id",
  ],
  outcome: ["result", "resultStatus", "status"],
  queue: ["queueName", "queue_name"],
  requestId: ["reqId", "req_id", "request_id", "requestID"],
  route: ["path", "pathname", "url"],
  sqlState: ["pgCode", "sql_state", "sqlstate"],
};

describe("every forbidden alias", () => {
  it.each(
    Object.entries(aliases).flatMap(([canonical, names]) =>
      names.map((alias) => [alias, canonical] as const)
    )
  )("%s is to be written as %s", (alias, canonical) => {
    expect(canonicalNameFor(alias)).toBe(canonical);
  });
});

describe("another spelling of a canonical name that no alias lists", () => {
  it.each([
    ["http_status", "httpStatus"],
    ["HttpStatus", "httpStatus"],
    ["error_class", "errorClass"],
    ["Outcome", "outcome"],
    ["Route", "route"],
  ])("%s is to be written as %s", (spelling, canonical) => {
    expect(canonicalNameFor(spelling)).toBe(canonical);
  });
});

describe("the fields that take an opaque id only", () => {
  it("are all the id fields of the schema", () => {
    expect([...opaqueIdFields].sort()).toEqual([
      "actorId",
      "commandId",
      "correlationId",
      "deviceId",
      "eventId",
      "messageId",
      "organizationId",
      "requestId",
    ]);
  });

  it("take an id made of two ids joined by a colon", () => {
    expect(isOpaqueId("usr_1:req-2")).toBe(true);
  });
});
