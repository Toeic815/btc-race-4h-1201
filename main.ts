// Entrypoint: speaks agent-fun/bars-replay/v1 through the vendored SDK shim and hands every closed
// CBBTC bar to the pure Strategy in strategy.ts. Prices are floats here only for decisions; every
// order amount is rebuilt as an integer, so the same bars always give the same orders.

import { runBars, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';
import { Strategy } from './strategy.ts';

const SYMBOL = 'CBBTC';
/** Wide caps: the strategy sizes by price and depth already; a refused fill would only desync it. */
const BUY_SLIPPAGE_BPS = 300;
const SELL_SLIPPAGE_BPS = 1000;

const strategy = new Strategy();
let fills = 0;
/** Seq of the batch on which the holding first showed up (its buy filled at that bar's open). */
let heldSince = -1;

await runBars({
  onBatch(state, batch) {
    const sym = state.symbols.get(SYMBOL);
    if (sym === undefined) return [];
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return [];
    const px = Number(bar.c) / 10 ** sym.price_scale;
    strategy.push(px);

    for (const f of batch.fills) if (f.status === 'filled' && !f.client_id.startsWith('_')) fills++;
    const pos = state.positions.get(SYMBOL);
    if (pos === undefined || pos.qty === 0n) heldSince = -1;
    else if (heldSince < 0) heldSince = batch.seq;
    // While warming up every order would be rejected: only watch.
    if (state.warmingUp) return [];

    const qty = pos === undefined ? 0 : Number(pos.qty) / 10 ** sym.qty_scale;
    const quoteScale = 10 ** state.hello.capital.quote_scale;
    const act = strategy.decide({
      i: batch.seq - state.warmupBars,
      close: px,
      held: qty > 0,
      qty,
      value: qty * px,
      age: heldSince < 0 ? 0 : batch.seq - heldSince,
      fills,
      cash: Number(state.cash) / quoteScale,
      equity: Number(state.equity) / quoteScale,
    });
    if (act === null) return [];

    if (act.kind === 'buy') {
      const spend = BigInt(Math.floor(act.usd * quoteScale));
      const units = spend < state.cash ? spend : state.cash;
      const order: BuyInput = { side: 'buy', symbol: SYMBOL, notional_quote_units: units, max_slippage_bps: BUY_SLIPPAGE_BPS };
      return [order];
    }
    if (pos === undefined || pos.qty === 0n) return [];
    let sellQty = pos.qty;
    if (act.usd !== undefined) {
      const part = BigInt(Math.floor((act.usd / px) * 10 ** sym.qty_scale));
      if (part < pos.qty) sellQty = part;
    }
    const order: SellInput = { side: 'sell', symbol: SYMBOL, qty: sellQty, max_slippage_bps: SELL_SLIPPAGE_BPS };
    return [order];
  },
});
