import { Suspense } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { lazyScreen } from "./lazy-screen";

function Hello({ name }: { name: string }) {
  return <p>Olá, {name}</p>;
}

describe("a lazy screen with props", () => {
  it("hands them to the screen once its chunk arrives", async () => {
    const load = vi.fn().mockResolvedValue({ default: Hello });
    const Screen = lazyScreen<{ name: string }>(load);
    const render = () =>
      renderToStaticMarkup(
        <Suspense fallback="carregando">
          <Screen name="Ana" />
        </Suspense>
      );

    expect(render()).toBe("carregando");
    await load.mock.results[0]?.value;

    expect(render()).toBe("<p>Olá, Ana</p>");
  });
});
