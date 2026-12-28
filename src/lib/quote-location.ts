export type QuoteLocationMethod = "exact" | "normalized" | "token-fuzzy";

export interface QuoteLocation {
  start: number;
  end: number;
  method: QuoteLocationMethod;
}

interface Token {
  value: string;
  start: number;
  end: number;
}

const wordPattern = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)?/gu;

function normalizeToken(token: string): string {
  return token.normalize("NFKC").replace(/[’]/g, "'").toLowerCase();
}

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let match: RegExpExecArray | null;
  wordPattern.lastIndex = 0;
  while ((match = wordPattern.exec(text))) {
    tokens.push({
      value: normalizeToken(match[0]),
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  return tokens;
}

function expandTrailingPunctuation(content: string, end: number): number {
  const tail = content.slice(end);
  const match = /^(?:["'”’)]*)(?:\.{1,3}|…|[!?])(?:["'”’)]*)/.exec(tail);
  return match ? end + match[0].length : end;
}

function locationFromTokens(
  content: string,
  tokens: Token[],
  startIndex: number,
  length: number,
  method: QuoteLocationMethod,
): QuoteLocation {
  const start = tokens[startIndex].start;
  const last = tokens[startIndex + length - 1];
  return {
    start,
    end: expandTrailingPunctuation(content, last.end),
    method,
  };
}

function tokenEditDistance(a: string[], b: string[]): number {
  const previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + cost,
      );
    }
    previous.splice(0, previous.length, ...current);
  }
  return previous[b.length];
}

function findNormalizedExact(
  content: string,
  contentTokens: Token[],
  quoteTokens: Token[],
): QuoteLocation | null {
  const needle = quoteTokens.map((token) => token.value);
  if (needle.length === 0 || contentTokens.length < needle.length) return null;

  for (let i = 0; i <= contentTokens.length - needle.length; i++) {
    if (
      needle.every((token, offset) => contentTokens[i + offset].value === token)
    ) {
      return locationFromTokens(
        content,
        contentTokens,
        i,
        needle.length,
        "normalized",
      );
    }
  }
  return null;
}

function findFuzzy(
  content: string,
  contentTokens: Token[],
  quoteTokens: Token[],
): QuoteLocation | null {
  const quoteValues = quoteTokens.map((token) => token.value);
  if (quoteValues.length < 6) return null;

  type Candidate = { index: number; length: number };
  let best: Candidate[] = [];
  let bestDistance = Infinity;
  const lengths = [
    quoteValues.length - 1,
    quoteValues.length,
    quoteValues.length + 1,
  ].filter((length) => length > 0 && length <= contentTokens.length);

  for (const length of lengths) {
    for (let i = 0; i <= contentTokens.length - length; i++) {
      const window = contentTokens
        .slice(i, i + length)
        .map((token) => token.value);
      const distance = tokenEditDistance(quoteValues, window);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = [{ index: i, length }];
      } else if (distance === bestDistance) {
        best.push({ index: i, length });
      }
    }
  }

  if (best.length === 0 || bestDistance > 1) return null;

  // Equal-distance windows count as ambiguity only when they sit at distinct
  // locations. An edit at the quote boundary always produces overlapping
  // L and L±1 windows with the same distance — that's one location, not two.
  const overlaps = (a: Candidate, b: Candidate) =>
    a.index < b.index + b.length && b.index < a.index + a.length;
  const groups: Candidate[][] = [];
  for (const candidate of best) {
    const group = groups.find((g) => g.some((o) => overlaps(o, candidate)));
    if (group) group.push(candidate);
    else groups.push([candidate]);
  }
  if (groups.length !== 1) return null;

  const chosen = groups[0].sort(
    (a, b) =>
      Math.abs(a.length - quoteValues.length) -
        Math.abs(b.length - quoteValues.length) || a.index - b.index,
  )[0];
  return locationFromTokens(
    content,
    contentTokens,
    chosen.index,
    chosen.length,
    "token-fuzzy",
  );
}

/**
 * Locate a model-provided quote conservatively. Exact substring matching wins;
 * normalized token matching handles harmless punctuation, case, and whitespace
 * drift; fuzzy matching allows only one token edit in longer quotes.
 */
export function locateQuote(content: string, quote: string): QuoteLocation | null {
  const trimmed = quote.trim();
  if (!trimmed) return null;

  const exact = content.indexOf(trimmed);
  if (exact !== -1) {
    return { start: exact, end: exact + trimmed.length, method: "exact" };
  }

  const contentTokens = tokenize(content);
  const quoteTokens = tokenize(trimmed);
  return (
    findNormalizedExact(content, contentTokens, quoteTokens) ??
    findFuzzy(content, contentTokens, quoteTokens)
  );
}

function countNormalizedMatches(contentTokens: Token[], quoteTokens: Token[]): number {
  const needle = quoteTokens.map((token) => token.value);
  if (needle.length === 0) return 0;
  let count = 0;
  for (let i = 0; i <= contentTokens.length - needle.length; i++) {
    if (needle.every((token, offset) => contentTokens[i + offset].value === token)) count++;
  }
  return count;
}

/**
 * Stricter than locateQuote, for code that rewrites the document: the quote
 * must match exactly or after harmless normalization, and only once. A
 * one-token fuzzy match can hide a dropped "not", and a repeated passage
 * leaves no way to know which copy the reviewer meant.
 */
export function locateUniqueQuote(content: string, quote: string): QuoteLocation | null {
  const located = locateQuote(content, quote);
  if (!located || located.method === "token-fuzzy") return null;
  const trimmed = quote.trim();
  if (located.method === "exact" && content.indexOf(trimmed, located.start + 1) !== -1) return null;
  if (countNormalizedMatches(tokenize(content), tokenize(trimmed)) > 1) return null;
  return located;
}

/**
 * Whether a reviewer's quote is grounded in the document: found verbatim or
 * after harmless normalization. A fuzzy match is not enough to treat the
 * quote as evidence, for the same reason it is not enough to patch.
 */
export function quoteIsVerified(content: string, quote: string): boolean {
  const located = locateQuote(content, quote);
  return !!located && located.method !== "token-fuzzy";
}
