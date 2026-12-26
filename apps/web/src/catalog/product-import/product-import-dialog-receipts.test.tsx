// @vitest-environment happy-dom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ImportRun, ImportStop } from "../product-import-send";
import {
  RECEIPT_TEMPLATE_NAME,
  receiptTemplateCsv,
} from "../stock-receipt-import/receipt-import-model";
import { importStepText } from "./import-frame";
import { ProductImportDialog } from "./product-import-dialog";

const SALES_DAY = new Date("2026-12-19T15:00:00Z");
const RECEIPTS = /^Dar entrada em produtos que já existem/;
const ONE_PRODUCT_BUTTON = /^Dar entrada em 1 produto$/;
const connection = { online: true };
const runImport = vi.fn();

vi.mock("../../lib/current-organization", () => {
  const organization = { role: "owner", timezone: "America/Sao_Paulo" };
  return {
    useCurrentOrganization: () => ({
      billingSelfService: true,
      organization,
      organizationId: "org-a",
    }),
  };
});
vi.mock("../../lib/orpc", () => ({
  orpcClient: {
    billing: { readPlan: vi.fn() },
    inventory: {
      listBalances: () =>
        Promise.resolve({
          entries: [
            {
              isDefaultVariant: true,
              movingAverageCost: "10.00",
              productId: "0199c2d0-0000-7000-8000-000000000001",
              productName: "Camiseta",
              productStatus: "active",
              quantity: 5,
              values: [],
              variantId: "0199c2d0-0000-7000-9000-000000000001",
              version: 1,
            },
          ],
          nextCursor: null,
        }),
    },
    product: { namesExisting: vi.fn() },
  },
}));
vi.mock("../../offline/runtime/runtime-context", () => ({
  useOfflineRuntime: () => null,
}));
vi.mock("../../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/browser-connection")>()),
  useConnectionOnline: () => connection.online,
}));
vi.mock("../product-import-send", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../product-import-send")>()),
  runImport: (run: ImportRun, options: RunOptions) => runImport(run, options),
}));

interface RunOptions {
  signal: AbortSignal;
}

const onClose = vi.fn();
const onClosed = vi.fn();

type Props = ComponentProps<typeof ProductImportDialog>;

function dialog(extra: Partial<Props> = {}) {
  return (
    <ProductImportDialog
      categories={[]}
      finalFocus={defaultFocus}
      onClose={onClose}
      onClosed={onClosed}
      onEntered={ignore}
      onShowProducts={ignore}
      open
      {...extra}
    />
  );
}

type User = ReturnType<typeof userEvent.setup>;

const defaultFocus = () => true;
const ignore = () => undefined;

function button(name: string | RegExp) {
  return screen.getByRole("button", { name });
}

async function chooseReceipts(user: User) {
  await user.click(screen.getByRole("radio", { name: RECEIPTS }));
}

async function chooseFile(user: User) {
  const file = new File(
    ["Nome;Quantidade;Custo de cada unidade\nCamiseta;3;10,00\n"],
    "reposicao.csv",
    { type: "text/csv" }
  );
  await user.upload(screen.getByLabelText("Escolher arquivo"), file);
}

async function toPreview(user: User) {
  await chooseReceipts(user);
  await chooseFile(user);
  await user.click(button("Ver a prévia"));
  await screen.findByText(importStepText("preview"));
}

/** A run that stays on its way until it is told to stop, as the real one does after the row in flight. */
function stopsWhenAsked(_run: ImportRun, options: RunOptions) {
  return new Promise<ImportStop>((resolve) => {
    options.signal.addEventListener("abort", () =>
      resolve({ kind: "aborted" })
    );
  });
}

