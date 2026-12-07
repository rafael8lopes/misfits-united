import { z } from 'zod';

/** Every character spends exactly this many points across the five attributes (plan 3.2). */
export const ATTRIBUTE_BUDGET = 25;
export const ATTRIBUTE_MIN = 1;
export const ATTRIBUTE_MAX = 10;

/** Timed effects the simulation knows how to run. Power-ups pick one of these by id. */
export const EFFECT_IDS = ['invisible', 'doubleBall', 'infiniteStamina', 'speedBurst', 'shield'] as const;
export type EffectId = (typeof EFFECT_IDS)[number];

/** Negative timed effects a cursed character suffers. A character has at most one at a time. */
export const CURSE_EFFECT_IDS = ['slow', 'tiny', 'mute', 'slippery', 'vomit', 'fog'] as const;
export type CurseEffectId = (typeof CURSE_EFFECT_IDS)[number];

const id = z.string().regex(/^[a-z][a-zA-Z0-9]*$/, 'ids are camelCase');
const seconds = z.number().positive();
const label = z.string().min(1);

const attribute = z.number().int().min(ATTRIBUTE_MIN).max(ATTRIBUTE_MAX);

export const AttributesSchema = z
  .object({
    strength: attribute,
    speed: attribute,
    stamina: attribute,
    powerShot: attribute,
    health: attribute,
  })
  .refine((a) => a.strength + a.speed + a.stamina + a.powerShot + a.health === ATTRIBUTE_BUDGET, {
    message: `attributes must add up to ${ATTRIBUTE_BUDGET}`,
  });
export type Attributes = z.infer<typeof AttributesSchema>;

export const CharacterSchema = z.object({
  id,
  name: label,
  archetype: label,
  /** Kit colour as #rrggbb. */
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  attributes: AttributesSchema,
  /** Id of this character's signature power. */
  signature: id,
});
export type CharacterDef = z.infer<typeof CharacterSchema>;

export const KeeperSchema = CharacterSchema.omit({ signature: true });
export type KeeperDef = z.infer<typeof KeeperSchema>;

export const PowerUpSchema = z.object({
  id,
  name: label,
  description: label,
  effect: z.enum(EFFECT_IDS),
  seconds,
  enabled: z.boolean(),
});
export type PowerUpDef = z.infer<typeof PowerUpSchema>;

export const CurseSchema = z.object({
  id,
  name: label,
  description: label,
  effect: z.enum(CURSE_EFFECT_IDS),
  seconds,
  enabled: z.boolean(),
});
export type CurseDef = z.infer<typeof CurseSchema>;

const signatureBase = { id, name: label, description: label, enabled: z.boolean() };

export const SignatureSchema = z.discriminatedUnion('kind', [
  z.object({
    ...signatureBase,
    kind: z.literal('lightningDash'),
    /** Metres per second while dashing through opponents. */
    speed: z.number().positive(),
    seconds,
  }),
  z.object({
    ...signatureBase,
    kind: z.literal('quakeStomp'),
    radius: z.number().positive(),
    damage: z.number().nonnegative(),
  }),
  z.object({
    ...signatureBase,
    kind: z.literal('meteorShot'),
    speed: z.number().positive(),
    /** How long whoever the meteor hits stays down. */
    knockdownSeconds: seconds,
  }),
  z.object({
    ...signatureBase,
    kind: z.literal('mirrorImages'),
    count: z.number().int().min(1).max(4),
    seconds,
    speed: z.number().positive(),
  }),
  z.object({
    ...signatureBase,
    kind: z.literal('iceWall'),
    width: z.number().positive(),
    thickness: z.number().positive(),
    height: z.number().positive(),
    /** Distance in front of the caster. */
    distance: z.number().positive(),
    seconds,
  }),
]);
export type SignatureDef = z.infer<typeof SignatureSchema>;

export const PickupSchema = z.object({
  orbIntervalSeconds: seconds,
  starIntervalSeconds: seconds,
  /** A cursed orb appears this often. Whoever touches it, human or bot, gets a random curse. */
  curseIntervalSeconds: seconds,
  /** Unclaimed pickups vanish after this long. */
  expirySeconds: seconds,
});
export type PickupSettings = z.infer<typeof PickupSchema>;

const dimension = z.number().positive();
export const StadiumSchema = z.object({
  id,
  name: label,
  arena: z.object({
    halfWidth: dimension,
    halfLength: dimension,
    goalHalfWidth: dimension,
    goalHeight: dimension,
    goalDepth: dimension,
    ceilingHeight: dimension,
  }).refine((a) => a.goalHalfWidth < a.halfWidth && a.goalHeight < a.ceilingHeight, {
    message: 'the goal must fit inside the arena',
  }),
  standColor: z.string().regex(/^#[0-9a-f]{6}$/i),
});
export type StadiumDef = z.infer<typeof StadiumSchema>;

export const ContentSchema = z
  .object({
    /** The first preset is the default stadium. */
    stadiums: z.tuple([StadiumSchema]).rest(StadiumSchema),
    characters: z.array(CharacterSchema).min(4),
    /** The generic bot goalkeeper (A9). Not part of the roster. */
    keeper: KeeperSchema,
    powerUps: z.array(PowerUpSchema).min(1),
    signatures: z.array(SignatureSchema).min(1),
    curses: z.array(CurseSchema).min(1),
    pickups: PickupSchema,
  })
  .superRefine((content, ctx) => {
    const fail = (message: string): void => {
      ctx.addIssue({ code: 'custom', message });
    };
    const unique = (what: string, ids: readonly string[]): void => {
      const seen = new Set<string>();
      for (const item of ids) {
        if (seen.has(item)) fail(`duplicate ${what} id "${item}"`);
        seen.add(item);
      }
    };

    unique('stadium', content.stadiums.map((s) => s.id));
    unique('character', [...content.characters, content.keeper].map((c) => c.id));
    unique('power-up', content.powerUps.map((p) => p.id));
    unique('signature', content.signatures.map((s) => s.id));
    unique('curse', content.curses.map((c) => c.id));
    unique('curse effect', content.curses.map((c) => c.effect));

    if (!content.powerUps.some((p) => p.enabled)) fail('at least one power-up must be enabled');
    if (!content.curses.some((c) => c.enabled)) fail('at least one curse must be enabled');

    for (const character of content.characters) {
      const signature = content.signatures.find((s) => s.id === character.signature);
      if (!signature) fail(`character "${character.id}" uses unknown signature "${character.signature}"`);
      else if (!signature.enabled) fail(`character "${character.id}" uses disabled signature "${signature.id}"`);
    }
  });
export type ContentDef = z.infer<typeof ContentSchema>;
