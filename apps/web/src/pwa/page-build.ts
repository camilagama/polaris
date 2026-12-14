import type { BuildInfo } from "./sw";

/** The meta tag the build fills in `index.html` (`pwa/service-worker-plugin.ts`). */
const META_SELECTOR = 'meta[name="polaris-build"]';

interface DocumentLike {
  querySelector: (selector: string) => {
    getAttribute: (name: string) => string | null;
  } | null;
}

/**
 * The build this page was loaded from, as the build wrote it in `index.html`: the same id and time as the manifest of
 * its `sw.js`, known without a worker controlling the page. Null where there is no build (server render, the
 * laboratories, a dev server), so the line of Configurações does not claim a version it cannot know.
 */
export function readPageBuild(
  doc: DocumentLike | undefined = typeof document === "undefined"
    ? undefined
    : document
): BuildInfo | null {
  const meta = doc?.querySelector(META_SELECTOR);
  const id = meta?.getAttribute("content")?.trim();
  if (!(meta && id)) {
    return null;
  }
  const published = Number(meta.getAttribute("data-published-at"));
  return {
    activatedAt: null,
    id,
    publishedAt: Number.isFinite(published) && published > 0 ? published : null,
    seenAt: null,
    urgent: false,
    workerId: null,
  };
}