beforeEach(() => {
  vi.useFakeTimers({ now: SALES_DAY, toFake: ["Date"] });
  connection.online = true;
  runImport.mockReset();
  runImport.mockResolvedValue({ kind: "done" });
  onClose.mockReset();
  onClosed.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Importar planilha: a entrada de estoque", () => {
  it("Baixar modelo, depois de escolher dar entrada, baixa o modelo da entrada", async () => {
    const user = userEvent.setup();
    const createObjectURL = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:x");
    const anchorClick = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);
    render(dialog());
    await chooseReceipts(user);

    await user.click(button("Baixar modelo"));

    const link = anchorClick.mock.contexts[0] as HTMLAnchorElement;
    expect(link.download).toBe(RECEIPT_TEMPLATE_NAME);
    const blob = createObjectURL.mock.calls[0]?.[0] as Blob;
    expect(await blob.text()).toBe(receiptTemplateCsv());
  });

  it("Como montar a planilha explica as colunas da entrada, não as do cadastro", async () => {
    const user = userEvent.setup();
    render(dialog());
    await chooseReceipts(user);

    await user.click(button("Como montar a planilha"));

    expect(
      screen.getByText("as três obrigatórias", { exact: false })
    ).toBeTruthy();
    expect(screen.queryByText("vira um produto", { exact: false })).toBeNull();
  });

  it("Voltar da prévia leva ao passo do arquivo, com o arquivo ainda escolhido", async () => {
    const user = userEvent.setup();
    render(dialog());
    await toPreview(user);

    await user.click(button("Voltar"));

    expect(screen.getByText("reposicao.csv")).toBeTruthy();
    expect(button("Ver a prévia")).toBeTruthy();
  });

  it("Parar depois desta linha diz que está parando e se desliga", async () => {
    const user = userEvent.setup();
    runImport.mockReturnValue(new Promise(() => undefined));
    render(dialog());
    await toPreview(user);
    await user.click(button(ONE_PRODUCT_BUTTON));

    await user.click(button("Parar depois desta linha"));

    expect(
      button("Parando depois desta linha…").getAttribute("aria-disabled")
    ).toBe("true");
  });

  it("se a conexão cai, para depois da linha a caminho e deixa o Continuar desligado", async () => {
    const user = userEvent.setup();
    runImport.mockImplementation(stopsWhenAsked);
    const { rerender } = render(dialog());
    await toPreview(user);
    await user.click(button(ONE_PRODUCT_BUTTON));

    connection.online = false;
    rerender(dialog());

    const resume = await screen.findByRole("button", {
      name: "Continuar de onde parou",
    });
    expect(resume.getAttribute("aria-disabled")).toBe("true");
    await user.click(resume);
    expect(runImport).toHaveBeenCalledTimes(1);
  });

  it("Concluir no resultado fecha o diálogo", async () => {
    const user = userEvent.setup();
    render(dialog());
    await toPreview(user);
    await user.click(button(ONE_PRODUCT_BUTTON));

    await user.click(await screen.findByRole("button", { name: "Concluir" }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("depois do resultado fechado, escolher dar entrada de novo começa sem o arquivo anterior", async () => {
    const user = userEvent.setup();
    const { rerender } = render(dialog());
    await toPreview(user);
    await user.click(button(ONE_PRODUCT_BUTTON));
    await screen.findByText(importStepText("result"));

    rerender(dialog({ open: false }));
    await waitFor(() => expect(onClosed).toHaveBeenCalled());
    rerender(dialog());
    await chooseReceipts(user);

    expect(screen.getByText(importStepText("file"))).toBeTruthy();
    expect(screen.getByText("Nenhum arquivo escolhido")).toBeTruthy();
  });

  it("Cancelar joga fora o arquivo da entrada", async () => {
    const user = userEvent.setup();
    const { rerender } = render(dialog());
    await chooseReceipts(user);
    await chooseFile(user);
    expect(screen.getByText("reposicao.csv")).toBeTruthy();

    await user.click(button("Cancelar"));
    rerender(dialog({ open: false }));
    await waitFor(() => expect(onClosed).toHaveBeenCalled());
    rerender(dialog());
    await chooseReceipts(user);

    expect(screen.getByText("Nenhum arquivo escolhido")).toBeTruthy();
    expect(screen.queryByText("reposicao.csv")).toBeNull();
  });
});
