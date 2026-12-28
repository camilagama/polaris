// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../lib/current-organization", () => ({
  useCurrentOrganization: () => ({ organizationId: "org-a" }),
}));
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    paymentProfile: { list: () => Promise.resolve({ profiles: [] }) },
  },
}));
vi.mock("../lib/read-with-retry", () => ({
  readWithRetry: (read: () => Promise<unknown>) => read(),
}));

const { PaymentProfilesPage } = await import("./payment-profiles-page");

/** The `xl` height (at least) and padding on a phone, the common ones back from 760 px, the whole line under the title. */
const CREATE_BUTTON = [
  "h-auto",
  "min-h-ctl-xl",
  "whitespace-normal",
  "min-[47.5rem]:whitespace-nowrap",
  "min-[47.5rem]:min-h-0",
  "px-4",
  "min-[47.5rem]:h-ctl-md",
  "min-[47.5rem]:px-3",
  "min-[47.5rem]:has-data-[icon=inline-start]:pl-2.5",
  "w-full",
  "min-[47.5rem]:w-auto",
];

afterEach(cleanup);

describe("Nova forma de receber", () => {
  it("é xl no celular e volta à altura e ao respiro comuns a partir de 760 px", async () => {
    render(<PaymentProfilesPage />);

    const button = await screen.findByRole("button", {
      name: "Nova forma de receber",
    });

    expect(button.className.split(" ")).toEqual(
      expect.arrayContaining(CREATE_BUTTON)
    );
  });
});
