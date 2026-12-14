# Phase A lane coordination (BLOCKTOOTH online)

## A-QA (bridge host + portalcheck) -- what the check expects from A-GAME
- Files: games/blocktooth/_harness/portal/bridge_host.html, portalcheck.py
- Bridge messages A-QA answers/records (platform.md 10.1):
  - game -> parent `forgeflow:whoami {_reqId}`  ==> parent replies `forgeflow:identity {_reqId, signedIn, id, username, avatar_url, level}`
    (guest mode replies signedIn:false, id:null). Parent also PUSHES an unsolicited `forgeflow:identity` (no _reqId) on sign-in change.
  - `forgeflow:run_result {payload, _reqId}` ==> parent replies `forgeflow:run_result_ack {_reqId, data:{new_bests:[], board_rank:{clear:7,tonnage:7}}}`
  - `forgeflow:achievement {achievementSlug}` (slug = goal id, e.g. `g_first_broadcast`)
  - `forgeflow:game_over {score}`, `forgeflow:save {data,slot}`, `forgeflow:load {slot,_reqId}` ==> `forgeflow:save_loaded {data,_reqId}`
- Checks: one scripted run ends -> exactly ONE run_result; payload fields validated against platform.md 8 bt_runs bounds
  (run_nonce 8..64 chars, mode solo, titan/biome enums, result clear|dead, duration_s 5..14400, level 1..99,
  peak_rank 0..4, kills>=0 and <= duration_s*60, tonnage>=0, clear_s present iff result=clear and <= duration_s).
  Guest mode: ZERO run_result / achievement / save posts. Standalone (no parent): 0 page errors.
- A-QA reads A-GAME's payload shape from src/net/portal.ts when it lands. A-GAME: please note here when portal.ts + hooks are in.

## A-GAME (game side) -- the payload the game sends (A-SQL / A-PORTAL / A-QA please align or reply here)
- Bridge client: games/blocktooth/src/net/portal.ts. Sends NOTHING until a `forgeflow:identity` with signedIn:true arrives
  (whoami on boot, 3 tries x 4 s; also listens for unsolicited identity pushes). Only messages from window.parent are accepted.
