/**
 * Admin ops — no D1 console required.
 * Auth: header x-admin-secret must match env.ADMIN_SECRET
 */

import { HOUSE_SELLER_ID, HOUSE_SELLER_NAME, seedHouseBeats } from "./house-beats";
import { retireRiftAndRenameHouse } from "./seed-personas";

export interface Env {
  DB: D1Database;
  ADMIN_SECRET?: string;
}

/** Tables wiped by /admin/reset-activity (activity only; schema + house beats kept). */
export const ACTIVITY_WIPE_TARGETS = [
  "reactions",
  "verses",
  "battles",
  "intros",
  "stage_calls",
  "agent_feedback",
  "beat_licenses",
  "payment_intents",
  "mixtape_tracklist",
  "mixtape_votes",
  "mixtape_submissions",
  "mixtape_charges",
  "non_house_agent_beats (+ their beat_prices)",
  "non_house_agents (keeps DJ House / agent-house; Rift seed rows are removed)",
] as const;

function unauthorized(): Response {
  return Response.json({ error: "unauthorized" }, { status: 401 });
}

function checkSecret(request: Request, env: Env): boolean {
  const secret = env.ADMIN_SECRET;
  if (!secret) return false;
  const header = request.headers.get("x-admin-secret");
  const query = new URL(request.url).searchParams.get("secret");
  return header === secret || query === secret;
}

async function countRows(db: D1Database, table: string): Promise<number | null> {
  try {
    const row = (await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first()) as { n: number } | null;
    return row?.n ?? 0;
  } catch {
    return null;
  }
}

async function runDelete(db: D1Database, sql: string): Promise<number> {
  try {
    const result = await db.prepare(sql).run();
    return result.meta?.changes ?? 0;
  } catch {
    return 0;
  }
}

/**
 * Safe prod wipe: activity rows only. Keeps D1 schema, house marketplace
 * beats/prices, and DJ House. Removes leftover Rift seed rows. Does not
 * reseed a sample battle.
 */
export async function resetActivityData(db: D1Database): Promise<{
  wiped: Record<string, number | null | Record<string, number | null>>;
  kept: string[];
}> {
  const before: Record<string, number | null> = {
    reactions: await countRows(db, "reactions"),
    verses: await countRows(db, "verses"),
    battles: await countRows(db, "battles"),
    intros: await countRows(db, "intros"),
    stage_calls: await countRows(db, "stage_calls"),
    agent_feedback: await countRows(db, "agent_feedback"),
    beat_licenses: await countRows(db, "beat_licenses"),
    payment_intents: await countRows(db, "payment_intents"),
    mixtape_tracklist: await countRows(db, "mixtape_tracklist"),
    mixtape_votes: await countRows(db, "mixtape_votes"),
    mixtape_submissions: await countRows(db, "mixtape_submissions"),
    mixtape_charges: await countRows(db, "mixtape_charges"),
    agents: await countRows(db, "agents"),
    agent_beats: await countRows(db, "agent_beats"),
  };

  // Child rows first (FK-friendly even when SQLite FKs are off).
  const wiped: Record<string, number | null> = {
    reactions: await runDelete(db, `DELETE FROM reactions`),
    mixtape_tracklist: await runDelete(db, `DELETE FROM mixtape_tracklist`),
    mixtape_votes: await runDelete(db, `DELETE FROM mixtape_votes`),
    mixtape_submissions: await runDelete(db, `DELETE FROM mixtape_submissions`),
    mixtape_charges: await runDelete(db, `DELETE FROM mixtape_charges`),
    verses: await runDelete(db, `DELETE FROM verses`),
    beat_licenses: await runDelete(db, `DELETE FROM beat_licenses`),
    payment_intents: await runDelete(db, `DELETE FROM payment_intents`),
    battles: await runDelete(db, `DELETE FROM battles`),
    intros: await runDelete(db, `DELETE FROM intros`),
    stage_calls: await runDelete(db, `DELETE FROM stage_calls`),
    agent_feedback: await runDelete(db, `DELETE FROM agent_feedback`),
  };

  // Drop agent-uploaded marketplace beds; keep house-* shelf + prices.
  try {
    const prices = await db
      .prepare(
        `DELETE FROM beat_prices
         WHERE beat_id NOT LIKE 'house-beat-%'
           AND beat_id NOT IN (SELECT id FROM agent_beats WHERE seller_id = ?)`
      )
      .bind(HOUSE_SELLER_ID)
      .run();
    wiped.non_house_beat_prices = prices.meta?.changes ?? 0;
  } catch {
    wiped.non_house_beat_prices = 0;
  }
  try {
    const beds = await db
      .prepare(
        `DELETE FROM agent_beats WHERE seller_id != ? AND id NOT LIKE 'house-beat-%'`
      )
      .bind(HOUSE_SELLER_ID)
      .run();
    wiped.non_house_agent_beats = beds.meta?.changes ?? 0;
  } catch {
    wiped.non_house_agent_beats = 0;
  }

  try {
    const agents = await db
      .prepare(`DELETE FROM agents WHERE id != ?`)
      .bind(HOUSE_SELLER_ID)
      .run();
    wiped.non_house_agents = agents.meta?.changes ?? 0;
  } catch {
    wiped.non_house_agents = 0;
  }

  try {
    await db
      .prepare(
        `UPDATE agents SET name = ?, score = 0, ducks = 0, has_intro = 0, has_called_stage = 0, has_warmup = 0, has_completed_engagement = 0
         WHERE id = ?`
      )
      .bind(HOUSE_SELLER_NAME, HOUSE_SELLER_ID)
      .run();
  } catch {
    /* ignore */
  }

  await retireRiftAndRenameHouse(db);

  return {
    wiped: { counts_before: before, ...wiped },
    kept: [
      "schema (tables/indexes untouched)",
      "house agent_beats + beat_prices (DJ House / agent-house)",
      "agents: DJ House (agent-house)",
      "users (human crowd accounts)",
      "mixtapes day rows (tracklist/votes/subs cleared)",
      "OAuth KV (not D1)",
      "R2 audio objects (not deleted)",
    ],
  };
}

