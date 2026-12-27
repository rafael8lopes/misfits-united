import { CHARACTERS, CURSE_EFFECT_IDS, KEEPER, POWER_UP_IDS, SIGNATURES } from '@spf/content';
import { ACTION_CODES } from '@spf/sim';
import type { JoinOptions } from './messages';

/** Bump when the wire format changes. A client and a server with different versions refuse to play together. */
export const PROTOCOL_VERSION = 10;

/** Message type bytes for the two binary messages. */
export const INPUT_MESSAGE = 1;
export const SNAPSHOT_MESSAGE = 2;

function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * The wire format refers to power-ups, signatures and actions by their position in the content lists. The page is
 * deployed separately from a host's server, so the two can be built from different commits; this fingerprint lets
 * them notice before a match starts instead of showing the wrong power. Check stats and signature tuning too,
 * since a new roster can reuse the same IDs while playing very differently.
 */
export const CONTENT_FINGERPRINT = fnv1a(
  [
    JSON.stringify(CHARACTERS.map(({ id, attributes, signature }) => [id, attributes, signature])),
    KEEPER.id,
    POWER_UP_IDS.join(','),
    JSON.stringify(SIGNATURES),
    CURSE_EFFECT_IDS.join(','),
    ACTION_CODES.join(','),
  ].join('|'),
);

export function joinOptions(nickname: string): JoinOptions {
  return { version: PROTOCOL_VERSION, fingerprint: CONTENT_FINGERPRINT, nickname: nickname.trim() };
}
