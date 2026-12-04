// @vitest-environment happy-dom
import type { ProductImportRowResult } from "@polaris/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LimitHelpView } from "../../subscription/limit-help-model";
import { failedImportCsv } from "../product-import-failed-csv";
import type {
  ImportReadyRow,
  ImportRefusedRow,
  ImportSourceCells,
} from "../product-import-rows";
import { createImportRun, type ImportRun } from "../product-import-send";
import { type ImportPlan, resultFailedRows } from "./import-model";
import { ImportResultStep } from "./import-result-step";

const BLOB_KEPT_MS = 60_000;
const ASK_OWNER = "Fale com o dono da loja para mudar o plano.";
const STOCK_SAME_DAY = "Estoque de abertura lançado com a data de hoje.";
const STOCK_EACH_DAY =
  "Estoque de abertura lançado com a data do dia em que cada linha entrou.";
const FAILED_FILE = "linhas-que-nao-entraram.csv";
const CSV_BUTTON = /CSV/;
const LINE_BREAK = /\r?\n/;

const urlOriginals = {
  createObjectURL: URL.createObjectURL,
  revokeObjectURL: URL.revokeObjectURL,
};

const onAnother = vi.fn();
const onShowProducts = vi.fn();
const createObjectURL = vi.fn((_blob: Blob) => "blob:resultado");
const revokeObjectURL = vi.fn();

interface Click {
  connected: boolean;
  download: string;
  href: string;
}
const clicks: Click[] = [];

beforeEach(() => {
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = revokeObjectURL;
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement
  ) {
    clicks.push({
      connected: this.isConnected,
      download: this.download,
      href: this.href,
    });
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  onAnother.mockReset();
  onShowProducts.mockReset();
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();
  clicks.length = 0;
  URL.createObjectURL = urlOriginals.createObjectURL;
  URL.revokeObjectURL = urlOriginals.revokeObjectURL;
});

function cells(name: string): ImportSourceCells {
  return {
    category: "",
    description: "",
    listPrice: "10,00",
    name,
    quantity: "",
    unitCost: "",
  };
}

function ready(
  rowNumber: number,
  name: string,
  initialStock: ImportReadyRow["initialStock"] = null
): ImportReadyRow {
  return {
    categoryId: null,
    description: null,
    initialStock,
    listPrice: "10.00",
    name,
    rowNumber,
    source: cells(name),
  };
}

function refused(rowNumber: number, name: string): ImportRefusedRow {
  return {
    errors: [{ column: "listPrice", message: "Preço inválido." }],
    rowNumber,
    source: cells(name),
  };
}

function planOf(
  rows: readonly ImportReadyRow[],
  refusedRows: readonly ImportRefusedRow[] = []
): ImportPlan {
  const sources = new Map<number, ImportSourceCells>();
  for (const row of rows) {
    sources.set(row.rowNumber, row.source);
  }
  for (const row of refusedRows) {
    sources.set(row.rowNumber, row.source);
  }
  return {
    aliasedHeaders: [],
    categoryWarningRows: new Set(),
    duplicates: [],
    existing: [],
    ignoredHeaders: [],
    overLimit: [],
    refused: refusedRows,
    room: null,
    sources,
    toSend: rows,
    total: rows.length + refusedRows.length,
  };
}

const PRODUCT_ID = "0190f1a0-0000-7000-8000-000000000001";

function answer(
  run: ImportRun,
  rowNumber: number,
  status: ProductImportRowResult["status"]
) {
  if (status === "created" || status === "repeated") {
    run.results.set(rowNumber, { productId: PRODUCT_ID, rowNumber, status });
  } else if (status === "exists_by_name" || status === "limit_reached") {
    run.results.set(rowNumber, { rowNumber, status });
  } else {
    throw new Error(`status sem atalho: ${status}`);
  }
}

function runOf(rows: readonly ImportReadyRow[]): ImportRun {
  const ids = Array.from({ length: rows.length * 3 + 1 }, (_, i) => `id-${i}`);
  return createImportRun(rows, () => ids.shift() ?? "id-extra");
}

