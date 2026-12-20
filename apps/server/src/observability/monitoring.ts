import type { ErrorCode } from '@spf/protocol';
import type { ServerResponse } from 'node:http';
import type { LobbyResult } from '../lobby';
import type { Metrics } from './metrics';

export const operations = [
  'create',
  'join',
  'reconnect',
  'start',
  'drop',
  'leave',
  'dispose',
  'message',
  'input',
  'step',
  'matchmake',
  'idle',
] as const;
export type Operation = (typeof operations)[number];
export type Action = 'create' | 'join' | 'reconnect' | 'start';
export type Outcome = 'success' | 'error' | ErrorCode;
export type Lifecycle =
  'room.disposed' | 'connection.dropped' | 'connection.expired' | 'connection.left' | 'match.completed' | 'match.abandoned';
export const methods = ['create', 'join', 'joinById', 'joinOrCreate', 'reconnect'] as const;
type Method = (typeof methods)[number];

export interface Diagnostics {
  begin(action: Action): (outcome: Outcome) => void;
  request(method: Method): (status: number) => void;
  admission(limited: number, busy: number, openSockets: number): void;
  event(name: Lifecycle): void;
  error(operation: Operation): void;
  shutdown(): Promise<void>;
}

export function warnOncePerMinute(message: string) {
  let next = 0;
  return () => {
    const now = performance.now();
    if (now < next) return;
    next = now + 60_000;
    console.warn(message);
  };
}

/** Only fixed operations and outcomes cross this boundary. Never pass an exception, request body or client options. */
export class Monitoring {
  constructor(
    readonly metrics?: Metrics,
    readonly diagnostics?: Diagnostics,
  ) {}

  /** Matchmaking can fail before the WebSocket and onJoin. Never forward a raw URL or headers to the SDK. */
  matchmaking(url: string | undefined, response: ServerResponse): void {
    if (!this.metrics && !this.diagnostics) return;
    const segment = /^\/matchmake\/(\w+)\/[^/?]+(?:\?.*)?$/.exec(url ?? '')?.[1];
    const operation = methods.find((method) => method === segment);
    if (!operation) return;
    const finish = this.diagnostics?.request(operation);
    const end = () => {
      response.off('close', end);
      response.off('finish', end);
      const status = response.writableFinished ? response.statusCode : 0;
      const outcome = !status ? 'aborted' : status >= 400 ? 'failed' : 'success';
      this.metrics?.matchmaking.inc({ operation, outcome });
      finish?.(status);
    };
    response.once('finish', end);
    response.once('close', end);
  }

  action<T extends LobbyResult | void>(operation: Action, run: () => T): T {
    const finish = this.diagnostics?.begin(operation);
    const attempts = operation === 'join' ? this.metrics?.joins : operation === 'create' ? this.metrics?.creates : undefined;
    let result: T;
    try {
      result = run();
    } catch (error) {
      this.metrics?.errors.inc({ operation });
      attempts?.inc({ outcome: 'error' });
      finish?.('error');
      throw error;
    }
    const outcome = result && !result.ok ? result.code : 'success';
    attempts?.inc({ outcome });
    finish?.(outcome);
    return result;
  }

  guard<T>(operation: Operation, run: () => T): T {
    try {
      return run();
    } catch (error) {
      this.failure(operation);
      throw error;
    }
  }

  failure(operation: Operation) {
    this.metrics?.errors.inc({ operation });
    this.diagnostics?.error(operation);
  }
}
