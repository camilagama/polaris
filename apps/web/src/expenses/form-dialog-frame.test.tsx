// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FormDialogFrame } from "./form-dialog-frame";

vi.mock("../lib/motion-level", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/motion-level")>()),
  useMotionLevel: () => "none" as const,
}));

afterEach(cleanup);

function frameOf(open: boolean, finalFocus: () => HTMLElement | true) {
  return {
    dialog: {
      onOpenChange: vi.fn(),
      onOpenChangeComplete: vi.fn(),
      open,
    },
    finalFocus,
  };
}

function Harness({
  form,
}: {
  form: Parameters<typeof FormDialogFrame>[0]["form"];
}) {
  return (
    <>
      <button id="origin" type="button">
        Origem
      </button>
      <FormDialogFrame form={form}>
        <p>Conteúdo do formulário</p>
      </FormDialogFrame>
    </>
  );
}

describe("FormDialogFrame", () => {
  it("does not show the content while closed", () => {
    render(<Harness form={frameOf(false, () => true)} />);
    expect(screen.queryByText("Conteúdo do formulário")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows the content inside a dialog while open", () => {
    render(<Harness form={frameOf(true, () => true)} />);
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("Conteúdo do formulário");
  });

  it("does not close on a click outside", async () => {
    const form = frameOf(true, () => true);
    render(<Harness form={form} />);
    await userEvent.click(document.body);
    expect(form.dialog.onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("gives the focus back to what finalFocus returns once closed", async () => {
    const origin = () => document.getElementById("origin") ?? true;
    const { rerender } = render(<Harness form={frameOf(true, origin)} />);
    rerender(<Harness form={frameOf(false, origin)} />);
    await vi.waitFor(() => {
      expect(document.activeElement).toBe(document.getElementById("origin"));
    });
  });
});