function draw(
  props: {
    limitHelp?: LimitHelpView | null;
    plan: ImportPlan;
    run: ImportRun | null;
    sameDay?: boolean;
  } = { plan: planOf([]), run: null }
) {
  return render(
    <ImportResultStep
      bodyRef={createRef<HTMLDivElement>()}
      limitHelp={props.limitHelp ?? null}
      offline={null}
      onAnother={onAnother}
      onShowProducts={onShowProducts}
      plan={props.plan}
      run={props.run}
      sameDay={props.sameDay ?? true}
    />
  );
}

function twoEntered() {
  const rows = [ready(2, "Camiseta"), ready(3, "Caneca")];
  const run = runOf(rows);
  answer(run, 2, "created");
  answer(run, 3, "repeated");
  return { plan: planOf(rows), run };
}

function nobodyEntered() {
  const rows = [ready(2, "Camiseta")];
  const run = runOf(rows);
  answer(run, 2, "exists_by_name");
  return { plan: planOf(rows), run };
}

function mixed() {
  const rows = [
    ready(3, "Já existia"),
    ready(4, "Sem resposta"),
    ready(5, "Entrou"),
  ];
  const run = runOf(rows);
  answer(run, 3, "exists_by_name");
  answer(run, 5, "created");
  return { plan: planOf(rows, [refused(2, "Recusada")]), run };
}

function nobodyEnteredWithFailures() {
  const rows = [ready(3, "Sem resposta")];
  const run = runOf(rows);
  return { plan: planOf(rows, [refused(2, "Recusada")]), run };
}

function oneUnconfirmed() {
  const rows = [ready(2, "Entrou"), ready(3, "Sem resposta")];
  const run = runOf(rows);
  answer(run, 2, "created");
  return { plan: planOf(rows), run };
}

function oneRefused() {
  const rows = [ready(3, "Entrou")];
  const run = runOf(rows);
  answer(run, 3, "created");
  return { plan: planOf(rows, [refused(2, "Recusada")]), run };
}

function statusRegion(): HTMLElement {
  return screen.getByRole("status");
}

function rowsOfFailedTable(): HTMLElement[] {
  const table = screen.getByRole("table", { name: "Linhas que não entraram" });
  return within(table).getAllByRole("row").slice(1);
}

async function download(): Promise<{ blob: Blob; text: string }> {
  const [blob] = createObjectURL.mock.calls[0] ?? [];
  if (blob === undefined) {
    throw new Error("o CSV não foi gerado");
  }
  return { blob, text: await blob.text() };
}

describe("ImportResultStep: o que entrou", () => {
  it("RS-1: com 2 produtos, o status diz quantos e o ícone é o de ok", () => {
    draw(twoEntered());
    const region = statusRegion();
    expect(region.textContent).toContain("Importamos 2 produtos.");
    const icon = region.querySelector("svg");
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
    expect(icon?.getAttribute("class")).toContain("lucide-circle-check");
    expect(icon?.getAttribute("class")).not.toContain("lucide-circle-alert");
  });

  it("RS-1: com nenhum produto, o status diz isso e o ícone é o de alerta", () => {
    draw(nobodyEntered());
    const region = statusRegion();
    expect(region.textContent).toContain("Nenhum produto foi importado.");
    const icon = region.querySelector("svg");
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
    expect(icon?.getAttribute("class")).toContain("lucide-circle-alert");
    expect(icon?.getAttribute("class")).not.toContain("lucide-circle-check");
  });
});

