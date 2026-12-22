import type { PickupKind } from '@spf/sim';
import pint from './ui/art/golden-pint.webp';
import chip from './ui/art/lucky-chip.webp';
import hazard from './ui/art/yard-hazard.webp';

/** Match art and labels share a key with the existing room and replay formats. */
export const PICKUP_ART = {
  star: { name: 'Golden Pint', src: pint },
  orb: { name: 'Lucky Chip', src: chip },
  curse: { name: 'Yard Hazard', src: hazard },
} as const satisfies Record<PickupKind, { name: string; src: string }>;
