import { offlineSalePayloadSchema, polarisContract } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { STOCK_QUERY_MAX } from "../catalog/products-link-model";
import { MAX_PUBLIC_CONTACT_LENGTH } from "../catalog/public-catalog-model";
import { MAX_ORGANIZATION_NAME_LENGTH } from "../organization/organization-setup-model";
import { MAX_SALE_ADJUSTMENTS, MAX_SALE_ITEMS } from "../sales/sale-form-model";
import { HISTORY_QUERY_MAX } from "../sales/sale-history-model";

interface StandardSchema {
  "~standard": {
    validate: (value: unknown) => unknown;
  };
}

interface Issue {
  path?: readonly (PropertyKey | { key: PropertyKey })[];
}

const ORGANIZATION_ID = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const VARIANT_ID = "0f6a6a53-8d0f-4a52-8c1b-5d1a7a1d2f10";
const COMMAND_ID = "3c1f1d54-6a52-4d38-9e0a-1e3a1c4f7b21";
const INSTANT = "2026-01-15T12:00:00.000Z";

function inputSchemaOf(procedure: unknown): StandardSchema {
  const schema = (procedure as { "~orpc": { inputSchema?: StandardSchema } })[
    "~orpc"
  ].inputSchema;
  if (!schema) {
    throw new Error("procedure without input schema");
  }
  return schema;
}

async function issuePaths(
  schema: StandardSchema,
  value: unknown
): Promise<string[] | null> {
  const result = (await schema["~standard"].validate(value)) as {
    issues?: readonly Issue[];
  };
  if (!result.issues) {
    return null;
  }
  return result.issues.map((issue) =>
    (issue.path ?? [])
      .map((step) =>
        String(
          typeof step === "object" ? (step as { key: PropertyKey }).key : step
        )
      )
      .join(".")
  );
}

interface LimitCase {
  build: (size: number) => unknown;
  field: string;
  limit: number;
  name: string;
  schema: StandardSchema;
}

const text = (size: number) => "a".repeat(size);

const saleItem = {
  chargedUnitPrice: "10.00",
  listedUnitPrice: "10.00",
  quantity: 1,
  variantId: VARIANT_ID,
};

const saleAdjustment = {
  kind: "discount",
  value: { amount: "1.00", type: "fixed" },
};

const salePayment = {
  anticipationRequested: false,
  installmentPlan: null,
  installments: null,
  method: "cash",
};

function confirmBody(items: number, adjustments: number) {
  return {
    adjustments: Array.from({ length: adjustments }, () => saleAdjustment),
    commandId: COMMAND_ID,
    commandVersion: 1,
    items: Array.from({ length: items }, () => saleItem),
    occurredAt: INSTANT,
    organizationId: ORGANIZATION_ID,
    payment: salePayment,
    paymentProfile: null,
  };
}

function offlineBody(items: number, adjustments: number) {
  return {
    adjustments: Array.from({ length: adjustments }, () => saleAdjustment),
    items: Array.from({ length: items }, () => saleItem),
    occurredAt: INSTANT,
    payment: salePayment,
    paymentProfile: null,
    recordedAt: INSTANT,
  };
}

const confirmInput = inputSchemaOf(polarisContract.sale.confirm);
const offlineInput = offlineSalePayloadSchema as unknown as StandardSchema;

const CASES: LimitCase[] = [
  {
    build: (size) => ({
      organizationId: ORGANIZATION_ID,
      query: text(size),
    }),
    field: "query",
    limit: STOCK_QUERY_MAX,
    name: "busca do estoque (inventory.listBalances)",
    schema: inputSchemaOf(polarisContract.inventory.listBalances),
  },
  {
    build: (size) => ({
      customerQuery: text(size),
      organizationId: ORGANIZATION_ID,
    }),
    field: "customerQuery",
    limit: HISTORY_QUERY_MAX,
    name: "cliente do histórico de vendas (sale.list)",
    schema: inputSchemaOf(polarisContract.sale.list),
  },
  {
    build: (size) => ({
      organizationId: ORGANIZATION_ID,
      query: text(size),
    }),
    field: "query",
    limit: HISTORY_QUERY_MAX,
    name: "busca do histórico de vendas (sale.list)",
    schema: inputSchemaOf(polarisContract.sale.list),
  },
  {
    build: (size) => ({ name: text(size), timezone: "America/Sao_Paulo" }),
    field: "name",
    limit: MAX_ORGANIZATION_NAME_LENGTH,
    name: "nome da loja (organization.createInitial)",
    schema: inputSchemaOf(polarisContract.organization.createInitial),
  },
  {
    build: (size) => ({
      organizationId: ORGANIZATION_ID,
      publicName: "Loja",
      slug: "loja",
      whatsapp: text(size),
    }),
    field: "whatsapp",
    limit: MAX_PUBLIC_CONTACT_LENGTH,
    name: "WhatsApp do catálogo (publicCatalog.saveProfile)",
    schema: inputSchemaOf(polarisContract.publicCatalog.saveProfile),
  },
  {
    build: (size) => ({
      instagram: text(size),
      organizationId: ORGANIZATION_ID,
      publicName: "Loja",
      slug: "loja",
    }),
    field: "instagram",
    limit: MAX_PUBLIC_CONTACT_LENGTH,
    name: "Instagram do catálogo (publicCatalog.saveProfile)",
    schema: inputSchemaOf(polarisContract.publicCatalog.saveProfile),
  },
  {
    build: (size) => confirmBody(size, 0),
    field: "items",
    limit: MAX_SALE_ITEMS,
    name: "itens da venda (sale.confirm)",
    schema: confirmInput,
  },
  {
    build: (size) => confirmBody(1, size),
    field: "adjustments",
    limit: MAX_SALE_ADJUSTMENTS,
    name: "ajustes da venda (sale.confirm)",
    schema: confirmInput,
  },
  {
    build: (size) => offlineBody(size, 0),
    field: "items",
    limit: MAX_SALE_ITEMS,
    name: "itens da venda enviada sem conexão (offlineSalePayloadSchema)",
    schema: offlineInput,
  },
  {
    build: (size) => offlineBody(1, size),
    field: "adjustments",
    limit: MAX_SALE_ADJUSTMENTS,
    name: "ajustes da venda enviada sem conexão (offlineSalePayloadSchema)",
    schema: offlineInput,
  },
];

describe("limites da tela e do contrato", () => {
  describe.each(CASES)("$name", ({ build, field, limit, schema }) => {
    it("o contrato aceita no limite da tela", async () => {
      expect(await issuePaths(schema, build(limit))).toBeNull();
    });

    it("o contrato recusa um a mais, no campo do limite", async () => {
      expect(await issuePaths(schema, build(limit + 1))).toEqual([field]);
    });
  });
});
