/** A webhook body is small; anything larger is refused before it is read. */
export const MAX_WEBHOOK_BODY_BYTES = 64 * 1024;

/**
 * The body as received (a signature covers those bytes), or null for one over
 * `maxBytes`. The stream is counted as it is read and abandoned at the limit,
 * so a chunked body with no declared length costs no more than a declared one.
 */
export async function readBoundedText(
  request: Request,
  maxBytes: number
): Promise<string | null> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (!Number.isFinite(declared) || declared > maxBytes) {
    return null;
  }
  const stream = request.body;
  if (!stream) {
    return "";
  }
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    // biome-ignore lint/performance/noAwaitInLoops: A stream is read one chunk after the other.
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  // the signature covers those bytes, so the byte order mark is kept
  return new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
}
