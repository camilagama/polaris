// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ContactGroup } from "./customer-form";

const noop = () => undefined;

afterEach(cleanup);

describe("a legenda do grupo de contato do cliente", () => {
  it("balanceia a última linha e mantém o nome do grupo", () => {
    render(
      <ContactGroup
        contactError={null}
        email=""
        onEmail={noop}
        onPhone={noop}
        phone=""
      />
    );
    const group = screen.getByRole("group", {
      name: "Telefone ou e-mail (um dos dois)",
    });
    const legend = group.querySelector("legend");
    expect(legend?.textContent).toBe("Telefone ou e-mail (um dos dois)");
    expect(legend?.classList.contains("text-pretty")).toBe(true);
  });
});
