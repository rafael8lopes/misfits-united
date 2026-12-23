import type { PickupKind } from '@spf/sim';
import { PICKUP_ART } from '../pickup-art';
import ash from './art/ash.webp';
import bouncer from './art/bouncer.webp';
import frosty from './art/frosty.webp';
import pepper from './art/pepper.webp';
import rita from './art/rita.webp';
import ron from './art/ron.webp';

// Keep the wire IDs stable for rooms and replays.
export const portraits: Record<string, string> = { volt: ron, brick: rita, ember: pepper, mist: ash, tundra: frosty, keeper: bouncer };

export function PickupIcon({ kind }: { kind: PickupKind }) {
  const { src, name } = PICKUP_ART[kind];
  return <img className="pickup-icon" src={src} alt={name} />;
}

const paths = {
  pause: <path fill="currentColor" d="M5 4h4v16H5zM15 4h4v16h-4z" />,
  play: <path fill="currentColor" d="M6 3l14 9-14 9z" />,
  ball: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="m12 7 5 4-2 5H9l-2-5z" fill="currentColor" />
      <path d="M12 7V2M7 11 2.5 9m14.5 2 4.5-2M9 16l-3 4m9-4 3 4" />
    </>
  ),
  friends: (
    <>
      <circle cx="9" cy="8" r="4" fill="currentColor" />
      <path d="M2 20v-1c0-7 14-7 14 0v1Z" fill="currentColor" />
      <path d="M16 5a3 3 0 0 1 0 6m2 3q4 1 4 6h-3" />
    </>
  ),
  book: <path d="M12 6Q8 3 2 4v15q6-1 10 2 4-3 10-2V4q-6-1-10 2v15M6 9l2 .5M6 13l2 .5M16 9.5l2-.5m-2 4.5 2-.5" />,
  next: <path strokeWidth="3.5" d="m8 5 7 7-7 7" />,
  back: <path d="m10 5-7 7 7 7M3 12h18" />,
  check: <path strokeWidth="3.5" d="m4 12 5 5L20 6" />,
  keys: (
    <>
      <rect x="1.5" y="5" width="21" height="14" rx="1" />
      <path d="M5 9h.1m3.4 0h.1m3.4 0h.1m3.4 0h.1m3.4 0h.1M5 12h.1m3.4 0h.1m3.4 0h.1m3.4 0h.1m3.4 0h.1M8 15.4h8" />
    </>
  ),
  controller: (
    <>
      <path d="M8 6h8c3 0 4 2 5 6l1 5c.6 3.5-2.8 4-4.5 2L15 16H9l-2.5 3c-1.7 2-5.1 1.5-4.5-2l1-5c1-4 2-6 5-6Z" />
      <path d="M6 11h4m-2-2v4m7-1h.1m2.5-2.5h.1" />
    </>
  ),
  sound: <path d="M3 9h4l5-5v16l-5-5H3zM16 8q4 4 0 8m3-11q6 7 0 14" />,
  mute: <path d="M3 9h4l5-5v16l-5-5H3zM16 9l6 6m0-6-6 6" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="10" />
      <path d="M12 6v6l4 2" />
    </>
  ),
  bolt: <path d="M15 2 4 14h7l-2 8L20 9h-7z" fill="currentColor" />,
  link: <path d="m10 14 4-4m-5 0 5-6a4.5 4.5 0 0 1 6 6l-3 3m-2 1-5 6a4.5 4.5 0 0 1-6-6l3-3" />,
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      className="icon"
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      {paths[name]}
    </svg>
  );
}
