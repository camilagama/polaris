// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { createElement, useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { settleLateRead } from "./late-read-test-support";

afterEach(() => {
  cleanup();
});

describe("settleLateRead dentro do act", () => {
  it("deixa a tela já desenhada com a resposta atrasada quando devolve", async () => {
    let answer: (text: string) => void = () => undefined;
    function Late() {
      const [text, setText] = useState("esperando");
      answer = setText;
      return createElement("p", null, text);
    }
    render(createElement(Late));
    expect(screen.getByText("esperando")).toBeTruthy();

    await settleLateRead(() => answer("chegou"));
    expect(screen.queryByText("chegou")).not.toBeNull();
    expect(screen.queryByText("esperando")).toBeNull();
  });
});
