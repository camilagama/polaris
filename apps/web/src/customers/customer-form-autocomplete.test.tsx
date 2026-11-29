// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { CustomerForm } from "./customer-form";

const noop = () => undefined;
const keepFocus = () => true;

afterEach(cleanup);

describe("o cadastro de cliente não pede ao navegador os dados do dono", () => {
  it("nome, telefone e e-mail do cliente escrevem autocomplete=off", async () => {
    render(
      <CustomerForm
        contactError={null}
        draft={{ email: "", name: "", notes: "", phone: "" }}
        duplicateMatches={[]}
        editingCustomer={null}
        error={null}
        feedbackRef={null}
        finalFocus={keepFocus}
        isPending={false}
        notice={null}
        onCancel={noop}
        onChange={noop}
        onClosed={noop}
        onCreateAnyway={noop}
        onDismiss={noop}
        onSubmit={noop}
        onUseExisting={noop}
        open
      />
    );
    const fields = await Promise.all(
      ["Nome", "Telefone", "E-mail"].map((label) =>
        screen.findByLabelText(label, { exact: false })
      )
    );
    expect(fields.map((field) => field.getAttribute("autocomplete"))).toEqual([
      "off",
      "off",
      "off",
    ]);
  });
});
