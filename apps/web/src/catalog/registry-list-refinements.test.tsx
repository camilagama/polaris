import type { CustomerReadModel } from "@polaris/contracts";
import { createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ResultNotice } from "@/ui/result-notice";
import { CustomerList } from "../customers/customer-list";
import { newCustomerSubject } from "../customers/customers-model";
import { ProductsHeader } from "./products-page-parts";
import { REGISTRY_LIST_WIDTH } from "./screen-parts";

const noop = () => undefined;
const regionRef = createRef<HTMLDivElement>();

const customer: CustomerReadModel = {
  anonymizedAt: null,
  archivedAt: null,
  createdAt: "2026-10-14T12:00:00.000Z",
  email: "ana.com.um.endereco.bem.longo@exemplo.com.br",
  id: "0199c2d0-0000-7000-8000-000000000061",
  name: "Ana Lima",
  notes: null,
  organizationId: "org",
  phone: "11900000001",
  status: "active",
  updatedAt: "2026-10-14T12:00:00.000Z",
  version: 1,
};

describe("a lista de cadastro", () => {
  it("limita a coluna a 56 rem, o nome e o menu ficam perto", () => {
    expect(REGISTRY_LIST_WIDTH).toBe("max-w-4xl");
    const html = renderToStaticMarkup(
      <CustomerList
        count="1 cliente"
        customers={[customer]}
        isLoading={false}
        isOffline={false}
        onAnonymize={noop}
        onArchive={noop}
        onEdit={noop}
        onRestore={noop}
        pendingAction={null}
        query=""
        status="active"
        syncStates={new Map()}
        today="2026-10-20"
        total={1}
        updateStates={new Map()}
      />
    );
    expect(html).toContain(`${REGISTRY_LIST_WIDTH}`);
    expect(html).toContain("data-list-block");
  });

  it("escreve o telefone e o e-mail em linhas próprias no celular, sem o ponto no fim da linha", () => {
    const html = renderToStaticMarkup(
      <CustomerList
        count="1 cliente"
        customers={[customer]}
        isLoading={false}
        isOffline={false}
        onAnonymize={noop}
        onArchive={noop}
        onEdit={noop}
        onRestore={noop}
        pendingAction={null}
        query=""
        status="active"
        syncStates={new Map()}
        today="2026-10-20"
        total={1}
        updateStates={new Map()}
      />
    );
    expect(html).toContain("flex flex-col");
    expect(html).toContain("min-[40rem]:flex-row");
    expect(html).not.toContain(" · ");
  });
});

describe("o aviso de um cadastro novo", () => {
  it("diz o nome até 30 letras e nenhum nome acima disso", () => {
    expect(newCustomerSubject("Ana Lima")).toBe("Cliente “Ana Lima”");
    expect(newCustomerSubject("a".repeat(30))).toBe(
      `Cliente “${"a".repeat(30)}”`
    );
    expect(newCustomerSubject("a".repeat(31))).toBe("Cliente");
  });

  it("conta pontos de código: um emoji vale um, não dois", () => {
    const withEmoji = `${"a".repeat(29)}😀`;
    expect(newCustomerSubject(withEmoji)).toBe(`Cliente “${withEmoji}”`);
    expect(newCustomerSubject(`${"a".repeat(30)}😀`)).toBe("Cliente");
  });

  it("escreve o texto do sucesso em tinta plena e o do aviso de dúvida no tom dele", () => {
    const success = renderToStaticMarkup(
      <ResultNotice
        notice="Cliente cadastrado."
        noticeAction={{ label: "Cadastrar outro", onClick: noop }}
        regionRef={regionRef}
      />
    );
    expect(success).toContain("text-foreground");
    const doubt = renderToStaticMarkup(
      <ResultNotice regionRef={regionRef} warning="Confira o nome." />
    );
    expect(doubt).not.toContain("text-foreground");
  });
});

describe("Importar planilha", () => {
  it("fica na linha do título, sob Novo produto no celular, e nunca depois da lista", () => {
    const html = renderToStaticMarkup(
      <ProductsHeader
        buttonRef={createRef()}
        importButtonRef={createRef()}
        isOffline={false}
        onImport={noop}
        onNew={noop}
        showNew
      />
    );
    const actions = html.indexOf("data-title-actions");
    expect(actions).toBeGreaterThan(-1);
    const inside = html.slice(actions);
    expect(inside.indexOf("Novo produto")).toBeGreaterThan(-1);
    expect(inside.indexOf("Importar planilha")).toBeGreaterThan(
      inside.indexOf("Novo produto")
    );
  });
});
