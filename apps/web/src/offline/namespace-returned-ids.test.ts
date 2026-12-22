import { describe, expect, it } from "vitest";
import { localNamespace } from "./namespace";

describe("the namespace that is handed back", () => {
  it("names the user and the organization it was built for, each in its own field", async () => {
    const namespace = await localNamespace("user-1", "org-9");

    expect(namespace.userId).toBe("user-1");
    expect(namespace.organizationId).toBe("org-9");
  });

  it("keeps the two fields apart when the ids swap places", async () => {
    const first = await localNamespace("ana", "loja");
    const second = await localNamespace("loja", "ana");

    expect([first.userId, first.organizationId]).toEqual(["ana", "loja"]);
    expect([second.userId, second.organizationId]).toEqual(["loja", "ana"]);
    expect(first.key).not.toBe(second.key);
  });
});
