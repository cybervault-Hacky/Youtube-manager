/**
 * Keyword / blocked-word textarea parsing regression test — FIX1 from the
 * final production audit.
 *
 * The original helper split on `/[,\\n]/`, which matches a comma, a literal
 * backslash, or the LETTER "n" — not a newline. Words containing "n" were
 * shredded ("announce" → fragments) and newline-separated input was never
 * split. The parser now lives in src/lib/automation/words.ts as a pure
 * function; this suite imports it directly (Node type-stripping) and locks
 * the behavior down:
 *
 *   - words containing the letter "n"
 *   - comma-separated values (incl. stray spaces)
 *   - newline-separated values (incl. \r\n)
 *   - mixed input with empty fragments
 *   - trimming + empty-value filtering preserved
 *
 * Run: npm run test:keywords
 */
import { parseWords } from "../src/lib/automation/words.ts";

let passed = 0;
let failed = 0;
const ok = (l) => {
  passed++;
  console.log(`  ok   ${l}`);
};
const fail = (l, d = "") => {
  failed++;
  console.error(`  FAIL ${l}${d ? ` — ${d}` : ""}`);
};
const assert = (c, l, d) => (c ? ok(l) : fail(l, d));

function expect(input, want, label) {
  const got = parseWords(input);
  assert(
    JSON.stringify(got) === JSON.stringify(want),
    label,
    `input=${JSON.stringify(input)} got=${JSON.stringify(got)} want=${JSON.stringify(want)}`
  );
}

console.log("── words containing the letter \"n\" ─────────────────────────────");
expect("announce", ["announce"], "single word with n stays intact");
expect("n", ["n"], "bare letter n is a word, not a separator");
expect("networking, planning", ["networking", "planning"], "two n-words split by comma");
expect("canary\nfinishing", ["canary", "finishing"], "n-words split by newline");

console.log("── comma-separated values ───────────────────────────────────────");
expect("alpha, beta ,gamma", ["alpha", "beta", "gamma"], "commas + stray spaces trimmed");
expect("alpha,beta", ["alpha", "beta"], "no-space commas");
expect("alpha, ,beta,", ["alpha", "beta"], "empty comma fragments dropped");

console.log("── newline-separated values ─────────────────────────────────────");
expect("one\ntwo\nthree", ["one", "two", "three"], "LF-separated");
expect("one\r\ntwo\r\nthree", ["one", "two", "three"], "CRLF-separated (\\r trimmed)");
expect("first\n", ["first"], "trailing newline dropped");

console.log("── mixed input ──────────────────────────────────────────────────");
expect(
  "news, gaming\nfun, ,\n",
  ["news", "gaming", "fun"],
  "mixed commas + newlines + empties"
);
expect("a, b\nc,d", ["a", "b", "c", "d"], "both separators in one value");

console.log("── trimming + empty-value filtering ─────────────────────────────");
expect("", [], "empty string → []");
expect("   ", [], "whitespace-only → []");
expect(" ,\n , ", [], "separator-only → []");
expect("  spaced  ,  out  ", ["spaced", "out"], "each fragment trimmed");

console.log(`\nkeyword-parse: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
