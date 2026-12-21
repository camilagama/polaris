import { describe, expect, it } from "vitest";
import {
  assertPlatformCapability,
  hasPlatformCapability,
  PLATFORM_CAPABILITIES,
  PLATFORM_ROLES,
  PlatformAuthorizationError,
  platformCapabilitiesForRole,
} from "./platform-capabilities";

describe("as listas de capacidade da plataforma não mudam em execução", () => {
  it("a lista de capacidades recusa acréscimo", () => {
    const list = PLATFORM_CAPABILITIES as unknown as string[];
    expect(() => list.push("tenant_data:erase")).toThrow(TypeError);
    expect(PLATFORM_CAPABILITIES).not.toContain("tenant_data:erase");
  });

  it("a lista de papéis recusa acréscimo", () => {
    const list = PLATFORM_ROLES as unknown as string[];
    expect(() => list.push("platform_guest")).toThrow(TypeError);
    expect(PLATFORM_ROLES).not.toContain("platform_guest");
  });

  it("a lista vazia de um papel desconhecido não aceita capacidade e continua vazia para o próximo", () => {
    const none = platformCapabilitiesForRole("nobody") as unknown as string[];
    expect(() => none.push("platform:read")).toThrow(TypeError);
    expect(hasPlatformCapability("someone-else", "platform:read")).toBe(false);
    expect(platformCapabilitiesForRole("someone-else")).toEqual([]);
  });
});

describe("a recusa da capacidade", () => {
  it("tem nome, mensagem e código próprios, para o log e o mapeamento do erro", () => {
    const error = (() => {
      try {
        assertPlatformCapability("nobody", "platform:read");
      } catch (caught) {
        return caught;
      }
      return null;
    })();
    expect(error).toBeInstanceOf(PlatformAuthorizationError);
    expect(error).toMatchObject({
      code: "platform_capability_denied",
      message: "platform_capability_denied",
      name: "PlatformAuthorizationError",
    });
  });
});
