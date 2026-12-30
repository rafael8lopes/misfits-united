import { NEUTRAL_COMMAND, type PlayerCommand } from '@spf/sim';
import { describe, expect, it } from 'vitest';
import { InputQueue } from './input-queue';

const press = (n: number): PlayerCommand => ({ ...NEUTRAL_COMMAND, moveX: n / 100 });
const packet = (seq: number, ...numbers: number[]) => ({ seq, commands: numbers.map(press) });
const drain = (queue: InputQueue, ticks: number): number[] => Array.from({ length: ticks }, () => Math.round(queue.next().moveX * 100));

describe('InputQueue', () => {
  it('starts only after it has buffered a few commands, and holds the neutral command until then', () => {
    const queue = new InputQueue(2);
    queue.push(packet(1, 1));
    queue.push(packet(2, 2));
    expect(drain(queue, 1)).toEqual([0]);
    queue.push(packet(3, 3));
    expect(drain(queue, 3)).toEqual([1, 2, 3]);
  });

  it('puts commands in order and ignores duplicates and old repeats', () => {
    const queue = new InputQueue(1);
    queue.push(packet(1, 1));
    queue.push(packet(3, 2, 3));
    queue.push(packet(2, 1, 2));
    queue.push(packet(3, 2, 3));
    expect(drain(queue, 3)).toEqual([1, 2, 3]);
  });

  it('recovers a lost packet from the repeats in the next one', () => {
    const queue = new InputQueue(1);
    queue.push(packet(1, 1));
    queue.push(packet(3, 1, 2, 3));
    expect(drain(queue, 3)).toEqual([1, 2, 3]);
  });

  it('skips a command that is gone for good instead of waiting for it', () => {
    const queue = new InputQueue(1);
    queue.push(packet(1, 1));
    queue.push(packet(4, 4));
    expect(drain(queue, 2)).toEqual([1, 4]);
  });

  it('repeats the last command when it runs dry, then buffers again', () => {
    const queue = new InputQueue(1);
    queue.push(packet(1, 7, 8));
    expect(drain(queue, 3)).toEqual([7, 8, 8]);
    queue.push(packet(3, 9));
    expect(drain(queue, 1)).toEqual([8]);
    queue.push(packet(4, 10));
    expect(drain(queue, 2)).toEqual([9, 10]);
  });

  it('returns to two ticks of reserve after a six-packet stall without acknowledging synthetic repeats', () => {
    const queue = new InputQueue();
    for (let seq = 1; seq <= 8; seq++) {
      queue.push(packet(seq, 100));
      queue.next();
    }
    expect(queue.selectedSeq).toBe(6);
    expect(drain(queue, 6)).toEqual([100, 100, 100, 100, 100, 100]);
    expect(queue.selectedSeq).toBeNull();
    for (let seq = 9; seq <= 14; seq++) queue.push(packet(seq, 100));
    for (let seq = 15; seq <= 22; seq++) {
      queue.push(packet(seq, 100));
      expect(queue.next().moveX).toBe(1);
      expect(queue.selectedSeq).toBeLessThanOrEqual(seq - 2);
    }
    expect(queue.selectedSeq).toBe(20);
    expect(queue.gaps).toBe(0);
  });

  it('keeps reversals, sprint, taps, charge and release during catch-up', () => {
    const queue = new InputQueue();
    const turn: PlayerCommand = { ...press(0), shoot: true, aim: { turn: 1, advance: false } };
    const commands = [press(100), press(-100), { ...press(-100), sprint: true }, press(0), turn, turn, press(0), { ...press(0), pass: true }];
    queue.push({ seq: commands.length, commands });
    expect(commands.map(() => queue.next())).toEqual(commands);
    expect(queue.selectedSeq).toBe(8);
  });

  it('drops the oldest commands when a client runs ahead', () => {
    const queue = new InputQueue(1);
    queue.push({ seq: 20, commands: Array.from({ length: 8 }, (_, i) => press(i + 13)) });
    queue.push({ seq: 28, commands: Array.from({ length: 8 }, (_, i) => press(i + 21)) });
    expect(drain(queue, 1)).toEqual([21]);
    expect(queue.selectedSeq).toBe(21);
    expect(queue.gaps).toBe(1);
  });
});
