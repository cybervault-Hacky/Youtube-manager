import { createHash, createHmac, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { readDb, updateDb } from "@/lib/store/db";
import type { User } from "@/lib/store/types";

const COOKIE_NAME = "aym_session";
const SESSION_DAYS = 7;

function secret(): string {
  return process.env.AUTH_SECRET || "dev-only-insecure-secret-set-AUTH_SECRET";
}

export function hashToken(token: string): string {
  return createHash("sha256").update(`${token}:${secret()}`).digest("hex");
}

/** Signs an opaque value with the app secret (used for OAuth state, etc.). */
export function sign(value: string): string {
  return createHmac("sha256", secret()).update(value).digest("base64url");
}

export function verifySignature(value: string, signature: string): boolean {
  const expected = sign(value);
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqualBuffer(a, b);
}

function timingSafeEqualBuffer(a: Buffer, b: Buffer): boolean {
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function createSession(userId: string): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  const expiresAt = new Date(now + SESSION_DAYS * 86_400_000).toISOString();
  await updateDb((db) => {
    db.sessions = db.sessions.filter(
      (s) => new Date(s.expiresAt).getTime() > now && s.userId !== userId
    );
    db.sessions.push({
      tokenHash: hashToken(token),
      userId,
      createdAt: new Date(now).toISOString(),
      expiresAt,
    });
  });
  const jar = await cookies();
  jar.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  });
}

export async function getSessionUser(): Promise<User | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE_NAME)?.value;
  if (!token) return null;
  const tokenHash = hashToken(token);
  const db = readDb();
  const session = db.sessions.find((s) => s.tokenHash === tokenHash);
  if (!session) return null;
  if (new Date(session.expiresAt).getTime() < Date.now()) return null;
  const user = db.users.find((u) => u.id === session.userId);
  return user ?? null;
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE_NAME)?.value;
  if (token) {
    const tokenHash = hashToken(token);
    await updateDb((db) => {
      db.sessions = db.sessions.filter((s) => s.tokenHash !== tokenHash);
    });
  }
  jar.delete(COOKIE_NAME);
}
