import { securityHeaders } from "@polaris/http-security";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { ENTRY_ART_PATH } from "../routes/entry-art";
import { tipsStopStyleHash } from "../tips-stop/tips-stop-page";
import { TIPS_STOP_PATH } from "../tips-stop/unsubscribe-token";
import { securityHeadersMiddleware } from "./security-headers";

const ART_ID = "0199c2d0-0000-7000-8000-0000000000a1";

function probe() {
  const app = new Hono();
  app.use("*", securityHeadersMiddleware);
  app.get("*", (context) => context.body("x"));
  return app;
}

function expectHeaders(response: Response, expected: object) {
  for (const [name, value] of Object.entries(expected)) {
    expect(response.headers.get(name), name).toBe(value);
  }
}

describe("the headers of the page that stops the tips e-mails", () => {
  it("are those of a form document, with its style by hash", async () => {
    const hash = await tipsStopStyleHash();

    const response = await probe().request(TIPS_STOP_PATH);

    expectHeaders(
      response,
      securityHeaders("form-document", { styleHashes: [hash] })
    );
    expect(response.headers.get("Content-Security-Policy")).toContain(
      `'${hash}'`
    );
  });

  it.each([`${TIPS_STOP_PATH}/other`, `${TIPS_STOP_PATH}/`])(
    "do not reach the page next to it (%s)",
    async (path) => {
      const response = await probe().request(path);

      expectHeaders(response, securityHeaders("api"));
    }
  );
});

describe("the headers of a picture of the entry screen", () => {
  const api = securityHeaders("api");
  const imagePolicy =
    securityHeaders("public-media")["Content-Security-Policy"];

  it("are those of the API, with the policy of image bytes", async () => {
    const response = await probe().request(`${ENTRY_ART_PATH}/${ART_ID}/large`);

    expectHeaders(response, {
      ...api,
      "Content-Security-Policy": imagePolicy,
    });
    expect(imagePolicy).not.toBe(api["Content-Security-Policy"]);
  });

  it("do not reach the list of pictures", async () => {
    const response = await probe().request(ENTRY_ART_PATH);

    expectHeaders(response, api);
  });
});
