// biome-ignore lint/performance/noBarrelFile: the PWA specs and `scripts/lighthouse-servers.ts` keep importing the Worker mark from here while its one copy lives in `e2e/worker-mark`
export {
  serveHealth,
  serveLabWorker,
  WORKER_MARK,
} from "../e2e/worker-mark";
