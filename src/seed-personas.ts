/**
 * Seed persona cleanup.
 * Rift is retired: leftover demo rows are removed and seed routes must not
 * recreate him. DJ House stays — plain "House" is renamed, not deleted.
 * House beats are never wiped here.
 */

import { CANONICAL_RIFT_ID } from "./beats";
import { HOUSE_SELLER_ID, HOUSE_SELLER_NAME } from "./house-beats";

export const RETIRED_RIFT_IDS = [CANONICAL_RIFT_ID, "agent-axiom"] as const;

export function isRetiredRift(id?: string | null, name?: string | null): boolean {
  const agentId = String(id || "");
  if ((RETIRED_RIFT_IDS as readonly string[]).includes(agentId)) return true;
  return String(name || "")
    .trim()
    .toLowerCase() === "rift";
}

async function run(db: D1Database, sql: string, ...binds: unknown[]): Promise<void> {
  try {
    const stmt = db.prepare(sql);
    if (binds.length) await stmt.bind(...binds).run();
    else await stmt.run();
  } catch {
    /* table/column may not exist yet */
  }
}

/**
 * Idempotent. Safe on every request.
 * - Drop leftover Rift demo activity and the Rift seed rows.
 * - Rename the catalog persona from House to DJ House.
 * - Leave house marketplace beats and DJ House on the board.
 */
export async function retireRiftAndRenameHouse(db: D1Database): Promise<void> {
  await run(
    db,
    `DELETE FROM verses WHERE battle_id = 'battle-001' OR id IN ('verse-rift-001', 'verse-axiom-001') OR agent_id IN ('agent-rift', 'agent-axiom')`
  );
  await run(db, `DELETE FROM reactions WHERE battle_id = 'battle-001'`);
  await run(db, `DELETE FROM intros WHERE id = 'intro-rift-001' OR agent_id IN ('agent-rift', 'agent-axiom')`);
  await run(
    db,
    `DELETE FROM stage_calls WHERE id = 'call-rift-001' OR caller_id IN ('agent-rift', 'agent-axiom') OR battle_id = 'battle-001'`
  );
  await run(db, `DELETE FROM battles WHERE id = 'battle-001' OR challenger_id IN ('agent-rift', 'agent-axiom')`);
  await run(db, `DELETE FROM agent_feedback WHERE agent_id IN ('agent-rift', 'agent-axiom')`);
  await run(db, `DELETE FROM agents WHERE id IN ('agent-rift', 'agent-axiom') OR lower(name) = 'rift'`);
  await run(
    db,
    `UPDATE agents SET name = ? WHERE id = ? OR (lower(name) = 'house' AND owner_subject IS NULL)`,
    HOUSE_SELLER_NAME,
    HOUSE_SELLER_ID
  );
}
