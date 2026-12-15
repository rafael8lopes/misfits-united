import { Rng, type GoalView, type PlayerLook } from '@spf/sim';

interface ArmPose {
  /** Rotate out from the side, then bend the elbow in the same plane or forward. */
  raise: number;
  reach?: number;
  curl?: number;
  bend?: number;
}

/** Angles in radians, translations in metres. A signed knee lift alternates the supporting leg. */
interface ReactionPose {
  showProp?: boolean;
  lean?: number;
  tilt?: number;
  twist?: number;
  nod?: number;
  look?: number;
  sway?: number;
  squat?: number;
  knee?: number;
  jump?: number;
  arm: (side: number) => ArmPose;
}

type Reaction = (seconds: number) => ReactionPose;
export type GoalPose = ReactionPose & { expression: 'happy' | 'upset' };

// Throw a hand up on each beat and kick the opposite knee out, looking back at the camera.
const discoKnees: Reaction = (t) => {
  const beat = t * Math.PI * 2.4;
  const step = Math.sin(beat);
  const point = Math.tanh(2.4 * step);
  return {
    showProp: true,
    knee: 1.15 * step,
    sway: -0.15 * step,
    squat: 0.18 + 0.34 * Math.cos(beat) ** 2,
    tilt: 0.29 * point,
    twist: 0.46 * Math.cos(beat),
    nod: -0.12 + 0.16 * Math.sin(beat * 2),
    look: -0.34 * Math.cos(beat),
    arm: (side) => ({
      raise: 1.44 - side * point * 1.09,
      bend: 0.62 + side * point * 0.52,
      reach: -0.16,
    }),
  };
};

// Flap twice per hop, with a deep wind-up and an exaggerated head bob.
const chickenHop: Reaction = (t) => {
  const beat = t * Math.PI * 3.6;
  const hop = Math.max(0, Math.sin(beat));
  const dip = Math.max(0, -Math.sin(beat));
  const wobble = Math.cos(beat / 2);
  return {
    jump: 0.31 * hop,
    squat: 0.28 + 0.55 * dip,
    lean: 0.08 + 0.25 * dip,
    tilt: 0.23 * wobble,
    twist: 0.46 * wobble,
    look: -0.4 * wobble,
    nod: -0.23 + 0.26 * Math.cos(2 * beat),
    arm: () => ({ raise: 1.38 + 0.6 * Math.sin(beat * 2), curl: -1.38, bend: 0.48 }),
  };
};

const victoryJump: Reaction = (t) => {
  const bounce = Math.sin(t * 10);
  return {
    jump: 0.48 * Math.max(0, bounce),
    squat: 0.15 + 0.58 * Math.max(0, -bounce),
    lean: -0.12,
    nod: -0.18,
    arm: () => ({ raise: 2.15 + 0.21 * bounce, curl: 0.4, bend: 0.34 - 0.3 * bounce }),
  };
};

const fistPump: Reaction = (t) => {
  const pump = Math.sin(t * 9);
  return {
    twist: 0.3 * pump,
    squat: 0.28 + 0.12 * pump,
    arm: (side) => ({ raise: 1.45 + side * pump * 0.93, reach: -0.55, bend: 0.92 - side * pump * 0.72 }),
  };
};

const overheadWave: Reaction = (t) => ({
  tilt: 0.27 * Math.sin(t * 6),
  nod: -0.23,
  arm: (side) => ({ raise: 2.52 + side * 0.36 * Math.sin(t * 6), curl: 0.27, bend: 0.2 }),
});

const headShake: Reaction = (t) => ({
  lean: 0.42 + 0.07 * Math.sin(t * 4),
  nod: 0.51,
  look: 0.52 * Math.sin(t * 8),
  arm: () => ({ raise: 0.18, reach: -0.35, bend: 0.16 }),
});

const handsOnHead: Reaction = (t) => ({
  lean: 0.17 + 0.19 * Math.sin(t * 4),
  nod: 0.14,
  tilt: 0.09 * Math.cos(t * 4),
  arm: () => ({ raise: 2.43, curl: 1.82, reach: -0.24 }),
});

const protest: Reaction = (t) => {
  const shrug = Math.sin(t * 7);
  return {
    lean: -0.14,
    look: 0.54 * Math.cos(t * 4),
    nod: -0.14 * shrug,
    arm: () => ({ raise: 0.98 + 0.26 * shrug, reach: -0.39, curl: 0.88, bend: 0.88 }),
  };
};

