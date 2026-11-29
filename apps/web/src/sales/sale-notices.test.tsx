// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { OperationFailureNotice } from "./operation-failure-notice";
import {
  CustomerSaveError,
  type SaleCustomerLink,
} from "./sale-customer-panel";
import { SaleDraftBar } from "./sale-draft-bar";

const noop = () => undefined;
const LONG_NAME = "A".repeat(80);

const WRAP = "[overflow-wrap:anywhere]";

const descriptionOf = (alert: Element) =>
  alert.querySelector('[data-slot="alert-description"]');

const linkWith = (status: unknown, choosing = false) =>
  ({ choosing, status }) as unknown as SaleCustomerLink;

afterEach(cleanup);

describe("sales one-sentence notices", () => {
  it("breaks a customer name of 80 letters at any point and wears the circle of an error", () => {
    render(
      <CustomerSaveError
        link={linkWith({
          kind: "error",
          message: `Não foi possível vincular ${LONG_NAME}.`,
        })}
      />
    );
    const alert = screen.getByRole("alert");
    const description = descriptionOf(alert);
    expect(description?.textContent).toContain(LONG_NAME);
    expect(description?.className).toContain(WRAP);
    expect(alert.querySelector("svg.lucide-circle-alert")).not.toBeNull();
    expect(alert.querySelector("svg.lucide-triangle-alert")).toBeNull();
  });

  it("draws the failed operation as an error alert with the circle", () => {
    render(
      <OperationFailureNotice
        onDiscardCancel={noop}
        onDiscardConfirm={noop}
        onDiscardRequest={noop}
        submission={
          {
            failure: { message: `Falhou para ${LONG_NAME}.` },
            phase: "failed",
          } as never
        }
        warning="Aviso."
      />
    );
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(LONG_NAME);
    expect(descriptionOf(alert)?.className).toContain(WRAP);
    expect(alert.querySelector("svg.lucide-circle-alert")).not.toBeNull();
  });

  it("draws the cart notice as a warning with the triangle", () => {
    const { container } = render(
      <SaleDraftBar
        canClear
        count={{ lines: 1, units: 1 }}
        newDayNotice={null}
        notice="Preço de tabela atualizado para R$ 38,00."
        onClear={noop}
        open={false}
      />
    );
    const alert = container.querySelector('[data-slot="alert"]') as HTMLElement;
    expect(alert.getAttribute("role")).toBe("status");
    expect(alert.closest('[aria-live="polite"]')).not.toBeNull();
    expect(descriptionOf(alert)?.className).toContain(WRAP);
    expect(alert.querySelector("svg.lucide-triangle-alert")).not.toBeNull();
    expect(alert.querySelector("svg.lucide-circle-alert")).toBeNull();
  });
});
