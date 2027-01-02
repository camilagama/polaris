// @vitest-environment happy-dom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useCustomerImport } from "../customers/customer-import/use-customer-import";
import { useProductImport } from "./product-import/use-product-import";
import { useReceiptImport } from "./stock-receipt-import/use-receipt-import";

vi.mock("../lib/current-organization", () => {
  const organization = { role: "owner", timezone: "America/Sao_Paulo" };
  return {
    useCurrentOrganization: () => ({
      billingSelfService: false,
      organization,
      organizationId: "org-a",
    }),
  };
});
vi.mock("../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: () => Promise.resolve(null) },
    customer: { list: () => Promise.resolve({ customers: [] }) },
    inventory: {
      listBalances: () => Promise.resolve({ entries: [], nextCursor: null }),
    },
    product: { namesExisting: () => Promise.resolve({ names: [] }) },
  },
}));
vi.mock("../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => null,
}));
vi.mock("../offline/runtime/use-local-workspace", () => ({
  useLocalWorkspace: () => null,
}));

afterEach(cleanup);

const categories: never[] = [];
const options = { onEntered: () => undefined, online: true };

type ImportHook = () => readonly [
  { fileProblem: string | null; reading: boolean },
  { chooseFile: (file: File | null) => void; readFile: () => void },
];

const IMPORTS = {
  Clientes: () => useCustomerImport(options),
  Entrada: () => useReceiptImport(options),
  Produtos: () => useProductImport({ ...options, categories }),
} satisfies Record<string, ImportHook>;

type ImportName = keyof typeof IMPORTS;

const EVERY_IMPORT = Object.keys(IMPORTS) as ImportName[];

/** What the step of the file says after reading this text; `null` when the file goes on to the preview. */
async function refusalOf(name: ImportName, text: string) {
  const { result, unmount } = renderHook<ReturnType<ImportHook>, unknown>(
    IMPORTS[name]
  );
  act(() => result.current[1].chooseFile(new File([text], "arquivo.csv")));
  act(() => result.current[1].readFile());
  await waitFor(() => expect(result.current[0].reading).toBe(false));
  const { fileProblem } = result.current[0];
  unmount();
  return fileProblem;
}

const different = (first: string, second: string) =>
  `As colunas “${first}” e “${second}” são o mesmo dado. Deixe só uma delas.`;
const twice = (name: string) =>
  `A coluna “${name}” aparece duas vezes no arquivo. Deixe só uma delas.`;
const openQuote = (line: number) =>
  `Uma aspa abre na linha ${line} e não fecha. Confira se o arquivo foi salvo como CSV.`;
const wideLine = (line: number) =>
  `A linha ${line} tem mais de 50 colunas. Confira se o arquivo foi salvo como CSV.`;
const OPEN_QUOTE_NO_LINE =
  "Uma aspa abre e não fecha no arquivo. Confira se ele foi salvo como CSV.";
const WIDE_LINE_NO_LINE =
  "Uma linha tem mais de 50 colunas. Confira se o arquivo foi salvo como CSV.";

const FIFTY_ONE_CELLS = ";".repeat(50);

describe("a coluna repetida diz quais são", () => {
  it.each<[ImportName, string, string]>([
    [
      "Produtos",
      "Nome;Quantidade;Estoque\nA;1;1",
      different("Quantidade", "Estoque"),
    ],
    [
      "Entrada",
      "Nome;Quantidade;Estoque;Custo\nA;1;1;1",
      different("Quantidade", "Estoque"),
    ],
    [
      "Clientes",
      "Nome;Telefone;Celular\nAna;1;2",
      different("Telefone", "Celular"),
    ],
    [
      "Clientes",
      "Nome;E-mail;Email\nAna;a@b.co;",
      different("E-mail", "Email"),
    ],
  ])("%s, com nomes diferentes: %j", async (name, text, sentence) => {
    expect(await refusalOf(name, text)).toBe(sentence);
  });

  it.each(EVERY_IMPORT)(
    "%s diz uma vez o nome que a leitura toma por igual, como está na primeira coluna",
    async (name) => {
      expect(await refusalOf(name, " NOME ;Telefone;nome*\nA;1;A")).toBe(
        twice("NOME")
      );
    }
  );

  it.each<[ImportName, string, string]>([
    [
      "Produtos",
      "Nome;Qtd;Estoque;Produto\nA;1;1;A",
      different("Qtd", "Estoque"),
    ],
    [
      "Entrada",
      "Nome;Qtd;Estoque;Produto;Custo\nA;1;1;A;1",
      different("Qtd", "Estoque"),
    ],
    [
      "Clientes",
      "Nome;Telefone;Celular;E-mail;Email\nAna;1;2;a@b.co;a@b.co",
      different("Telefone", "Celular"),
    ],
  ])("%s com mais de um par diz o primeiro", async (name, text, sentence) => {
    expect(await refusalOf(name, text)).toBe(sentence);
  });

  it.each<[ImportName, string, string]>([
    ["Produtos", "Quantidade", "Estoque"],
    ["Entrada", "Quantidade", "Estoque"],
    ["Clientes", "Telefone", "Celular"],
  ])("%s corta o nome longo como na prévia", async (name, first, second) => {
    const long = (text: string) => `${text}${"*".repeat(80)}`;
    expect(
      await refusalOf(name, `Nome;${long(first)};${long(second)}\nA;1;1`)
    ).toBe(
      different(`${long(first).slice(0, 60)}…`, `${long(second).slice(0, 60)}…`)
    );
  });

  it("a Entrada não recusa a coluna repetida que não usa", async () => {
    expect(
      await refusalOf(
        "Entrada",
        "Nome;Quantidade;Custo;Preço;Preço de venda\nA;1;1;2;2"
      )
    ).toBeNull();
  });
});

describe("a aspa solta e as colunas demais dizem a linha", () => {
  it.each(EVERY_IMPORT)("%s: aspa aberta na linha 2 e na 4", async (name) => {
    expect(await refusalOf(name, 'Nome;Telefone\n"Ana;1\n')).toBe(openQuote(2));
    expect(await refusalOf(name, 'Nome;Telefone\n"Ana";1\nB;2\n"C;3\n')).toBe(
      openQuote(4)
    );
  });

  it.each(EVERY_IMPORT)("%s: a linha com 51 colunas", async (name) => {
    expect(
      await refusalOf(name, `Nome;Telefone\nAna;1\n${FIFTY_ONE_CELLS}\n`)
    ).toBe(wideLine(3));
  });

  it.each(EVERY_IMPORT)(
    "%s: sem número quando uma aspa solta engoliu linhas antes do erro",
    async (name) => {
      // opens on line 3, closes on the quote of line 6; the one of line 7 stays open
      const text =
        'Nome;Telefone\nAna;1\n"Bia;2\nCai;3\nDea;4\nEli";5\nFla;"6\n';
      expect(await refusalOf(name, text)).toBe(OPEN_QUOTE_NO_LINE);
    }
  );

  it.each(
    EVERY_IMPORT.flatMap((name) =>
      ["\n", "\r\n", "\r"].map((lineBreak) => [name, lineBreak] as const)
    )
  )(
    "%s: sem número nas colunas demais depois de uma célula com a quebra %j",
    async (name, lineBreak) => {
      const text = `Nome;Telefone\n"A${lineBreak}na";1\n${FIFTY_ONE_CELLS}\n`;
      expect(await refusalOf(name, text)).toBe(WIDE_LINE_NO_LINE);
    }
  );
});
