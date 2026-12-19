import { expect, it } from "vitest";
import { localNamespace } from "./namespace";

it("keeps the key that names the local database of existing devices", async () => {
  expect((await localNamespace("user-1", "org-1")).key).toBe(
    "c85faba19b72f0a351e5e68b4b8c442a"
  );
});
