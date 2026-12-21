import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NewPasswordField } from "./new-password-field";

const noop = () => undefined;
const INPUT_TAG = /<input\b[^>]*>/;
const DESCRIBED_BY = /aria-describedby="([^"]*)"/;

function describedByOf(error: string | null): string | null {
  const html = renderToStaticMarkup(
    <NewPasswordField
      error={error}
      flagged={false}
      id="nova"
      label="Nova senha"
      name="password"
      onChange={noop}
      onToggle={noop}
      value=""
      visible={false}
    />
  );
  const input = html.match(INPUT_TAG)?.[0] ?? "";
  return input.match(DESCRIBED_BY)?.[1] ?? null;
}

describe("o id do erro no aria-describedby da senha nova", () => {
  it("aponta para o erro só quando o FieldError aparece", () => {
    expect(describedByOf("Senha fraca")).toBe(
      "nova-requirements nova-strength nova-error"
    );
  });

  it.each([
    ["vazio", ""],
    ["nulo", null],
  ])("sem o erro quando ele é %s", (_name, error) => {
    expect(describedByOf(error)).toBe("nova-requirements nova-strength");
  });
});
