import { WORKER_MARK } from "./worker-mark";

/** The 500 of an oRPC call as the Worker answers it, with its mark so the screen reads it as a server failure. */
export const serverFailure = () => ({
  body: JSON.stringify({
    json: {
      code: "INTERNAL_SERVER_ERROR",
      data: undefined,
      defined: false,
      message: "Internal server error",
      status: 500,
    },
    meta: [],
  }),
  contentType: "application/json",
  headers: { ...WORKER_MARK },
  status: 500,
});
