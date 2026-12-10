import { describe, expect, it } from "vitest";
import { emailAppOrigin } from "./email-app-origin";

describe("emailAppOrigin", () => {
  it.each([
    ["https://app.exemplo.com/caminho", "https://app.exemplo.com"],
    [" https://x.com ", "https://x.com"],
    ["http://localhost:5173", "http://localhost:5173"],
    ["http://127.0.0.1:8787", "http://127.0.0.1:8787"],
  ])("aceita %j", (value, origin) => {
    expect(emailAppOrigin(value)).toBe(origin);
  });

  it.each([
    ["http://app.exemplo.com"],
    ["ftp://x"],
    ["não é url"],
    [undefined],
    [""],
  ])("recusa %j", (value) => {
    expect(emailAppOrigin(value)).toBeNull();
  });
});
