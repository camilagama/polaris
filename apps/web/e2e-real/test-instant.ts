/**
 * The instant a journey calls "now": the real clock when its attempt begins, not when the run did. The Worker, the
 * database and the sale window read the real clock, and a run lasts long enough to cross midnight of the store's zone
 * (or of UTC) between its setup and a journey: a "today" taken at the setup would be yesterday for the app, and the
 * period, the sale seeded "today" and the page clock would all be a day behind it. A retry begins its own attempt, so
 * a journey that itself straddled midnight is read again on the new day.
 */
let attemptInstant: number | null = null;

export function beginAttemptInstant(now: number = Date.now()): number {
  attemptInstant = now;
  return now;
}

export function testNow(): number {
  if (attemptInstant === null) {
    throw new Error(
      "testNow() was called outside a test attempt: the fixtures begin it before the test body."
    );
  }
  return attemptInstant;
}