describe("ImportResultStep: os botões do rodapé", () => {
  it("RS-2: Ver os produtos leva a contagem de quem entrou", () => {
    draw(twoEntered());
    fireEvent.click(screen.getByRole("button", { name: "Ver os produtos" }));
    expect(onShowProducts).toHaveBeenCalledTimes(1);
    expect(onShowProducts).toHaveBeenCalledWith(2);
  });

  it("RS-2: com nenhum que entrou, leva 0 mesmo havendo linhas que não entraram", () => {
    draw(nobodyEnteredWithFailures());
    expect(rowsOfFailedTable()).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Ver os produtos" }));
    expect(onShowProducts).toHaveBeenCalledWith(0);
  });

  it("RS-2: a contagem não soma as linhas que não entraram", () => {
    draw(oneUnconfirmed());
    fireEvent.click(screen.getByRole("button", { name: "Ver os produtos" }));
    expect(onShowProducts).toHaveBeenCalledWith(1);
  });

  it("RS-2: Importar outro arquivo chama onAnother e não onShowProducts", () => {
    draw(twoEntered());
    fireEvent.click(
      screen.getByRole("button", { name: "Importar outro arquivo" })
    );
    expect(onAnother).toHaveBeenCalledTimes(1);
    expect(onShowProducts).not.toHaveBeenCalled();
  });
});

describe("ImportResultStep: o que não entrou", () => {
  it("RS-3: recusada, já existia e sem resposta: 2 linhas na tabela e 3 frases no status", () => {
    draw(mixed());
    const rows = rowsOfFailedTable();
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toContain("Recusada");
    expect(rows[0]?.textContent).toContain("Erro");
    expect(rows[1]?.textContent).toContain("Sem resposta");
    expect(rows[1]?.textContent).toContain("Não confirmada");
    expect(screen.queryByText("Já existia")).toBeNull();
    expect(statusRegion().querySelectorAll("p")).toHaveLength(4);
    const text = statusRegion().textContent ?? "";
    expect(text).toContain("1 linha não entrou.");
    expect(text).toContain("1 já estava na loja e ficou como estava.");
    expect(text).toContain(
      "1 linha não foi confirmada: confira na lista de produtos antes de enviar de novo."
    );
  });

  it("RS-3: sem nenhuma falha, não há tabela, botão do CSV nem os dois parágrafos", () => {
    draw(twoEntered());
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("button", { name: CSV_BUTTON })).toBeNull();
    const region = statusRegion();
    expect(region.querySelectorAll("p")).toHaveLength(1);
    expect(region.textContent).not.toContain("não entrou");
    expect(region.textContent).not.toContain("já estava");
    expect(region.textContent).not.toContain("não foi confirmada");
    expect(region.textContent).not.toContain("não foram confirmadas");
  });

  it("RS-3: só a linha que já existia não é falha: sem tabela nem botão, e o status a diz", () => {
    draw(nobodyEntered());
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("button", { name: CSV_BUTTON })).toBeNull();
    expect(statusRegion().textContent).toContain(
      "1 já estava na loja e ficou como estava."
    );
  });
});

