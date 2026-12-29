// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { NotFoundPage } from "./not-found-page";

afterEach(cleanup);

describe("the page not found, to a screen reader", () => {
  it("is a region named by its title, and does not interrupt with an alert", () => {
    render(<NotFoundPage pathname="/nada" />);
    expect(
      screen.getByRole("region", { name: "Página não encontrada" })
    ).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
