// @vitest-environment happy-dom
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NewPasswordField } from "./new-password-field";

const noop = () => undefined;
const ID = "nova";

function describedBy(error: string | null): string | null {
  const html = renderToStaticMarkup(
    <NewPasswordField
      error={error}
      flagged={false}
      id={ID}
      label="Nova senha"
      name="password"
      onChange={noop}
      onToggle={noop}
      value=""
      visible={false}
    />
  );
  const input = new DOMParser()
    .parseFromString(html, "text/html")
    .getElementById(ID);
  return input?.getAttribute("aria-describedby") ?? null;
}

describe("aria-describedby do campo de senha nova", () => {
  it("sem erro, aponta para os requisitos e a força, nessa ordem", () => {
    expect(describedBy(null)).toBe(`${ID}-requirements ${ID}-strength`);
  });

  it("com erro, acrescenta o aviso de erro no fim", () => {
    expect(describedBy("Senha fraca.")).toBe(
      `${ID}-requirements ${ID}-strength ${ID}-error`
    );
  });
});
