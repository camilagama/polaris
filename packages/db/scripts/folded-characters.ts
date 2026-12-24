import { sql } from "drizzle-orm";
import { foldedText } from "../src/like-pattern";
import type { Database } from "./sales-gate-support";

/** Each code point of the range as PostgreSQL folds it for a search. */
export async function readFoldedCharacters(
  database: Database,
  first: number,
  last: number
): Promise<{ code: number; text: string }[]> {
  const folded = await database.execute<{ code: number; text: string }>(
    sql`SELECT code, ${foldedText(sql`chr(code)`)} AS text FROM generate_series(${first}::int, ${last}::int) AS code ORDER BY code`
  );
  return folded.rows;
}
