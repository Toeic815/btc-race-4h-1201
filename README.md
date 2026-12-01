# btc-race-4h-20261201-1000 entry: slow EMA trend long with pacing tickets

[![make.fun · btc-race-4h-20261201-1000](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/Toeic815/btc-race-4h-1201/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/Toeic815/btc-race-4h-1201/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)

Competition page: <https://make.fun/bounty/btc-race-4h-20261201-1000>

This is a trading bot for the make.fun competition **btc-race-4h-20261201-1000** (the 4-hour BTC scalping race). It reads the 1-minute bars of cbBTC, trades **long only**, and holds **at most one position**. It is fully deterministic: it uses no wall clock and no randomness, so the same bars always produce the same orders.

## Layout

- `strategy.ts`: pure decision logic. No I/O, no clock, no randomness.
- `main.ts`: entrypoint. It speaks the bars-replay protocol through the vendored SDK shim and feeds each closed CBBTC bar to the strategy.
- `vendor/makefun-bars.ts`: vendored SDK shim.

## Strategy

**EMA trend entry.** After watching 60 bars, if the EMA20 of closes is at or above the EMA60, the bot buys 80% of equity.

**Exit.** The whole position is sold when the EMA20 falls 100 bps below the EMA60, or when the close falls 600 bps from the position's peak close, whichever comes first.

**Pacing.** The race guardrails ask for at least 20 fills and for every buy to be at least $100. During the first 240 bars only, the bot aims for 22 fills along a straight line. When flat it makes a $100 round trip held for 2 bars. When holding the core position it alternates $100 partial sells and buys. The closing sale does not count as a fill, so the target leaves some slack.

## Local dev results

Run with `grade-local` on the dev window:

| Metric | Value |
|---|---|
| Net PnL | +13.27 USDC |
| Net PnL with fees doubled | +11.74 USDC |
| Fills | 23 (none rejected, every buy at least $100) |
| Max drawdown | 2.68% |
| Determinism | `action_log_sha256` identical across repeated runs |

## Caveat

There is almost no edge here. The dev profit comes from holding one uptrend (the dev day rose about 2.9%), not from trading skill. Simulating independent 4-hour blocks gives results from about -11 to +7 USDC, with a slightly negative mean. The rank will mostly follow the market direction, and the cost of the pacing tickets (about $1.6) is paid for sure. The official `grade-local` was run on the full dev window, not on a 240-bar window, so the guardrail check on the race window itself comes from simulation only.

## License

MIT. See [LICENSE](LICENSE).
