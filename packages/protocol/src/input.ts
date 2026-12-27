import { NEUTRAL_COMMAND, type DigitalAim, type PlayerCommand } from '@spf/sim';
import { ByteReader, ByteWriter, ProtocolError } from './binary';
import { INPUT_MESSAGE } from './version';

/** Send the latest command plus two previous ticks to cover a lost packet. */
export const REPEATED_COMMANDS = 3;
/** Hard limit on the number of commands the codec accepts. */
export const MAX_INPUT_COMMANDS = 8;

export interface InputMessage {
  /** Sequence number of the last command in `commands`. The first one is `seq - commands.length + 1`. */
  readonly seq: number;
  /** One command per tick, oldest first. */
  readonly commands: readonly PlayerCommand[];
}

const BUTTONS = ['sprint', 'pass', 'shoot', 'power', 'signature'] as const;

// Bits 5–6 encode stick (0) or digital left/straight/right (1–3). Bit 7 advances a digital run.
const ADVANCE = 4;

function aimBits({ aim, shoot }: PlayerCommand): number {
  if (!aim) return 0;
  if (typeof aim !== 'object' || !shoot) throw new ProtocolError('Invalid shot control');
  return ((aim.turn + 2) | (aim.advance ? ADVANCE : 0)) << BUTTONS.length;
}

function readAim(mode: number): DigitalAim {
  if (mode === ADVANCE) throw new ProtocolError('Invalid stick mode');
  const direction = mode & 3;
  return { turn: direction === 1 ? -1 : direction === 2 ? 0 : 1, advance: !!(mode & ADVANCE) };
}

// The wire has no negative zero. Preserve that locally too, since atan2 distinguishes ±0 at a half turn.
const axis = (value: number): number => Math.round(Math.min(1, Math.max(-1, value)) * 127) || 0;

/** The command exactly as it arrives after a round trip. The server and tests compare against this. */
export function quantiseCommand(command: PlayerCommand): PlayerCommand {
  return { ...command, moveX: axis(command.moveX) / 127, moveZ: axis(command.moveZ) / 127 };
}

export function encodeInput(message: InputMessage): Uint8Array {
  const { seq, commands } = message;
  if (commands.length === 0 || commands.length > MAX_INPUT_COMMANDS) {
    throw new ProtocolError(`An input packet holds 1 to ${MAX_INPUT_COMMANDS} commands`);
  }

  const writer = new ByteWriter().u8(INPUT_MESSAGE).u32(seq).u8(commands.length);
  for (const command of commands) {
    const buttons = BUTTONS.reduce((bits, name, index) => bits | (command[name] ? 1 << index : 0), 0);
    writer.i8(axis(command.moveX)).i8(axis(command.moveZ)).u8(buttons | aimBits(command));
  }
  return writer.toBytes();
}

export function decodeInput(bytes: Uint8Array): InputMessage {
  const reader = new ByteReader(bytes);
  if (reader.u8() !== INPUT_MESSAGE) throw new ProtocolError('Not an input message');

  const seq = reader.u32();
  const count = reader.u8();
  if (count === 0 || count > MAX_INPUT_COMMANDS) throw new ProtocolError(`Bad command count ${count}`);

  const commands: PlayerCommand[] = [];
  for (let i = 0; i < count; i++) {
    const moveX = reader.i8();
    const moveZ = reader.i8();
    const buttons = reader.u8();
    const mode = buttons >> BUTTONS.length;
    const pressed = Object.fromEntries(BUTTONS.map((name, index) => [name, (buttons & (1 << index)) !== 0]));
    if (mode && !pressed.shoot) throw new ProtocolError('Aiming without Shoot');
    commands.push({
      ...NEUTRAL_COMMAND, ...pressed, moveX: Math.max(-127, moveX) / 127, moveZ: Math.max(-127, moveZ) / 127,
      ...(mode ? { aim: readAim(mode) } : {}),
    });
  }
  reader.finish();
  return { seq, commands };
}
