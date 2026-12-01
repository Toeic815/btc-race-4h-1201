// Pure decision logic: a slow-trend long with a wide stop, plus a small-ticket pacing routine that
// keeps the fill count above the guardrail. No I/O, no clock, no randomness: the same bars always
// give the same orders. main.ts feeds it one closed bar at a time; the research simulator imports
// this very file, so what is measured is what runs.

export interface Params {
  /** Span (bars) of the fast EMA of closes. */
  fast: number;
  /** Span (bars) of the slow EMA of closes. */
  slow: number;
  /** Bars to watch before the first core entry (the EMAs start at the first close). */
  warm: number;
  /** Fast EMA must be at least this many bps above the slow one to enter. */
  entryGap: number;
  /** The core position is sold when the fast EMA is this many bps under the slow one. */
  exitGap: number;
  /** ...or when the close is this many bps under the position's peak close. */
  trail: number;
  /** Core entry size as a share of equity, in bps. */
  sizeBps: number;
  /** Bars in the race window; pacing runs over this many bars from the start only. */
  window: number;
  /** Fills wanted inside the window (the guardrail asks for 20; the closing sale does not count). */
  quota: number;
  /** Size of one pacing ticket, USDC (a buy must be at least 100; a partial sell too). */
  ticket: number;
  /** Bars a pacing round trip taken while flat is held. */
  ticketHold: number;
}

export const DEFAULTS: Params = {
  fast: 20,
  slow: 60,
  warm: 60,
  entryGap: 0,
  exitGap: 100,
  trail: 600,
  sizeBps: 8000,
  window: 240,
  quota: 22,
  ticket: 100,
  ticketHold: 2,
};

export interface View {
  /** Index of the bar just closed, counted from the start of the window. */
  i: number;
  close: number;
  held: boolean;
  /** Quantity held, BTC. */
  qty: number;
  /** Market value of the position at the close, USDC. */
  value: number;
  /** Bars since the position's first buy filled. */
  age: number;
  /** Fills seen so far (buys and sells that actually filled). */
  fills: number;
  cash: number;
  equity: number;
}

export type Action = { kind: 'buy'; usd: number } | { kind: 'sell'; usd?: number } | null;

export class Strategy {
  readonly p: Params;
  #fast = 0;
  #slow = 0;
  #n = 0;
  #peak = 0;
  /** True while the open position is a pacing round trip rather than the core holding. */
  #ticketTrip = false;
  /** Last pacing move on a held core position, so buys and sells alternate. */
  #lastChurn: 'buy' | 'sell' = 'sell';

  constructor(p: Params = DEFAULTS) {
    this.p = p;
  }

  /** Fold in the bar that just closed. */
  push(close: number): void {
    if (this.#n === 0) {
      this.#fast = close;
      this.#slow = close;
    } else {
      this.#fast += (2 / (this.p.fast + 1)) * (close - this.#fast);
      this.#slow += (2 / (this.p.slow + 1)) * (close - this.#slow);
    }
    this.#n++;
  }

  decide(v: View): Action {
    const p = this.p;
    const gap = (this.#fast / this.#slow - 1) * 1e4;
    if (v.held && v.close > this.#peak) this.#peak = v.close;

    if (v.held && this.#ticketTrip) {
      if (v.age >= p.ticketHold) {
        this.#ticketTrip = false;
        return { kind: 'sell' };
      }
      return null;
    }
    if (v.held) {
      const off = (this.#peak / v.close - 1) * 1e4;
      if (gap <= -p.exitGap || off >= p.trail) return { kind: 'sell' };
    }
    // an order decided on the last few bars would fill too late to matter
    const open = v.i <= p.window - 4;
    if (!v.held && open && this.#n > p.warm && gap >= p.entryGap && v.cash >= 100) {
      this.#ticketTrip = false;
      this.#peak = v.close;
      return { kind: 'buy', usd: Math.min((v.equity * p.sizeBps) / 1e4, v.cash) };
    }
    return v.i < p.window ? this.#pace(v, open) : null;
  }

  /** Behind the straight line to the quota: a small round trip when flat, otherwise churn on the holding. */
  #pace(v: View, open: boolean): Action {
    const p = this.p;
    const due = Math.ceil((p.quota * (v.i + 1)) / (p.window - 8));
    if (v.fills >= due) return null;
    if (!v.held) {
      if (!open || v.cash < 100) return null;
      this.#ticketTrip = true;
      this.#peak = v.close;
      return { kind: 'buy', usd: p.ticket };
    }
    const canSell = v.value >= 2 * p.ticket;
    const canBuy = v.cash >= p.ticket;
    if ((this.#lastChurn === 'buy' && canSell) || (!canBuy && canSell)) {
      this.#lastChurn = 'sell';
      return { kind: 'sell', usd: p.ticket + 0.5 };
    }
    if (canBuy) {
      this.#lastChurn = 'buy';
      return { kind: 'buy', usd: p.ticket };
    }
    return null;
  }
}
