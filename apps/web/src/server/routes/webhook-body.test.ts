import { describe, expect, it, vi } from "vitest";
import { readBoundedText } from "./webhook-body";

const encoder = new TextEncoder();
const BOM = String.fromCodePoint(65_279);

function requestWith(
  body: BodyInit | null,
  headers: Record<string, string> = {}
): Request {
  return new Request("https://polaris.test/webhooks/x", {
    body,
    duplex: "half",
    headers,
    method: "POST",
  } as RequestInit);
}

function streamOf(chunks: Uint8Array[], onCancel?: () => void) {
  let index = 0;
  return new ReadableStream<Uint8Array>({
    cancel() {
      onCancel?.();
    },
    pull(controller) {
      const chunk = chunks[index];
      index += 1;
      if (chunk === undefined) {
        controller.close();
        return;
      }
      controller.enqueue(chunk);
    },
  });
}

function endlessStreamOf(chunk: Uint8Array, onCancel: () => void) {
  let pulls = 0;
  return new ReadableStream<Uint8Array>({
    cancel() {
      onCancel();
    },
    pull(controller) {
      pulls += 1;
      if (pulls > 100) {
        controller.error(new Error("the reader did not stop at the limit"));
        return;
      }
      controller.enqueue(chunk);
    },
  });
}

describe("readBoundedText", () => {
  it("returns an empty text for a request without a body", async () => {
    const request = new Request("https://polaris.test/webhooks/x", {
      method: "GET",
    });

    expect(await readBoundedText(request, 10)).toBe("");
  });

  it("returns an empty text for a POST with a zero-byte body", async () => {
    expect(await readBoundedText(requestWith(""), 10)).toBe("");
  });

  it("keeps the byte order mark the signature covered", async () => {
    const bytes = encoder.encode(`${BOM}{}`);

    expect(await readBoundedText(requestWith(bytes), 64)).toBe(`${BOM}{}`);
  });

  it("joins the chunks and decodes them as UTF-8", async () => {
    const bytes = encoder.encode("olá, mundo");
    const stream = streamOf([bytes.slice(0, 3), bytes.slice(3)]);
    const request = requestWith(stream);

    expect(await readBoundedText(request, 64)).toBe("olá, mundo");
  });

  it("refuses a declared length above the limit without reading the body", async () => {
    const pull = vi.fn();
    const stream = new ReadableStream<Uint8Array>(
      { pull },
      { highWaterMark: 0 }
    );
    const request = requestWith(stream, { "content-length": "11" });

    expect(await readBoundedText(request, 10)).toBeNull();
    expect(pull).not.toHaveBeenCalled();
  });

  it("refuses a declared length that is not a number", async () => {
    const request = requestWith("x", { "content-length": "abc" });

    expect(await readBoundedText(request, 10)).toBeNull();
  });

  it("refuses a stream that goes over the limit and cancels it", async () => {
    const onCancel = vi.fn();
    const stream = streamOf(
      [encoder.encode("123456"), encoder.encode("78901")],
      onCancel
    );

    expect(await readBoundedText(requestWith(stream), 10)).toBeNull();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("stops reading a stream that never ends and cancels it", async () => {
    const onCancel = vi.fn();
    const stream = endlessStreamOf(encoder.encode("abcd"), onCancel);

    expect(await readBoundedText(requestWith(stream), 10)).toBeNull();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("accepts a body of exactly the limit", async () => {
    const stream = streamOf([encoder.encode("12345"), encoder.encode("67890")]);

    expect(await readBoundedText(requestWith(stream), 10)).toBe("1234567890");
  });

  it("accepts a declared length of exactly the limit", async () => {
    const request = requestWith("1234567890", { "content-length": "10" });

    expect(await readBoundedText(request, 10)).toBe("1234567890");
  });

});
