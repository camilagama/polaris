// @vitest-environment happy-dom
import {
  MAX_CUSTOMER_EMAIL_LENGTH,
  MAX_CUSTOMER_NAME_LENGTH,
  MAX_CUSTOMER_NOTES_LENGTH,
  MAX_CUSTOMER_PHONE_LENGTH,
} from "@polaris/domain/customers/customer";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useCallback, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import type { CustomerDraft } from "./customer-draft";
import { CustomerForm } from "./customer-form";

const noop = () => undefined;
const keepFocus = () => true;

function Harness() {
  const [draft, setDraft] = useState<CustomerDraft>({
    email: "",
    name: "",
    notes: "",
    phone: "",
  });
  const handleChange = useCallback(
    (field: keyof CustomerDraft, value: string) =>
      setDraft((current) => ({ ...current, [field]: value })),
    []
  );
  return (
    <CustomerForm
      contactError={null}
      draft={draft}
      duplicateMatches={[]}
      editingCustomer={null}
      error={null}
      feedbackRef={null}
      finalFocus={keepFocus}
      isPending={false}
      notice={null}
      onCancel={noop}
      onChange={handleChange}
      onClosed={noop}
      onCreateAnyway={noop}
      onDismiss={noop}
      onSubmit={noop}
      onUseExisting={noop}
      open
    />
  );
}

const FIELDS = [
  { filler: "a", label: "Nome", limit: MAX_CUSTOMER_NAME_LENGTH },
  { filler: "1", label: "Telefone", limit: MAX_CUSTOMER_PHONE_LENGTH },
  { filler: "a", label: "E-mail", limit: MAX_CUSTOMER_EMAIL_LENGTH },
  { filler: "a", label: "Observações", limit: MAX_CUSTOMER_NOTES_LENGTH },
] as const;

afterEach(cleanup);

describe("os limites do formulário de cliente são os que o servidor aceita", () => {
  for (const { label, limit } of FIELDS) {
    it(`${label}: o atributo maxlength é ${limit}, o do domínio`, async () => {
      render(<Harness />);
      const field = await screen.findByLabelText(new RegExp(`^${label}`));
      expect(field.getAttribute("maxlength")).toBe(String(limit));
    });
  }

  // o user-event só aplica maxlength a tipos que ele lista, e "tel" não está entre eles
  for (const { label, limit, filler } of FIELDS.filter(
    (field) => field.label !== "Telefone"
  )) {
    it(`${label}: ${limit} caracteres cabem e o seguinte não entra`, async () => {
      const user = userEvent.setup();
      render(<Harness />);
      const field = await screen.findByLabelText(new RegExp(`^${label}`));
      await user.click(field);
      await user.paste(filler.repeat(limit));
      expect((field as HTMLInputElement).value).toHaveLength(limit);
      await user.paste(filler);
      expect((field as HTMLInputElement).value).toHaveLength(limit);
    });

    it(`${label}: colar ${limit + 500} caracteres deixa ${limit} no campo`, async () => {
      const user = userEvent.setup();
      render(<Harness />);
      const field = await screen.findByLabelText(new RegExp(`^${label}`));
      await user.click(field);
      await user.paste(filler.repeat(limit + 500));
      expect((field as HTMLInputElement).value).toBe(filler.repeat(limit));
    });
  }
});

const NOTES_LABEL = /^Observações/;
const SUBMIT_LABEL = /^Cadastrar cliente/;
const NOTES_LIMIT_TEXT =
  "Limite de 2.000 caracteres; o que passar disso não entra.";

describe("as Observações avisam ao chegar no limite, sem tratar como erro", () => {
  async function typeNotes(length: number) {
    const user = userEvent.setup();
    render(<Harness />);
    const field = (await screen.findByLabelText(
      NOTES_LABEL
    )) as HTMLTextAreaElement;
    await user.click(field);
    await user.paste("a".repeat(length));
    return { field, user };
  }

  it("com 1.999 caracteres não mostra aviso", async () => {
    const { field } = await typeNotes(MAX_CUSTOMER_NOTES_LENGTH - 1);
    expect(screen.queryByText(NOTES_LIMIT_TEXT)).toBeNull();
    expect(field.getAttribute("aria-describedby")).toBeNull();
  });

  it("com 2.000 caracteres mostra o texto exato abaixo do campo", async () => {
    const { field } = await typeNotes(MAX_CUSTOMER_NOTES_LENGTH);
    const hint = document.getElementById("customer-notes-hint");
    expect(hint?.textContent).toBe(NOTES_LIMIT_TEXT);
    expect(field.getAttribute("aria-describedby")).toBe("customer-notes-hint");
    expect(field.compareDocumentPosition(hint as Node)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
  });

  it("voltar a 1.999 tira o aviso", async () => {
    const { user } = await typeNotes(MAX_CUSTOMER_NOTES_LENGTH);
    expect(document.getElementById("customer-notes-hint")).not.toBeNull();
    await user.type(screen.getByLabelText(NOTES_LABEL), "{Backspace}");
    expect(document.getElementById("customer-notes-hint")).toBeNull();
    expect(screen.queryByText(NOTES_LIMIT_TEXT)).toBeNull();
  });

  it("o campo não fica inválido e o Salvar continua ligado", async () => {
    const { field } = await typeNotes(MAX_CUSTOMER_NOTES_LENGTH);
    expect(field.getAttribute("aria-invalid")).toBeNull();
    expect(field.closest("[data-invalid=true]")).toBeNull();
    const save = screen.getByRole("button", { name: SUBMIT_LABEL });
    expect((save as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a região role=status das Observações fica na árvore, vazia fora do limite e lida uma vez no limite", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const field = await screen.findByLabelText(NOTES_LABEL);
    const regionsText = () =>
      screen.getAllByRole("status").map((region) => region.textContent);
    expect(regionsText()).toContain("");
    expect(regionsText()).not.toContain(NOTES_LIMIT_TEXT);
    await user.click(field);
    await user.paste("a".repeat(MAX_CUSTOMER_NOTES_LENGTH));
    expect(regionsText()).toContain(NOTES_LIMIT_TEXT);
    expect(screen.getAllByRole("status")).toHaveLength(2);
    await user.type(field, "{Backspace}");
    expect(regionsText()).not.toContain(NOTES_LIMIT_TEXT);
    expect(screen.getAllByRole("status")).toHaveLength(2);
  });

  it("colar mais que o limite também avisa e o texto fica cortado em 2.000", async () => {
    const { field } = await typeNotes(MAX_CUSTOMER_NOTES_LENGTH + 500);
    expect(field.value).toHaveLength(MAX_CUSTOMER_NOTES_LENGTH);
    expect(document.getElementById("customer-notes-hint")?.textContent).toBe(
      NOTES_LIMIT_TEXT
    );
  });

  it("o limite avisado é o do domínio", () => {
    expect(MAX_CUSTOMER_NOTES_LENGTH).toBe(2000);
  });

  for (const { label, limit, filler } of FIELDS.filter(
    (field) => field.label !== "Observações" && field.label !== "Telefone"
  )) {
    it(`${label}: no limite não ganha aviso nem muda a região de status`, async () => {
      const user = userEvent.setup();
      render(<Harness />);
      const field = await screen.findByLabelText(new RegExp(`^${label}`));
      await user.click(field);
      await user.paste(filler.repeat(limit));
      expect(field.getAttribute("aria-describedby")).toBeNull();
      expect(document.getElementById("customer-notes-hint")).toBeNull();
      for (const region of screen.getAllByRole("status")) {
        expect(region.textContent).toBe("");
      }
    });
  }
});
