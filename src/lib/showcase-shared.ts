/** A game approved for the public showcase. The showcase is a demonstration of
 * what students build by finishing the course, not a game-promotion catalog —
 * a card carries a short description and an optional play link, nothing more. */
export interface ShowcaseGame {
  /** GitHub issue number acts as the stable id. */
  id: string;
  gameName: string;
  description: string;
  /** Optional link to the finished Roblox experience. */
  gameUrl: string | null;
  authorName: string;
  /** Profile handle of the submitter, when it exists. */
  handle: string | null;
  acceptedAt: string;
}

export const MAX_GAME_NAME = 100;
export const MAX_GAME_DESCRIPTION = 2000;
export const MAX_GAME_URL = 2048;

/** Removes marker-closing text and line breaks from a description so it cannot
 * close a showcase marker or add marker lines in the issue body. */
export function stripShowcaseDescriptionMarkers(value: string): string {
  let result = value;
  let next = result.replace(/-->/g, "");
  while (next !== result) {
    result = next;
    next = result.replace(/-->/g, "");
  }
  return result.replace(/[\r\n]+/g, " ");
}