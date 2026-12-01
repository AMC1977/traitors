/**
 * Latest tap wins (player actions). Every action carries a strictly increasing
 * `seq`; per input slot at most one request is in flight, and while it is, only
 * the newest choice is kept and sent when the current request returns.
 */
import type { PlayerAction } from '@/lib/types';

/** The input slot an action fills: a later action for the same slot replaces an earlier one. */
export function slotKey(a: PlayerAction): string {
  switch (a.type) {
    case 'answer':
      return `answer:${a.questionIndex}`;
    case 'vote':
      return `vote:${a.table}:${a.stage}`;
    default:
      return a.type;
  }
}

type Sender = (action: PlayerAction & { seq: number }) => Promise<boolean>;

interface Slot {
  inFlight: boolean;
  pending: PlayerAction | null;
  waiters: ((ok: boolean) => void)[];
}

export class ActionQueue {
  private slots = new Map<string, Slot>();

  constructor(
    private readonly send: Sender,
    private readonly nextSeq: () => number,
  ) {}

  /** Resolves once the slot has drained, with the result of the last request sent for it. */
  submit(action: PlayerAction): Promise<boolean> {
    const key = slotKey(action);
    let slot = this.slots.get(key);
    if (!slot) {
      slot = { inFlight: false, pending: null, waiters: [] };
      this.slots.set(key, slot);
    }
    const s = slot;
    const done = new Promise<boolean>((resolve) => s.waiters.push(resolve));
    if (s.inFlight) s.pending = action;
    else void this.run(key, s, action);
    return done;
  }

  private async run(key: string, slot: Slot, action: PlayerAction): Promise<void> {
    slot.inFlight = true;
    let ok = false;
    try {
      ok = await this.send({ ...action, seq: this.nextSeq() });
    } catch {
      ok = false;
    }
    const next = slot.pending;
    slot.pending = null;
    if (next) {
      void this.run(key, slot, next);
      return;
    }
    slot.inFlight = false;
    const waiters = slot.waiters;
    slot.waiters = [];
    this.slots.delete(key);
    for (const w of waiters) w(ok);
  }
}