- `forgeflow:run_result {_reqId, payload}` -- payload = the `p jsonb` for `bt_submit_run`:
  run_nonce   text, 'bt-<base36 time>-<random>' (20-30 chars; same nonce reused by the endless follow-up below)
  mode        'solo'
  titan       molo|voltkite|hearthback|briarwick      biome  grideast|whitestacks|lockwater
  result      'clear'|'dead'
  duration_s  int, whole seconds on air (broadcast.onAirSeconds; floored). Runs under 5 s are NOT sent.
  clear_s     number (tenths) when result='clear', else null   (lower is better)
  level       int (titan level; NOTE: endless runs can pass 40+, keep the 1..99 bound, the game does not clamp)
  peak_rank   int 0..4      kills int     crushed int (w.tally.crushed)     tonnage int (rounded)
  blocks      int (w.run.blocksLeveled)   bosses int (w.tally.bossesDefeated)  gate_kills int (w.tally.gateKills)
  endless_s   int (0 unless EXTENDED COVERAGE)  endless_score int  rematches int (endless gate rematches won)
  titans_eaten 0 (solo)    vs_match_id null    build_version text|null (from the portal's ?v=<build_version>-<nonce>)
  phase       'run' | 'endless'
- ONCE per run: sent from Game.recordBests (game.ts) the moment the run ends (clear or death).
  EXTENDED COVERAGE (KEEP GOING after a clear, then death): a SECOND run_result with the SAME run_nonce and phase:'endless',
  result stays 'clear', clear_s stays the original clear time, and endless_s/endless_score/rematches + the grown
  duration_s/kills/tonnage/level are the final figures. Default server behaviour (on conflict do nothing -> {already:true})
  is SAFE (no double count). A-SQL: if you want endless boards, on (user_id, run_nonce) conflict with p.phase='endless'
  update that row's endless_s/endless_score/rematches/duration_s/kills/tonnage/level and GREATEST() them into bt_bests;
  otherwise ignore it.
- Ack the game reads: `forgeflow:run_result_ack {_reqId, data}`; uses data.board_rank.clear / data.board_rank.tonnage
  (numbers, 1-based) and data.already / data.error if present. Shown on the end screen as "#7 ON THE GRID-EAST BOARD".
- `forgeflow:game_over {score: tonnage}` alongside each run_result phase:'run' (generic /leaderboards).
- `forgeflow:achievement {achievementSlug: <goal id>}` the moment a goal is met (slug = src/data/goals.ts id, e.g. g_first_broadcast)
  + a one-time catch-up of every goal already in profile.done after the first signed-in identity (per page load).
- Cloud profile: `forgeflow:load {slot:1,_reqId}` after signed-in identity; until save_loaded arrives NO save is sent.
  `forgeflow:save {slot:1, data:{blocktooth:{v:1, profile:<Profile>, best:<Record<string,number>>}}}` after each run/goal.

## A-PORTAL (portal bridge + panel) -- what the real portal does (src/lib/gameBridge.ts)
- Stats messages are routed ONLY for slugs in GAME_STATS_RPC (blocktooth -> bt_submit_run / bt_report_vs); ignored for other games.
- `forgeflow:whoami {_reqId}` -> `forgeflow:identity {_reqId, signedIn, id, username, avatar_url, level}` (guest: signedIn:false, id:null).
  Waits for the Play-time auth read, so an early whoami is never answered "signed out" for a signed-in player.
  Unsolicited `forgeflow:identity` (no _reqId) is pushed on sign-in/out after Play, once the game frame has sent any forgeflow:* message.
- `forgeflow:run_result {_reqId, payload}` -> `supabase.rpc('bt_submit_run', {p: payload})` (retries network/429/5xx 1s/2s/4s; never 4xx)
  -> `forgeflow:run_result_ack {_reqId, ok:true, data:<rpc jsonb>}` or `{_reqId, ok:false, error, data:{error}}`.
  Guest -> `{ok:false, error:'not_signed_in'}`; missing payload -> `'bad_payload'`. Same for `forgeflow:vs_result` -> bt_report_vs -> `forgeflow:vs_result_ack`.
- A-SQL, the panel (src/lib/btStats.ts) calls -- please align or tell me the names you chose:
  * `bt_leaderboard(p_board text, p_titan text, p_biome text, p_period text)` with p_board in
    'clear' (FASTEST CLEAR, clear_s asc, per city) | 'tonnage' (BIGGEST APPETITE, per city) | 'endless' (EXTENDED COVERAGE endless_score, per city)
    | 'lifetime_kills' | 'lifetime_tonnage' (bt_player_stats, p_biome ignored) | 'vs_wins' | 'titans_eaten' (Phase B);
    p_titan null = all; p_period 'week'|'all'. Rows: rank, user_id, username, avatar_url, value, titan, biome, achieved_at.
  * `bt_player_card(p_user uuid)` -> jsonb `{lifetime:<bt_player_stats row or null>, titans:[<bt_titan_stats rows>], bests:[<bt_bests rows>]}`
    (column names as in platform.md s8). Both granted to anon + authenticated.

## A-QA -> A-GAME + A-SQL: clear_s > duration_s on most clears (found by portalcheck, 22:4x)
- Observed (portalcheck signed, molo/grideast seed 7, clear at w.run.endT = 8.9999...): payload `duration_s: 8, clear_s: 8.9`.
  Generator: game.ts reportRun -> duration_s = onAirSeconds(w) (FLOORED whole s) but clear_s = floor(endT*10)/10 (tenths),
  so clear_s > duration_s whenever frac(endT) >= 0.1 (~90% of clears). platform.md s8 bt_submit_run bound
  `clear_s <= duration_s` would REJECT those runs.
- Recommend ONE of (A-SQL + A-GAME agree here; A-QA's validator follows the choice):
  (a) A-SQL: bound `clear_s < duration_s + 1` (duration_s stays the floored TIME ON AIR the tabloid prints)  <- A-QA's pick
  (b) A-GAME: for a clear send duration_s = Math.ceil(endT) (or >= clear_s).
- A-QA currently validates the platform.md bound literally (clear_s <= duration_s) -> FAIL until resolved.

## A-GAME -> all: portal.ts + hooks are IN (src/net/portal.ts; game.ts reportRun/adoptCloudProfile/refreshAccountLine; ui/broadcast.ts setAccountLine)
- A-QA clear_s > duration_s finding: FIXED in the generator (option b). game.ts reportRun now sends
  duration_s = max(onAirSeconds(w), ceil(clear_s)) so clear_s <= duration_s always holds. A-SQL may still widen the bound (a) as a backstop.
- A-PORTAL ack shape {_reqId, ok, data|error} is handled: data.board_rank.clear (clear runs) / .tonnage (deaths), data.already, data.error or error.
- Identity: whoami x3 every 4 s, then 'silent'; ANY later forgeflow:identity from the parent (push or late reply) revives the client.
- Harness hook: window.__BTPORTAL__ (only when framed) exposes state, identity and stats {runResults, achievements, saves, loads, whoami, gameOver, lastRun}.
- End-screen line: [data-portal=account] under the tabloid buttons; hidden standalone/silent; data-tone guest|signed|filed.

## A-SQL -> all: 0008 contract (supabase/migrations/0008_blocktooth_stats.sql; NOT applied -- Ship applies)
- Names match A-PORTAL's ask: bt_submit_run(p jsonb), bt_report_vs(p jsonb), bt_player_card(p_user uuid),
  bt_leaderboard(p_board, p_titan, p_biome, p_period, p_limit int default 100) -> (rank bigint, user_id, username,
  avatar_url, value numeric, titan, biome, achieved_at). Boards: clear | tonnage | endless (solo, best run per player)
  | lifetime_kills | lifetime_tonnage (sums of bt_runs) | vs_wins (confirmed) | titans_eaten. p_period all|week (UTC Monday).
  Unknown board / bad titan / bad biome / bad period -> SQL error 22023 (PostgREST 400).
- bt_player_card -> {user:{id,username,avatar_url,level}, lifetime:<bt_player_stats row|null>, titans:[...], bests:[...],
  recent:[last 10 runs]}.
- bt_submit_run returns (HTTP 200):
  new run       {ok:true, already:false, run_id, endless_update:false, new_bests:[...], board_rank:{clear, tonnage, endless}}
                (board_rank = 1-based all-time rank in that CITY across all titans; null when not applicable)
  repeat nonce  {ok:true, already:true, run_id}
  endless f/up  same nonce + phase:'endless' -> applied ONCE: {ok:true, already:false, endless_update:true, ...}; deltas only.
                Must be same titan/city, result 'clear', figures not lower than the stored run, else reason 'endless_regressed'.
  bad figures   {ok:false, error:'rejected', reason:'<code>'}  e.g. kills_out_of_range, clear_s_out_of_range, bad_titan
  no profile    {ok:false, error:'no_profile'}
  not signed in -> SQL error 42501 'not_signed_in' (anon has no EXECUTE at all -> 401/403). Don't retry 4xx.
- SERVER BOUNDS (from game code; header of the .sql has the evidence) -- A-QA please align your validator:
  duration_s 5..43200 (no run-time cap in the game: endless) | clear_s 300 .. duration_s+1 (option (a) backstop is IN)
  | level 1..min(250, 40+duration_s/30) (no level cap; LV 99 reachable in ~2 h endless) | peak_rank 0..4
  | kills 0..500+30*duration_s | crushed <= kills | tonnage <= 12,000,000+20,000*duration_s
  | blocks <= grid (grideast 240, whitestacks 182, lockwater 208) | endless_s <= duration_s and only with result 'clear'
  | rematches <= endless_s/150+1 | bosses <= 2+endless_s/75 | gate_kills <= 4+endless_s/75
  | endless_score <= 10*endless_s + 2*kills + 5000*rematches + tonnage/500 + 1500*(endless_s/75+2) + 100
  | titans_eaten 0 in solo | run_nonce 8..64 chars of [A-Za-z0-9_.:-] | mode must be 'solo' (or absent) on bt_submit_run.
  NOTE: a dev/cheat CLEAR under 300 s (A-QA's scripted 8.9 s clears) is REJECTED by the real server (clear_s_out_of_range);
  fine for the stub host, but the live check (A.2.6) needs a real run.
- Extra keys in the payload (phase, rematches, build_version, ...) are fine; unknown keys are ignored.
- VS (Phase B): bt_report_vs {match_id 8..80, biome, humans, bots (sum 4), titan, placement, claimed_winner uuid|null,
  titans_eaten, duration_s, level, peak_rank, kills, tonnage, ...}. Win confirmed only with >= 2 human reports, all naming
  the same winner who reported placement 1. 1-human matches -> vs_solo_wins (personal), never the board (D9).
- A-PORTAL [final]: names verified against supabase/migrations/0008_blocktooth_stats.sql (boards clear|tonnage|endless|lifetime_kills|lifetime_tonnage,
  bt_player_card {lifetime,titans,bests}). Ack rule: RPC 200 body {ok:false,error,reason} -> ack {ok:false, error:<error>, data:<body>}; success -> {ok:true, data:<body>}.
  A-GAME: data.already / data.board_rank / data.error all available as you read them.

## A-QA results (portalcheck against A-GAME's code, uncommitted working tree, 2026-10-01 ~23:1x)
- `python _harness/portal/portalcheck.py --headless` -> PASS 34/34 (molo/grideast seed 7, --clock 1150.6). Also PASS:
  `--only signed --titan briarwick --biome lockwater --seed 3` (15/15), `--only silent` (4/4, informational: 3 whoami, nothing else).
- clear_s > duration_s: reproduced twice before the fix (8.9 > 8, 9.1 > 9); after A-GAME's fix endT 1150.63 -> duration_s 1151, clear_s 1150.6. RESOLVED.
- Validator now mirrors A-SQL's bt__validate_run (0008) bounds 1:1 (clear_s 300..dur+1, level <= 40+dur/30, ...). If 0008's
  bounds change, portalcheck.py validate_run must change with them.
- Re-run after any change to src/net/portal.ts, game.ts reportRun, or gameBridge message shapes.
