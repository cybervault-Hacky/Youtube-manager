import fs from "node:fs";
import path from "node:path";
import type { AutomationSettings, DbShape, Personality } from "./types";

/**
 * Lightweight JSON document store.
 *
 * This is the persistence layer for development / self-hosting. It exposes a
 * narrow data-access API (`readDb`, `updateDb`) so it can be swapped for a real
 * database (Postgres + Prisma/Drizzle — see `prisma/schema.prisma`) without
 * touching feature code.
 */

const DATA_DIR = path.join(process.cwd(), ".data");
const DB_PATH = path.join(DATA_DIR, "store.json");

const EMPTY: DbShape = {
  version: 1,
  users: [],
  sessions: [],
  channels: [],
  aiKeys: [],
  comments: [],
  activity: [],
  notifications: [],
  personalities: {},
  automations: {},
};

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function load(): DbShape {
  ensureDir();
  if (!fs.existsSync(DB_PATH)) return structuredClone(EMPTY);
  try {
    const raw = fs.readFileSync(DB_PATH, "utf8");
    const parsed = JSON.parse(raw) as Partial<DbShape>;
    return { ...structuredClone(EMPTY), ...parsed } as DbShape;
  } catch {
    // Corrupt/partial file — keep a backup and start clean rather than crash.
    try {
      fs.copyFileSync(DB_PATH, `${DB_PATH}.corrupt-${Date.now()}`);
    } catch {
      /* ignore */
    }
    return structuredClone(EMPTY);
  }
}

function persist(db: DbShape) {
  ensureDir();
  const tmp = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), "utf8");
  fs.renameSync(tmp, DB_PATH);
}

export function readDb(): DbShape {
  // Cache per-process; invalidation happens through updateDb.
  const g = globalThis as typeof globalThis & { __aymDb?: DbShape; __aymDbMtime?: number };
  try {
    const mtime = fs.statSync(DB_PATH).mtimeMs;
    if (g.__aymDb && g.__aymDbMtime === mtime) return g.__aymDb;
    const db = load();
    g.__aymDb = db;
    g.__aymDbMtime = mtime;
    return db;
  } catch {
    if (!g.__aymDb) g.__aymDb = load();
    return g.__aymDb;
  }
}

let writeQueue: Promise<unknown> = Promise.resolve();

/** Serialised read-modify-write. All mutations must go through this. */
export function updateDb<T>(mutator: (db: DbShape) => T): Promise<T> {
  const run = writeQueue.then(() => {
    const db = load();
    const result = mutator(db);
    persist(db);
    const g = globalThis as typeof globalThis & { __aymDb?: DbShape; __aymDbMtime?: number };
    g.__aymDb = db;
    try {
      g.__aymDbMtime = fs.statSync(DB_PATH).mtimeMs;
    } catch {
      g.__aymDbMtime = undefined;
    }
    return result;
  });
  writeQueue = run.catch(() => undefined);
  return run;
}

/* ── Defaults ─────────────────────────────────────────────────────────────── */

export function defaultPersonality(userId: string): Personality {
  return {
    userId,
    warmth: 70,
    humor: 45,
    formality: 35,
    language: "English",
    emojiPolicy: "occasional",
    signature: "",
    customInstructions:
      "Always thank the viewer for commenting. Keep replies under two sentences when possible.",
    updatedAt: new Date().toISOString(),
  };
}

export function defaultAutomation(userId: string): AutomationSettings {
  return {
    userId,
    autoReply: false,
    autoResolve: false,
    reviewBeforeSend: true,
    sentimentThreshold: 60,
    maxRepliesPerDay: 25,
    quietHoursEnabled: true,
    quietStart: "22:00",
    quietEnd: "08:00",
    blockedWords: [],
    keywords: [],
    updatedAt: new Date().toISOString(),
  };
}
