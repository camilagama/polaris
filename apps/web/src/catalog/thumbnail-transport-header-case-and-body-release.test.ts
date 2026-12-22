import { describe, expect, it, vi } from "vitest";
import {
  createThumbnailTransport,
  parseThumbnailBatch,
} from "./thumbnail-transport";

const LOWER = "0199c2d0-0000-7000-8000-00000000000a";
const UPPER = LOWER.toUpperCase();
const ORIGIN = "https://polaris.test";

const encoder = new TextEncoder();
const webp = (tag: string) => {
  const payload = encoder.encode(tag);
  const bytes = new Uint8Array(12 + payload.length);
  bytes.set(encoder.encode("RIFF"), 0);
  new DataView(bytes.buffer).setUint32(4, payload.length + 4, true);
  bytes.set(encoder.encode("WEBP"), 8);
  bytes.set(payload, 12);
  return bytes;
};

describe("parseThumbnailBatch: a letra maiúscula ou minúscula do id não separa o cabeçalho do pedido", () => {
  it("o servidor responde o id em maiúsculas e o pedido o tinha em minúsculas: a miniatura é entregue", () => {
    const bytes = webp("a");
    const items = parseThumbnailBatch(
      [LOWER],
      `${UPPER}:${bytes.length}`,
      bytes.buffer
    );

    expect(items?.get(LOWER)).toBeInstanceOf(Blob);
  });

  it("o pedido tinha o id em maiúsculas e o servidor o devolve em minúsculas: a miniatura é entregue", () => {
    const bytes = webp("a");
    const items = parseThumbnailBatch(
      [UPPER],
      `${LOWER}:${bytes.length}`,
      bytes.buffer
    );

    expect(items?.get(UPPER)).toBeInstanceOf(Blob);
  });
});

describe("o pedido de miniaturas solta o corpo de uma resposta que não é 200", () => {
  it.each([[400], [403], [429], [503]])(
    "a resposta %s tem o corpo cancelado, para a conexão não ficar presa",
    async (status) => {
      const cancelled = vi.fn();
      const transport = createThumbnailTransport(
        () =>
          Promise.resolve(
            new Response(
              new ReadableStream({
                cancel: cancelled,
                start(controller) {
                  controller.enqueue(new Uint8Array([1, 2, 3]));
                },
              }),
              { status }
            )
          ),
        ORIGIN
      );

      await transport({
        ids: [LOWER],
        organizationId: "org-1",
        signal: new AbortController().signal,
      });

      expect(cancelled).toHaveBeenCalledOnce();
    }
  );
});
