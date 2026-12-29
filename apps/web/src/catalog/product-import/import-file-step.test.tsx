// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IMPORT_MAX_ROWS } from "../product-import-csv";
import {
  IMPORT_PICK_BUTTON_ID,
  IMPORT_PREVIEW_REASON_ID,
  ImportFileStep,
} from "./import-file-step";
import { IMPORT_OFFLINE_ID } from "./import-frame";
import { importTemplateCsv } from "./import-model";

const FILE_NAME_ID = "product-import-file-name";
const PREVIEW = "Ver a prévia";
const READING = "Lendo o arquivo…";
const HINT = "CSV, até 500 linhas e 1 MB. O arquivo não é guardado.";
const ONLY_ACCEPTED_ROWS = /só as linhas aceitas/;

const urlOriginals = {
  createObjectURL: URL.createObjectURL,
  revokeObjectURL: URL.revokeObjectURL,
};

const onCancel = vi.fn();
const onChoose = vi.fn();
const onRead = vi.fn();
const createObjectURL = vi.fn((_blob: Blob) => "blob:x");
const revokeObjectURL = vi.fn();
const anchorClick = vi.fn();

beforeEach(() => {
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = revokeObjectURL;
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(
    anchorClick
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  onCancel.mockReset();
  onChoose.mockReset();
  onRead.mockReset();
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();
  anchorClick.mockReset();
  URL.createObjectURL = urlOriginals.createObjectURL;
  URL.revokeObjectURL = urlOriginals.revokeObjectURL;
});

function draw(
  props: {
    fileName?: string | null;
    online?: boolean;
    problem?: string | null;
    reading?: boolean;
  } = {}
) {
  return render(
    <ImportFileStep
      bodyRef={createRef<HTMLDivElement>()}
      fileName={props.fileName ?? null}
      offline={<p id={IMPORT_OFFLINE_ID}>sem conexão</p>}
      onCancel={onCancel}
      onChoose={onChoose}
      online={props.online ?? true}
      onRead={onRead}
      problem={props.problem ?? null}
      reading={props.reading ?? false}
    />
  );
}

function fileInput(container: HTMLElement): HTMLInputElement {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) {
    throw new Error("sem o controle de arquivo");
  }
  return input;
}

function choose(input: HTMLInputElement, files: File[]) {
  Object.defineProperty(input, "files", { configurable: true, value: files });
  fireEvent.change(input);
}

