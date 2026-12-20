/**
 * Shared engine clock — tiny state module with NO imports, so both the
 * scheduler and the tick path can record/observe ticks without a circular
 * import between them.
 */
let lastTickAt: string | null = null;

export function noteTick(at: string = new Date().toISOString()): void {
  lastTickAt = at;
}

export function getLastTickAt(): string | null {
  return lastTickAt;
}
