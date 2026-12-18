import { describe, expect, it, vi } from "vitest";
import { describeMediaFailure } from "../catalog/media-commands-model";
import { MediaUploadHttpError, uploadProductMedia } from "./media-upload";

const input = {
  crop: { height: 1, width: 1, x: 0, y: 0 },
  file: new File(["image"], "product.jpg", { type: "image/jpeg" }),
  organizationId: "org-1",
  origin: "https://polaris.example.invalid",
  productId: "0199c2d0-0000-7000-8000-000000000001",
  uploadCommandId: "de305d54-75b4-431b-adb2-eb6b9e546014",
};

/** The error the upload client throws when the refusal comes with this JSON body. */
async function refusalWith(body: unknown, status: number): Promise<unknown> {
  const fetcher = vi.fn(
    async () =>
      new Response(JSON.stringify(body), {
        headers: { "content-type": "application/json" },
        status,
      })
  );
  return await uploadProductMedia(input, fetcher, {
    renderMaster: async () => new Blob(["master-jpeg"], { type: "image/jpeg" }),
  }).catch((cause: unknown) => cause);
}

describe("a refusal of the upload whose body does not name the reason", () => {
  // The Worker names its reason as { error: { code, limit? } }; a proxy or an older build may answer with anything else.
  const bodies: [string, unknown][] = [
    ["no error key", { oops: true }],
    ["a null body", null],
    ["a null error", { error: null }],
    ["an error that is only text", { error: "boom" }],
  ];

  it.each(bodies)(
    "%s: the client keeps the stable code and no limit",
    async (_name, body) => {
      const error = await refusalWith(body, 500);

      expect(error).toBeInstanceOf(MediaUploadHttpError);
      expect(error).toMatchObject({
        code: "media_upload_failed",
        limit: null,
        status: 500,
      });
    }
  );

  it.each(bodies)(
    "%s: the person is told the photo was not sent, not that the connection dropped",
    async (_name, body) => {
      const failure = describeMediaFailure(
        "upload",
        await refusalWith(body, 500)
      );

      expect(failure.message).toBe(
        "Não foi possível carregar a imagem. Tente novamente."
      );
    }
  );
});

describe("a refusal of the upload whose limit is not text", () => {
  const bodies: [string, unknown][] = [
    ["a numeric limit", { error: { code: "x", limit: 5 } }],
    ["a null limit", { error: { code: "x", limit: null } }],
  ];

  it.each(bodies)(
    "%s: the client keeps the code the Worker sent and no limit",
    async (_name, body) => {
      const error = await refusalWith(body, 500);

      expect(error).toBeInstanceOf(MediaUploadHttpError);
      expect(error).toMatchObject({ code: "x", limit: null, status: 500 });
    }
  );

  it.each(bodies)(
    "%s: a code the client does not know gets the default text for a photo that was not sent",
    async (_name, body) => {
      const failure = describeMediaFailure(
        "upload",
        await refusalWith(body, 500)
      );

      expect(failure.message).toBe(
        "Não foi possível carregar a imagem. Tente novamente."
      );
    }
  );
});
