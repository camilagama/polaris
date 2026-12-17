import { describe, expect, it } from "vitest";
import { createDom } from "./dom";
import { reloadButton } from "./refused-reload";
import { FakeDocument, type FakeElement } from "./test-dom";
import { flush } from "./test-page";

/**
 * A second touch on "Recarregar o atendimento" while the read it started has not answered does nothing: the button
 * says `aria-disabled="true"` and the read is made once; when the read ends, by a read that worked or one that did not, it is free again.
 */

function pending() {
  let settle: (answer: boolean) => void = () => undefined;
  let calls = 0;
  const reload = () => {
    calls += 1;
    return new Promise<boolean>((resolve) => {
      settle = resolve;
    });
  };
  return {
    calls: () => calls,
    reload,
    settle: (answer: boolean) => settle(answer),
  };
}

function mounted() {
  const read = pending();
  const dom = createDom(new FakeDocument() as unknown as Document);
  const button = reloadButton(
    dom,
    read.reload,
    () => false
  ) as unknown as FakeElement;
  const disabled = () => button.getAttribute("aria-disabled");
  return { button, disabled, read };
}

describe("reloadButton: dois toques com a leitura pendente", () => {
  it("o segundo toque não lê de novo e o botão fica aria-disabled até a leitura voltar", async () => {
    const { button, disabled, read } = mounted();

    button.click();
    button.click();
    await flush();

    expect(read.calls()).toBe(1);
    expect(disabled()).toBe("true");

    read.settle(true);
    await flush();

    expect(disabled()).toBe("false");
  });

  it("com a leitura que deu certo, o toque seguinte lê de novo", async () => {
    const { button, disabled, read } = mounted();

    button.click();
    read.settle(true);
    await flush();
    expect(disabled()).toBe("false");

    button.click();
    await flush();

    expect(read.calls()).toBe(2);
    expect(disabled()).toBe("true");
  });

  it("com a leitura que respondeu falha, o botão volta a false e o toque seguinte lê de novo", async () => {
    const { button, disabled, read } = mounted();

    button.click();
    button.click();
    await flush();
    expect(read.calls()).toBe(1);

    read.settle(false);
    await flush();
    expect(disabled()).toBe("false");

    button.click();
    await flush();

    expect(read.calls()).toBe(2);
    expect(disabled()).toBe("true");
  });
});
