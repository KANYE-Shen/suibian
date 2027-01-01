# 随便 Lab (`suibian.fun`) Engineering Rules

Read [`PROGRESS.md`](PROGRESS.md) and [`DEPLOY.md`](DEPLOY.md) before changing runtime behavior. Run `npm run verify` before every commit or push.

## Scope & Visual Baseline (`别的保留`)

- Preserve the v2.6.2 neumorphic visual baseline: `#e0e5ec` mist surface palette, centered `1080px` desktop container, elastic entrance choreography, trail-dot cursor, and original task artworks. Do not replace global CSS tokens, layout alignment, or illustrations unless explicitly requested.
- Keep admin login and demo/sandbox switches behind the discreet footer shield entry. Unauthenticated visitors must receive **zero** `401` responses on initial load.
- Separate UI layout edits, scoring/report logic changes, and deployment/routing configuration changes into distinct commits so any regression can be reverted atomically.
- Keep monoliths from absorbing new subsystems (`src/v3.css` ≤ 3,150 lines, `server/v3Server.mjs` ≤ 1,250 lines, `src/V3App.tsx` ≤ 1,020 lines). Place new features in focused modules under `src/` or `server/`.

## Brand, Personal-ICP & Privacy Redlines

- The sole user-facing brand is **「随便 Lab」** (`suibian.fun`). Do not reintroduce the legacy name `一刻专注` or medical/clinical claims (e.g., diagnosing, treating, or curing `ADHD` or brain disorders).
- Keep `BETA_FREE=true` behavior clean for personal ICP filing: hide pricing/payment triggers in the UI and block order creation endpoints when free beta mode is active.
- Never write API keys, Clash subscription URLs, proxy credentials, or node addresses into tracked code, `.env.example`, client bundles, or logs (`server/logger.mjs` redaction is mandatory). Server Clash config lives outside Git with `0600` permissions and `127.0.0.1` binding only.

## Dual-Model Router & Real-Boundary Contracts

- **Proxy isolation**: Only primary OpenAI requests (`gpt-6.3-astra`) route through the per-request loopback tunnel [`server/proxyFetch.mjs`](server/proxyFetch.mjs) (`127.0.0.1` / `localhost` / `[::1]`, zero local DNS lookup for `api.openai.com`, zero process-global `HTTPS_PROXY`). Fallback Qwen requests (`qwen-flash` via DashScope) always connect **directly**.
- **Timeout budget**: Real `gpt-6.3-astra` multi-dimensional weekly reports take ~30–32 s over proxy; keep default `OPENAI_TIMEOUT_MS >= 35000` so valid primary calls do not abort, waste tokens, and trip the circuit breaker.
- **Schema resilience & non-punitive fallback**: Normalize nested/fenced LLM JSON into top-level strings and validate against compliance redlines. When OpenAI fails or times out, fall back seamlessly to direct Qwen (or local grounded rules report) **without** deducting the user's daily primary OpenAI quota.

## Tracked Artifacts, Git Identity & Verification

- `npm run build` compiles **both** [`server/v3Rules.mjs`](server/v3Rules.mjs) (from `src/` via [`scripts/build-v3-rules.mjs`](scripts/build-v3-rules.mjs)) and [`index.html`](index.html). Never hand-edit either generated file; commit both alongside their source edits.
- Commit with `Kanye Shen <189834982+KANYE-Shen@users.noreply.github.com>` (never the global school email).
- Required verification before claiming completion:
  1. `npm run verify` (`tsc --noEmit` + full build + artifact cleanliness check + redline/timeout audit + `node --test`).
  2. For any UI/CSS/interaction change: run `npm run test:browser` or verify live rendering at desktop (`1280px`) and mobile WeChat (`390px`) viewports with zero page/console errors.
  3. When publishing to `main`, `gh-pages`, or `KANYE-Shen/suibian-demo`, record the synced commit hash explicitly so preview and main branches do not silently diverge.