describe("ImportFileStep", () => {
  it("sem arquivo o botão de ver a prévia se desliga, diz embaixo que falta o arquivo e não lê", () => {
    draw();
    expect(screen.getByText("Nenhum arquivo escolhido")).toBeTruthy();
    const preview = screen.getByRole("button", { name: PREVIEW });
    expect(preview.getAttribute("aria-disabled")).toBe("true");
    expect(preview.getAttribute("aria-describedby")).toBe(
      IMPORT_PREVIEW_REASON_ID
    );
    const reason = screen.getByText("Escolha um arquivo primeiro.");
    expect(reason.id).toBe(IMPORT_PREVIEW_REASON_ID);
    expect(preview.parentElement?.contains(reason)).toBe(true);
    fireEvent.click(preview);
    expect(onRead).not.toHaveBeenCalled();
  });

  it("sem conexão e sem arquivo o motivo é o aviso de conexão, sem a frase do arquivo", () => {
    draw({ online: false });
    const preview = screen.getByRole("button", { name: PREVIEW });
    expect(preview.getAttribute("aria-describedby")).toBe(IMPORT_OFFLINE_ID);
    expect(screen.queryByText("Escolha um arquivo primeiro.")).toBeNull();
  });

  it("com arquivo o botão liga, sem motivo, e lê uma vez", () => {
    draw({ fileName: "produtos.csv" });
    const name = screen.getByText("produtos.csv");
    expect(name.tagName).toBe("BDI");
    expect(document.getElementById(FILE_NAME_ID)?.contains(name)).toBe(true);
    const preview = screen.getByRole("button", { name: PREVIEW });
    expect(preview.hasAttribute("aria-disabled")).toBe(false);
    expect(preview.hasAttribute("aria-describedby")).toBe(false);
    expect(screen.queryByText("Escolha um arquivo primeiro.")).toBeNull();
    fireEvent.click(preview);
    expect(onRead).toHaveBeenCalledTimes(1);
  });

  it("sem conexão o botão se desliga e diz por quê: o aviso de conexão, não o arquivo", () => {
    draw({ fileName: "produtos.csv", online: false });
    expect(screen.getByText("sem conexão")).toBeTruthy();
    const preview = screen.getByRole("button", { name: PREVIEW });
    expect(preview.getAttribute("aria-disabled")).toBe("true");
    expect(preview.getAttribute("aria-describedby")).toBe(IMPORT_OFFLINE_ID);
    fireEvent.click(preview);
    expect(onRead).not.toHaveBeenCalled();
  });

  it("lendo o botão diz que lê, fica desligado e não lê de novo", () => {
    draw({ fileName: "produtos.csv", reading: true });
    expect(screen.queryByRole("button", { name: PREVIEW })).toBeNull();
    const reading = screen.getByRole("button", { name: READING });
    expect(reading.getAttribute("aria-disabled")).toBe("true");
    expect(reading.getAttribute("aria-describedby")).toBe(FILE_NAME_ID);
    fireEvent.click(reading);
    expect(onRead).not.toHaveBeenCalled();
  });

  it("Escolher arquivo aciona o controle nativo, que fica fora do caminho", () => {
    const click = vi.spyOn(HTMLInputElement.prototype, "click");
    const { container } = draw();
    const input = fileInput(container);
    expect(input.getAttribute("aria-hidden")).toBe("true");
    expect(input.getAttribute("tabindex")).toBe("-1");
    expect(input.getAttribute("accept")).toBe(".csv,text/csv");
    const pick = screen.getByRole("button", { name: "Escolher arquivo" });
    expect(pick.id).toBe(IMPORT_PICK_BUTTON_ID);
    fireEvent.click(pick);
    expect(click).toHaveBeenCalledTimes(1);
    expect(click.mock.contexts[0]).toBe(input);
  });

  it("o mesmo arquivo de novo dispara a troca: o valor do controle é zerado depois de ler", () => {
    const { container } = draw();
    const input = fileInput(container);
    const file = new File(["nome\n"], "produtos.csv", { type: "text/csv" });
    let value = "C:\\fakepath\\produtos.csv";
    Object.defineProperty(input, "value", {
      configurable: true,
      get: () => value,
      set: (next: string) => {
        value = next;
      },
    });
    let valueWhenChosen: string | null = null;
    onChoose.mockImplementation(() => {
      valueWhenChosen = value;
    });
    choose(input, [file]);
    expect(onChoose).toHaveBeenCalledTimes(1);
    expect(onChoose).toHaveBeenCalledWith(file);
    expect(valueWhenChosen).toBe("C:\\fakepath\\produtos.csv");
    expect(value).toBe("");
  });

  it("sem arquivo escolhido a troca entrega null", () => {
    const { container } = draw();
    choose(fileInput(container), []);
    expect(onChoose).toHaveBeenCalledTimes(1);
    expect(onChoose).toHaveBeenCalledWith(null);
  });

  it("o problema aparece em alerta e sem problema não há alerta", () => {
    const { unmount } = draw({ problem: "Arquivo vazio." });
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Arquivo vazio.");
    unmount();
    draw();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("Cancelar chama onCancel e a dica diz o teto de linhas", () => {
    draw();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(
      screen.getByText(new RegExp(`até ${IMPORT_MAX_ROWS} linhas`))
    ).toBeTruthy();
  });

  it("Baixar o modelo gera o CSV na hora, sem servidor e sem escolher nem ler", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    draw();
    fireEvent.click(screen.getByRole("button", { name: "Baixar modelo" }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);
    const link = anchorClick.mock.contexts[0] as HTMLAnchorElement;
    expect(link.download).toBe("modelo-importacao-produtos.csv");
    expect(link.href).toBe("blob:x");
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:x");
    const blob = createObjectURL.mock.calls[0]?.[0];
    expect(blob).toBeInstanceOf(Blob);
    expect(blob?.type).toBe("text/csv;charset=utf-8");
    expect(await blob?.text()).toBe(importTemplateCsv());
    expect(onChoose).not.toHaveBeenCalled();
    expect(onRead).not.toHaveBeenCalled();
  });

  it("diz que o arquivo não é guardado, na descrição de Escolher arquivo, sem prometer que só as linhas aceitas são enviadas", () => {
    const { container } = draw();
    const hint = screen.getByText(HINT);
    const pick = screen.getByRole("button", { name: "Escolher arquivo" });
    expect(pick.getAttribute("aria-describedby")?.split(" ")).toContain(
      hint.id
    );
    expect(container.textContent).not.toMatch(ONLY_ACCEPTED_ROWS);
  });

  it("os parágrafos de Como montar a planilha usam text-pretty para a última linha não ficar com uma palavra só", () => {
    draw();
    fireEvent.click(
      screen.getByRole("button", { name: "Como montar a planilha" })
    );
    const paragraphs = [
      screen.getByText("vira um produto.", { exact: false }),
      screen.getByText("vazios criam só o produto.", { exact: false }),
      screen.getByText("Fazer download > CSV.", { exact: false }),
    ];
    for (const paragraph of paragraphs) {
      expect(paragraph.tagName).toBe("P");
      expect(paragraph.className).toContain("text-pretty");
    }
  });
});
