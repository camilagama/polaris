import { describe, expect, it } from "vitest";
import { buttons, byId, byTag, FakeElement, visibleText } from "./test-dom";
import { flush, json, mount, OWNER, screenContext } from "./test-page";

/** Where an address of the access log may break: an IPv4 nowhere, an IPv6 only after a colon. */

/** The address cell of the first line, as the pieces between the places where it may break. */
function pieces(root: FakeElement): string[] {
  const [, , , cell] = byTag(byTag(root, "tbody")[0] as FakeElement, "td");
  const code = byTag(cell as FakeElement, "code")[0] as FakeElement;
  const found = [""];
  for (const node of code.childNodes) {
    if (node instanceof FakeElement) {
      expect(node.tagName).toBe("wbr");
      found.push("");
    } else {
      found[found.length - 1] += node.textContent;
    }
  }
  return found;
}

async function consulted(ip: string) {
  const { root } = await mount(
    [
      json({
        entries: [
          {
            event: "login_succeeded",
            id: "0199a0a0-0000-7000-8000-00000000c0de",
            ip,
            occurredAt: "2026-10-20T13:05:07.000Z",
            requestId: "req-1",
            userId: "user_abc-123",
          },
        ],
        next: null,
      }),
    ],
    json({ ...OWNER, capabilities: ["access_log:read", "platform:read"] }),
    undefined,
    screenContext({ screen: "registro" })
  );
  byId(root, "registro-processo").value = "0000001-55.2026.8.26.0100";
  byId(root, "registro-valor").value = "user_abc-123";
  byId(root, "registro-inicio").value = "2026-10-01";
  byId(root, "registro-fim").value = "2026-10-31";
  buttons(root, "Consultar")[0]?.click();
  await flush();
  return root;
}

describe("the address of an access", () => {
  it.each([
    ["203.0.113.10", ["203.0.113.10"]],
    ["2001:db8::1", ["2001:", "db8:", ":", "1"]],
    ["::ffff:203.0.113.10", [":", ":", "ffff:", "203.0.113.10"]],
  ])("%s reads whole and breaks only after a colon", async (ip, expected) => {
    const root = await consulted(ip);
    const found = pieces(root);

    expect(found.filter(Boolean)).toEqual(expected);
    expect(found.join("")).toBe(ip);
    expect(visibleText(root)).toContain(ip);
  });
});
