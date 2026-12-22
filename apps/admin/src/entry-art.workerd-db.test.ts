import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { largeJpeg, quantizedBy, smallJpeg } from "./entry-art-test-support";
import { signAccessToken } from "./workerd-access";

/**
 * The pictures of the entry screen through the real Worker, the real functions of migration 0141 and the R2 of workerd
 * (ADR 0108): the limit of three under simultaneous sends, the order and the removal. The `admin-worker` gate runs it.
 */

const { principals } = JSON.parse(env.TEST_FIXTURE ?? "{}") as {
  principals: { ownerSubject: string };
};
const ORIGIN = "https://admin.test";

interface Listed {
  images: { id: string; position: number }[];
  published: boolean;
  version: number;
}

async function call(method: string, path: string, init: RequestInit = {}) {
  const response = await exports.default.fetch(
    `${ORIGIN}/api/entry-art${path}`,
    {
      ...init,
      headers: {
        "cf-access-jwt-assertion": await signAccessToken({
          subject: principals.ownerSubject,
        }),
        origin: ORIGIN,
        ...(init.headers as Record<string, string> | undefined),
      },
      method,
    }
  );
  return response;
}

const list = async () => (await (await call("GET", "")).json()) as Listed;

async function send(id: string, step: number) {
  const body = new FormData();
  body.set("focus", "center");
  body.set("large", new Blob([largeJpeg(quantizedBy(step))]), "g.jpg");
  body.set("small", new Blob([smallJpeg(quantizedBy(step))]), "p.jpg");
  const response = await call("POST", "", {
    body,
    headers: { "x-entry-art-id": id },
  });
  return { body: await response.json(), status: response.status };
}

const remove = async (id: string) => {
  const { version } = await list();
  return await call("DELETE", `/${id}?expectedVersion=${version}`);
};

describe("the entry screen's pictures on PostgreSQL and R2", () => {
  it("keeps three under five simultaneous sends, then orders and removes them", async () => {
    expect((await list()).images).toEqual([]);
    const ids = Array.from({ length: 5 }, () => crypto.randomUUID());
    const sent = await Promise.all(ids.map((id, index) => send(id, index + 1)));
    const accepted = ids.filter((_, index) => sent[index]?.status === 201);
    expect(sent.map(({ status }) => status).sort()).toEqual([
      201, 201, 201, 409, 409,
    ]);
    for (const { body, status } of sent) {
      if (status === 409) {
        expect(body).toEqual({ error: "entry_art_limit" });
      }
    }
    const listed = await list();
    expect(listed.published).toBe(true);
    expect(listed.images.map(({ id }) => id).sort()).toEqual(
      [...accepted].sort()
    );
    expect(listed.images.map(({ position }) => position)).toEqual([0, 1, 2]);
    expect(await send(crypto.randomUUID(), 9)).toEqual({
      body: { error: "entry_art_limit" },
      status: 409,
    });

    const [first, second, third] = listed.images.map(({ id }) => id);
    const reorder = (expectedVersion: number) =>
      call("POST", "/order", {
        body: JSON.stringify({ expectedVersion, ids: [third, first, second] }),
        headers: { "content-type": "application/json" },
      });
    expect((await reorder(listed.version - 1)).status).toBe(409);
    expect((await reorder(listed.version)).status).toBe(200);
    expect((await list()).images.map(({ id }) => id)).toEqual([
      third,
      first,
      second,
    ]);

    const preview = await call("GET", `/${first}/image`);
    expect(preview.status).toBe(200);
    expect((await preview.arrayBuffer()).byteLength).toBeGreaterThan(1000);

    for (const id of [first, second, third]) {
      // biome-ignore lint/performance/noAwaitInLoops: each removal needs the version the one before left
      expect((await remove(id ?? "")).status).toBe(200);
    }
    const empty = await list();
    expect(empty).toMatchObject({ images: [], published: true });
    const { objects } = await env.PLATFORM_ASSETS.list({
      prefix: "entry-art/v1/",
    });
    expect(objects.map(({ key }) => key)).toEqual([
      "entry-art/v1/manifest.json",
    ]);
    const manifest = await env.PLATFORM_ASSETS.get(
      "entry-art/v1/manifest.json"
    );
    expect(await manifest?.json()).toEqual({
      images: [],
      version: empty.version,
    });
  });
});
