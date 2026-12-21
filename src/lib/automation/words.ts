/**
 * Parses a settings textarea value into individual words/keywords.
 *
 * Separators are commas and newlines (`\n`); every fragment is trimmed and
 * empty fragments are dropped, so `"a, ,\nb"` → `["a", "b"]`.
 *
 * NOTE: the separator class must be `/[,\n]/` — a double backslash would
 * match a literal backslash and the letter "n" instead of a newline and
 * shred words like "announce". Regression-tested in
 * tests/keyword-parse.test.mjs.
 */
export function parseWords(value: string): string[] {
  return value
    .split(/[,\n]/)
    .map((w) => w.trim())
    .filter(Boolean);
}
