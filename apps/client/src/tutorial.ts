import { TICK_RATE, type PlayerCommand, type SimEvent } from '@spf/sim';
import { LocalMatch } from './local-match';
import { DEFAULT_TEAM, type HudState } from './store';

export const lessons = ['Move', 'Sprint', 'Pass', 'Shoot', 'Power-up', 'Signature', 'Complete'] as const;
export type Lesson = (typeof lessons)[number];

/** Short drills using the same ball, movement and kick logic as a match.
 * Reset possession between drills so a miss can never strand a beginner. */
export class Tutorial extends LocalMatch {
  private readonly kickoff;
  private index = 0;
  private successTicks = 0;
  private movingTicks = 0;

  constructor() {
    super({ seed: 9, seconds: 3600, team: DEFAULT_TEAM, position: 4 });
    this.kickoff = this.simulation.snapshot();
    this.resetDrill();
  }

  private get lesson(): Lesson {
    return lessons[this.index] ?? 'Complete';
  }

  private resetDrill() {
    const sim = this.simulation;
    sim.restore({ ...this.kickoff, phase: 'playing', phaseTicks: 0 });
    const me = sim.players[this.controlled]!;
    if (this.lesson === 'Shoot' || this.lesson === 'Signature') me.z = 20;
    if (this.lesson === 'Signature') me.star = true;
    if (this.lesson === 'Power-up') me.orb = 'shield';
    for (const p of sim.players) {
      if (p.team === 1 && p.slot !== 0) p.x = 16;
      if (p.team === 0 && p.slot === 3) {
        p.x = 6;
        p.z = 5;
      }
    }
    // Place the carried ball and suppress random drops while the learner reads.
    sim.world.orbTicks = sim.world.starTicks = sim.world.curseTicks = 3601 * TICK_RATE;
    sim.step([]);
    this.movingTicks = 0;
  }

  override step(input: PlayerCommand): readonly SimEvent[] {
    const sim = this.simulation;
    const lesson = this.lesson;
    if (lesson === 'Complete') return [];
    if (this.successTicks > 0) {
      if (--this.successTicks === 0) {
        this.index++;
        this.resetDrill();
        return [];
      }
      return sim.phase === 'playing' ? sim.step([]) : [];
    }
    if (sim.clockSeconds < 60 || sim.phase !== 'playing' || sim.players[this.controlled]!.carriedBallId === null) this.resetDrill();
    const moving = lesson === 'Move' || lesson === 'Sprint';
    const shooting = lesson === 'Shoot' && input.shoot;
    const command: PlayerCommand = {
      moveX: moving || shooting ? input.moveX : 0,
      moveZ: moving || shooting ? input.moveZ : 0,
      sprint: lesson === 'Sprint' && input.sprint,
      pass: lesson === 'Pass' && input.pass,
      shoot: shooting,
      ...(shooting && input.aim ? { aim: input.aim } : {}),
      power: lesson === 'Power-up' && input.power,
      signature: lesson === 'Signature' && input.signature,
    };
    const commands: PlayerCommand[] = [];
    commands[this.controlled] = command;
    const events = sim.step(commands);
    if (moving && (input.moveX || input.moveZ) && (lesson === 'Move' || input.sprint)) this.movingTicks++;
    if (
      this.movingTicks >= TICK_RATE / 4 ||
      events.some((e) => (e.type === 'kick' || e.type === 'powerUp' || e.type === 'signature') && e.playerId === this.controlled)
    )
      this.successTicks = Math.round(TICK_RATE * 0.8);
    return events;
  }

  override hud(): HudState {
    return { ...super.hud(), lesson: this.lesson, passed: this.successTicks > 0 };
  }
}