// Rita slides a hand across the table, then sweeps the pot back towards herself.
const rakeThePot: Reaction = (t) => {
  const turn = Math.sin(t * 5);
  const pull = (1 - Math.cos(t * 10)) / 2;
  return {
    showProp: true,
    squat: 0.24 + 0.26 * (1 - pull),
    lean: 0.34 - 0.54 * pull,
    twist: turn * 0.41,
    look: -turn * 0.34,
    nod: 0.15 - 0.38 * pull,
    arm: (side) => ({
      raise: 0.68 + side * turn * 0.52,
      reach: -1.32 + 1.05 * pull,
      bend: 0.16 + 1.22 * pull,
    }),
  };
};

// Pepper shakes up the hot sauce.
const sauceShake: Reaction = (t) => {
  const toss = (1 - Math.cos(t * 7.5)) / 2;
  return {
    showProp: true,
    squat: 0.58 - 0.48 * toss,
    twist: -0.24 + 0.46 * toss,
    nod: 0.35 - 0.72 * toss,
    knee: 0.48 * toss,
    arm: (side) =>
      side > 0
        ? { raise: 0.37 + 0.28 * toss, reach: -0.47 - 1.06 * toss, bend: 0.9 + 0.44 * toss }
        : { raise: 1.3, reach: -0.23, curl: -1.49 },
  };
};

// Ash coasts through a lazy, off-balance aeroplane with a delayed head roll.
const cloudNine: Reaction = (t) => {
  const drift = Math.sin(t * 3.8);
  return {
    showProp: true,
    tilt: 0.4 * drift,
    sway: -0.18 * drift,
    twist: 0.37 * Math.cos(t * 3.8),
    knee: 0.67 * drift,
    nod: -0.21 + 0.13 * Math.sin(t * 7.6),
    look: -0.41 * Math.cos(t * 3.8 - 0.45),
    arm: (side) => ({ raise: 1.51 + side * 0.23 * drift, curl: 0.28 * Math.sin(t * 3.8 - 0.7) }),
  };
};

// Frosty heaves his spanner overhead, then holds the pose for the crowd.
const spannerLift: Reaction = (t) => {
  const lift = Math.min(1, (1 - Math.cos(t * 4.2)) * 0.75);
  return {
    showProp: true,
    squat: 0.75 - 0.62 * lift,
    lean: 0.33 - 0.48 * lift,
    nod: 0.16 - 0.37 * lift,
    arm: () => ({ raise: 0.46 + 1.99 * lift, reach: -0.88 * (1 - lift), bend: 0.97 - 0.76 * lift }),
  };
};

const scorerMoves: Readonly<Record<string, Reaction>> = {
  volt: discoKnees,
  brick: rakeThePot,
  ember: sauceShake,
  mist: cloudNine,
  tundra: spannerLift,
};

export const CELEBRATIONS = [...Object.values(scorerMoves), chickenHop];
export const TEAMMATE_REACTIONS = [victoryJump, fistPump, overheadWave] as const;
export const OPPONENT_REACTIONS = [headShake, handsOnHead, protest] as const;

/** Show the regular's own move in the roster. The keeper joins in with his teammate jump. */
export function showcasePose(characterId: string, seconds: number): GoalPose {
  const move = scorerMoves[characterId] ?? victoryJump;
  return { ...move(seconds), expression: 'happy' };
}

/** A separate cosmetic RNG keeps picks stable across viewers, replays and reconnects. */
export function chooseReactions(goal: GoalView, players: readonly Pick<PlayerLook, 'team' | 'characterId'>[]) {
  const rng = new Rng(goal.tick);
  return players.map(({ team, characterId }, id) => {
    const list = team !== goal.team ? OPPONENT_REACTIONS : TEAMMATE_REACTIONS;
    // Keep an occasional chicken dance, without changing how many random numbers a goal uses.
    const roll = rng.next();
    const scorer = team === goal.team && id === goal.scorerId;
    const expression: GoalPose['expression'] = team === goal.team ? 'happy' : 'upset';
    return {
      expression,
      move: scorer ? (roll < 0.75 ? (scorerMoves[characterId] ?? discoKnees) : chickenHop) : list[Math.floor(roll * list.length)]!,
      offset: id === goal.scorerId ? 0 : rng.next() * 0.55,
    };
  });
}