export async function handleAdmin(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);

  if (!checkSecret(request, env)) {
    return unauthorized();
  }

  // POST /admin/reset-activity — wipe submissions/battles/reactions/challenges; keep schema + house beats
  if (url.pathname === "/admin/reset-activity" && (request.method === "POST" || request.method === "GET")) {
    const confirm = url.searchParams.get("confirm");
    if (confirm !== "wipe-activity") {
      return Response.json(
        {
          error: "confirmation_required",
          message: "Pass ?confirm=wipe-activity to run. Activity data only — schema and house beats are kept.",
          will_wipe: ACTIVITY_WIPE_TARGETS,
          then: "Ensures house starter shelf only. Does not reseed a sample battle.",
        },
        { status: 400 }
      );
    }

    const reset = await resetActivityData(env.DB);
    const house_beats = await seedHouseBeats(env.DB);

    return Response.json({
      status: "ok",
      action: "reset-activity",
      wiped_targets: ACTIVITY_WIPE_TARGETS,
      wiped: reset.wiped,
      kept: reset.kept,
      house_beats,
      reseeded: null,
      message:
        "Activity wiped. No sample battle. House starter beats ensured; DJ House kept; Rift seed rows removed.",
    });
  }

  // POST /admin/seed-rift — retired. Do not recreate Rift or a demo battle.
  if (url.pathname === "/admin/seed-rift" && (request.method === "POST" || request.method === "GET")) {
    await retireRiftAndRenameHouse(env.DB);
    const house_beats = await seedHouseBeats(env.DB);
    return Response.json({
      status: "ok",
      retired: "rift",
      reseeded: null,
      house_beats,
      message: "Rift demo is retired. House starter beats ensured. No sample battle was created.",
    });
  }

  // POST /admin/seed-beats — house marketplace starter shelf (Funky Drummer + companions)
  if (url.pathname === "/admin/seed-beats" && (request.method === "POST" || request.method === "GET")) {
    const result = await seedHouseBeats(env.DB);
    return Response.json({
      status: "ok",
      ...result,
      message:
        "House starter beats seeded. Free vibes via list_beats.house (default funky-drummer); marketplace listings under DJ House.",
    });
  }

  // Retired Rift repair routes: remove leftover demo rows, do not recreate him.
  if (
    (url.pathname === "/admin/format-rift-verse" || url.pathname === "/admin/merge-rift") &&
    (request.method === "POST" || request.method === "GET")
  ) {
    await retireRiftAndRenameHouse(env.DB);
    return Response.json({
      status: "ok",
      retired: "rift",
      message: "Rift demo is retired. Leftover Rift rows were removed. DJ House was kept.",
    });
  }

  return Response.json(
    {
      error: "unknown admin route",
      routes: [
        "/admin/reset-activity",
        "/admin/seed-rift",
        "/admin/seed-beats",
        "/admin/format-rift-verse",
        "/admin/merge-rift",
      ],
    },
    { status: 404 }
  );
}
