import { KICK, PLAYER, type Simulation } from '@spf/sim';

function element(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id} element`);
  return found;
}

/** Plain DOM readout for M1. The React HUD replaces it in M2. */
export class Hud {
  private readonly goals = element('hud-goals');
  private readonly stamina = element('hud-stamina');
  private readonly charge = element('hud-charge');
  private lastGoals = '';

  update(sim: Simulation): void {
    const player = sim.players[0];
    if (!player) return;

    const goals = String(sim.goals[0]);
    if (goals !== this.lastGoals) {
      this.goals.textContent = goals;
      this.lastGoals = goals;
    }
    this.stamina.style.width = `${(player.stamina / PLAYER.staminaMax) * 100}%`;
    this.stamina.dataset.locked = String(player.sprintLocked);
    this.charge.style.width = `${(player.shootCharge / KICK.fullChargeTicks) * 100}%`;
  }
}
