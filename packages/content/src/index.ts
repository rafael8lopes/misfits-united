import { RAW_CONTENT } from './data';
import {
  ContentSchema,
  type CharacterDef,
  type ContentDef,
  type CurseDef,
  type CurseEffectId,
  type KeeperDef,
  type PickupSettings,
  type PowerUpDef,
  type SignatureDef,
  type StadiumDef,
} from './schema';

export * from './schema';

/** Validates content and throws a readable error listing every problem. */
export function parseContent(raw: unknown): ContentDef {
  const result = ContentSchema.safeParse(raw);
  if (result.success) return result.data;
  const problems = result.error.issues.map((issue) => `${issue.path.join('.') || 'content'}: ${issue.message}`);
  throw new Error(`Invalid content:\n${problems.join('\n')}`);
}

const content = parseContent(RAW_CONTENT);

export const STADIUMS: readonly StadiumDef[] = content.stadiums;
export const DEFAULT_STADIUM = content.stadiums[0];

export function findStadium(id: string): StadiumDef | undefined {
  return STADIUMS.find((stadium) => stadium.id === id);
}

/** The roster, in display order. */
export const CHARACTERS: readonly CharacterDef[] = content.characters;
export const KEEPER: KeeperDef = content.keeper;
/** Every power-up, enabled or not. */
export const POWER_UPS: readonly PowerUpDef[] = content.powerUps;
/** Every curse, enabled or not. */
export const CURSES: readonly CurseDef[] = content.curses;
export const SIGNATURES: readonly SignatureDef[] = content.signatures;
export const PICKUP_SETTINGS: PickupSettings = content.pickups;

export function findCharacter(id: string): CharacterDef | undefined {
  return CHARACTERS.find((character) => character.id === id);
}

export function findPowerUp(id: string): PowerUpDef | undefined {
  return POWER_UPS.find((powerUp) => powerUp.id === id);
}

export function findSignature(id: string): SignatureDef | undefined {
  return SIGNATURES.find((signature) => signature.id === id);
}

export function findCurse(id: string): CurseDef | undefined {
  return CURSES.find((curse) => curse.id === id);
}

export function findCurseByEffect(effect: CurseEffectId): CurseDef | undefined {
  return CURSES.find((curse) => curse.effect === effect);
}
