import Fuse from "fuse.js";
import type { SearchEntry } from "@/lib/types";

/**
 * Fuzzy search over the lesson index. Built per-interaction on the client;
 * entries are shipped once from the server.
 *
 * Lesson prose and inline code live in `entry.body` as sentences. They are not
 * part of the Fuse keys: a body hit is an exact, case-insensitive term match and
 * always ranks after title, heading and metadata matches.
 */
export function createSearchFuse(entries: SearchEntry[]) {
  return new Fuse(entries, {
    keys: [
      { name: "title", weight: 0.45 },
      { name: "description", weight: 0.2 },
      { name: "tags", weight: 0.15 },
      { name: "keywords", weight: 0.1 },
      { name: "headings", weight: 0.1 },
    ],
    threshold: 0.35,
    ignoreLocation: true,
    includeScore: true,
    includeMatches: true,
    shouldSort: true,
  });
}

/** The matched sentence split around the term, ready to highlight. */
export interface SearchExcerpt {
  before: string;
  match: string;
  after: string;
}

export interface SearchResult {
  entry: SearchEntry;
  /** Present when the term appears in the lesson prose or inline code. */
  excerpt: SearchExcerpt | null;
}

/**
 * Rank tiers, lowest first: title, heading, lesson body, remaining fuzzy
 * matches. The top three tiers need the term itself (case-insensitive
 * substring), so an accidental near-spelling in a title cannot push an exact
 * sentence hit down the list.
 */
const TIER_TITLE = 0;
const TIER_HEADING = 1;
const TIER_BODY = 2;
const TIER_FUZZY = 3;

interface Ranked {
  entry: SearchEntry;
  excerpt: SearchExcerpt | null;
  tier: number;
  score: number;
  order: number;
}

/** Finds the first sentence that contains the term and splits it for highlight. */
function findExcerpt(
  body: string[],
  term: string,
  needle: string
): SearchExcerpt | null {
  for (const sentence of body) {
    const at = sentence.toLowerCase().indexOf(needle);
    if (at === -1) continue;
    return {
      before: sentence.slice(0, at),
      match: sentence.slice(at, at + term.length),
      after: sentence.slice(at + term.length),
    };
  }
  return null;
}

/** Case-insensitive substring test shared by title and heading checks. */
function includesTerm(value: string, needle: string): boolean {
  return value.toLowerCase().includes(needle);
}

/**
 * Searches lessons and returns ranked results with a highlighted sentence.
 *
 * Order: title matches first, then heading matches, then matches inside
 * lesson prose or inline code, then the remaining fuzzy matches (description,
 * tags, keywords, and near spelling). Body-only hits keep the entries' stable
 * order within their tier.
 */
export function searchLessons(
  entries: SearchEntry[],
  query: string,
  fuse: Fuse<SearchEntry> = createSearchFuse(entries)
): SearchResult[] {
  const term = query.trim();
  if (!term) return [];
  const needle = term.toLowerCase();

  const ranked = new Map<number, Ranked>();
  const add = (candidate: Ranked) => {
    const current = ranked.get(candidate.order);
    if (
      !current ||
      candidate.tier < current.tier ||
      (candidate.tier === current.tier && candidate.score < current.score)
    ) {
      ranked.set(candidate.order, candidate);
    }
  };

  for (const result of fuse.search(term)) {
    const entry = result.item;
    const matchedKeys = new Set((result.matches ?? []).map((match) => match.key));
    const excerpt = findExcerpt(entry.body ?? [], term, needle);

    const titleMatch = includesTerm(entry.title, needle);
    const headingMatch = entry.headings.some((heading) =>
      includesTerm(heading, needle)
    );
    const tier = titleMatch
      ? TIER_TITLE
      : headingMatch
        ? TIER_HEADING
        : excerpt
          ? TIER_BODY
          : TIER_FUZZY;

    add({
      entry,
      excerpt,
      tier,
      score: result.score ?? 0,
      order: result.refIndex,
    });
  }

  entries.forEach((entry, order) => {
    if (ranked.has(order)) return;
    const excerpt = findExcerpt(entry.body ?? [], term, needle);
    const titleMatch = includesTerm(entry.title, needle);
    const headingMatch = entry.headings.some((heading) =>
      includesTerm(heading, needle)
    );
    if (!titleMatch && !headingMatch && !excerpt) return;

    add({
      entry,
      excerpt,
      tier: titleMatch
        ? TIER_TITLE
        : headingMatch
          ? TIER_HEADING
          : TIER_BODY,
      score: 0,
      order,
    });
  });

  return [...ranked.values()]
    .sort((a, b) => a.tier - b.tier || a.score - b.score || a.order - b.order)
    .map(({ entry, excerpt }) => ({ entry, excerpt }));
}
