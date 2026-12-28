// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type DataExportCalls, DataExportCards } from "./data-export-cards";

const REQUEST_BUTTON = "Pedir cópia dos dados";

const calls = {
  list: vi.fn<DataExportCalls["list"]>(async () => []),
  listRefusal: vi.fn(() => "lista"),
  request: vi.fn<DataExportCalls["request"]>(),
  requestRefusal: vi.fn<DataExportCalls["requestRefusal"]>(),
} satisfies DataExportCalls;

const fileHref = (id: string, ordinal: number) => `/files/${id}/${ordinal}`;

async function mount(online: boolean) {
  render(
    <DataExportCards
      calls={calls}
      fileHref={fileHref}
      online={online}
      timeZone="America/Sao_Paulo"
    />
  );
  await act(async () => {
    await Promise.resolve();
  });
  return screen.getByRole("button", { name: REQUEST_BUTTON });
}

function expectMainActionSize(button: HTMLElement) {
  expect([...button.classList]).toContain("h-ctl-xl");
  expect([...button.classList]).not.toContain("h-ctl-md");
}

afterEach(cleanup);

describe("Pedir cópia dos dados tem o tamanho de ação principal", () => {
  it("parado", async () => {
    const button = await mount(true);

    expectMainActionSize(button);
  });

  it("enviando", async () => {
    calls.request.mockReturnValueOnce(new Promise(() => undefined));
    const button = await mount(true);

    fireEvent.click(button);

    expect(button.getAttribute("aria-busy")).toBe("true");
    expectMainActionSize(button);
  });

  it("no celular o rótulo quebra em vez de ser cortado com a letra grande", async () => {
    const button = await mount(true);

    expect([...button.classList]).toContain("max-md:whitespace-normal");
    expect([...button.classList]).toContain("max-md:h-auto");
    expect([...button.classList]).toContain("max-md:min-h-ctl-xl");
  });

  it("sem conexão", async () => {
    const button = await mount(false);

    expect(button.getAttribute("aria-disabled")).toBe("true");
    expectMainActionSize(button);
  });
});
