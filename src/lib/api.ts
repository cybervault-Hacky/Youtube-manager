import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import type { User } from "@/lib/store/types";

export function ok(data: unknown, init?: ResponseInit): NextResponse {
  return NextResponse.json(data, init);
}

export function fail(
  status: number,
  message: string,
  fields?: Record<string, string>
): NextResponse {
  return NextResponse.json({ error: message, fields }, { status });
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public fields?: Record<string, string>
  ) {
    super(message);
  }
}

/** Returns the signed-in user or null. */
export async function getApiUser(): Promise<User | null> {
  return getSessionUser();
}

/** Returns the signed-in user or a 401 response (use with `?? return`). */
export async function requireApiUser(): Promise<User | NextResponse> {
  const user = await getSessionUser();
  if (!user) return fail(401, "You need to sign in to do that.");
  return user;
}

export function isUser(value: User | NextResponse): value is User {
  return !(value instanceof NextResponse);
}

export async function readJson<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    return {} as T;
  }
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof ApiError) return fail(err.status, err.message, err.fields);
  console.error("[api]", err);
  return fail(500, "Something went wrong on our end. Please try again.");
}
