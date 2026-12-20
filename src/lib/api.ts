import { NextResponse } from "next/server";
import { isUser as _isUser, requireApiUser, type User } from "@/lib/auth/session";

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

/** Returns the signed-in user or a 401/503 response (use with `isUser`). */
export { requireApiUser };
export const isUser = _isUser;
export type { User };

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
