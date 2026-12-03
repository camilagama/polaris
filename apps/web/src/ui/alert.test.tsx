import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Alert } from "./alert";
import { ResultAlert } from "./result-notice";

const ROLE = /\srole="/;

describe("Alert announce", () => {
  it("announces by default: alert for destructive, status for the rest", () => {
    expect(
      renderToStaticMarkup(<Alert variant="destructive">x</Alert>)
    ).toContain('role="alert"');
    expect(renderToStaticMarkup(<Alert variant="warning">x</Alert>)).toContain(
      'role="status"'
    );
    expect(renderToStaticMarkup(<Alert>x</Alert>)).toContain('role="status"');
  });

  it("announce false emits no role at all", () => {
    for (const variant of ["destructive", "warning", "default"] as const) {
      const html = renderToStaticMarkup(
        <Alert announce={false} variant={variant}>
          x
        </Alert>
      );
      expect(html).not.toMatch(ROLE);
    }
  });

  it("ResultAlert passes announce on and keeps the alert by default", () => {
    expect(
      renderToStaticMarkup(
        <ResultAlert announce={false} tone="error">
          x
        </ResultAlert>
      )
    ).not.toMatch(ROLE);
    expect(
      renderToStaticMarkup(<ResultAlert tone="error">x</ResultAlert>)
    ).toContain('role="alert"');
  });
});