describe("ImportResultStep: o CSV das linhas que não entraram", () => {
  it("RS-4: o botão diz quantas linhas, e que são para conferir quando uma ficou sem resposta", () => {
    draw(mixed());
    expect(
      screen.getByRole("button", {
        name: "Baixar as 2 linhas para conferir (CSV)",
      })
    ).toBeTruthy();
  });

  it("RS-4: com uma só linha sem resposta, o botão diz que é para conferir, no singular", () => {
    draw(oneUnconfirmed());
    expect(
      screen.getByRole("button", {
        name: "Baixar a linha para conferir (CSV)",
      })
    ).toBeTruthy();
  });

  it("RS-4: com só uma linha com erro, o botão diz que ela falhou", () => {
    draw(oneRefused());
    expect(
      screen.getByRole("button", { name: "Baixar a linha que falhou (CSV)" })
    ).toBeTruthy();
  });

  it("RS-4: o clique gera o Blob CSV, baixa com o nome fixo e o texto é o das linhas que falharam", async () => {
    const { plan, run } = mixed();
    draw({ plan, run });
    fireEvent.click(
      screen.getByRole("button", {
        name: "Baixar as 2 linhas para conferir (CSV)",
      })
    );
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const { blob, text } = await download();
    expect(blob.type).toBe("text/csv;charset=utf-8");
    expect(clicks).toEqual([
      { connected: true, download: FAILED_FILE, href: "blob:resultado" },
    ]);
    expect(document.querySelector("a[download]")).toBeNull();
    expect(text).toBe(failedImportCsv(resultFailedRows(plan, run)));
    expect(text).toContain("Recusada");
    expect(text).toContain("Sem resposta");
    expect(text).not.toContain("Já existia");
    expect(text).not.toContain("Entrou");
  });

  it("RS-4: uma célula que começa como fórmula não sai crua no arquivo", async () => {
    const formula = '=HYPERLINK("http://x.test")';
    const rows = [ready(2, formula)];
    const run = runOf(rows);
    const plan = planOf(rows);
    draw({ plan, run });
    fireEvent.click(screen.getByRole("button", { name: CSV_BUTTON }));
    const { text } = await download();
    expect(text).toContain(`'${formula.replaceAll('"', '""')}`);
    for (const line of text.split(LINE_BREAK)) {
      expect(line.startsWith("=")).toBe(false);
      expect(line).not.toContain(',"=HYPERLINK');
      expect(line).not.toContain(",=HYPERLINK");
    }
  });

  it("RS-4: o endereço do Blob só é devolvido aos 60 s", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    draw(oneRefused());
    fireEvent.click(screen.getByRole("button", { name: CSV_BUTTON }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(BLOB_KEPT_MS - 1);
    });
    expect(revokeObjectURL).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:resultado");
  });
});

describe("ImportResultStep: o estoque de abertura", () => {
  const stock = { quantity: 3, unitCost: "4.00" };

  function withStock(status: "created" | "exists_by_name") {
    const rows = [ready(2, "Com estoque", stock)];
    const run = runOf(rows);
    answer(run, 2, status);
    return { plan: planOf(rows), run };
  }

  it("RS-5: no mesmo dia, a frase diz a data de hoje", () => {
    draw({ ...withStock("created"), sameDay: true });
    expect(screen.getByText(STOCK_SAME_DAY)).toBeTruthy();
    expect(screen.queryByText(STOCK_EACH_DAY)).toBeNull();
  });

  it("RS-5: atravessou a meia-noite, a frase diz o dia de cada linha", () => {
    draw({ ...withStock("created"), sameDay: false });
    expect(screen.getByText(STOCK_EACH_DAY)).toBeTruthy();
    expect(screen.queryByText(STOCK_SAME_DAY)).toBeNull();
  });

  it("RS-5: sem linha com quantidade que entrou, a frase não aparece", () => {
    draw({ ...withStock("exists_by_name"), sameDay: true });
    expect(screen.queryByText(STOCK_SAME_DAY)).toBeNull();
    expect(screen.queryByText(STOCK_EACH_DAY)).toBeNull();
    cleanup();
    draw({ ...twoEntered(), sameDay: false });
    expect(screen.queryByText(STOCK_SAME_DAY)).toBeNull();
    expect(screen.queryByText(STOCK_EACH_DAY)).toBeNull();
  });
});

describe("ImportResultStep: o limite do plano", () => {
  const help: LimitHelpView = { action: "ask_owner", usage: null };

  it("RS-6: com limit_reached, o que acompanha o limite aparece", () => {
    const rows = [ready(2, "Entrou"), ready(3, "Parou no limite")];
    const run = runOf(rows);
    answer(run, 2, "created");
    answer(run, 3, "limit_reached");
    draw({ limitHelp: help, plan: planOf(rows), run });
    expect(screen.getByText(ASK_OWNER)).toBeTruthy();
  });

  it("RS-6: sem limit_reached, não aparece mesmo com o limitHelp passado", () => {
    draw({ ...mixed(), limitHelp: help });
    expect(screen.queryByText(ASK_OWNER)).toBeNull();
    cleanup();
    draw({ ...twoEntered(), limitHelp: help });
    expect(screen.queryByText(ASK_OWNER)).toBeNull();
  });
});
