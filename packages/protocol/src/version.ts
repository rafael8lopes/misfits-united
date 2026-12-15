import { CHARACTERS, CURSE_EFFECT_IDS, KEEPER, POWER_UPS, SIGNATURES } from '@spf/content';
import { ACTIONS, type ActionKind } from '@spf/sim';

/** Bump when the wire format changes. A client and a server with different versions refuse to play together. */
export const PROTOCOL_VERSION = 9;

/** Message type bytes for the two binary messages. */
export const INPUT_MESSAGE = 1;
export const SNAPSHOT_MESSAGE = 2;

/** Action ids in wire order. Index 0 is "no action". */
export const ACTION_CODES: readonly (ActionKind | 'none')[] = ['none', ...(Object.keys(ACTIONS) as ActionKind[])];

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
    POWER_UPS.map((p) => p.id).join(','),
    JSON.stringify(SIGNATURES),
    CURSE_EFFECT_IDS.join(','),
    ACTION_CODES.join(','),
  ].join('|'),
);
