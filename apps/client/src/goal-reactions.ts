import { Rng, type GoalView, type TeamId } from '@spf/sim';

interface ArmPose {
  /** Rotate out from the side, then bend the elbow in the same plane or forward. */
  raise: number;
  reach?: number;
  curl?: number;
  bend?: number;
}

/** Angles in radians, translations in metres. A signed knee lift alternates the supporting leg. */
interface ReactionPose {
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

export const CELEBRATIONS = [discoKnees, chickenHop] as const;
export const TEAMMATE_REACTIONS = [victoryJump, fistPump, overheadWave] as const;
export const OPPONENT_REACTIONS = [headShake, handsOnHead, protest] as const;

/** A separate cosmetic RNG keeps picks stable across viewers, replays and reconnects. */
export function chooseReactions(goal: GoalView, players: readonly { team: TeamId }[]) {
  const rng = new Rng(goal.tick);
  return players.map(({ team }, id) => {
    const list = team !== goal.team ? OPPONENT_REACTIONS : id === goal.scorerId ? CELEBRATIONS : TEAMMATE_REACTIONS;
    const expression: GoalPose['expression'] = team === goal.team ? 'happy' : 'upset';
    return {
      expression,
      move: list[Math.floor(rng.next() * list.length)]!,
      offset: id === goal.scorerId ? 0 : rng.next() * 0.55,
    };
  });
}
