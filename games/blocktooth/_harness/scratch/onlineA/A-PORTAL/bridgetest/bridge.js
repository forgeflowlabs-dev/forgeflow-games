"use strict";
var GB = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // ../../../../../../../src/lib/gameBridge.ts
  var gameBridge_exports = {};
  __export(gameBridge_exports, {
    destroyGameBridge: () => destroyGameBridge,
    initGameBridge: () => initGameBridge
  });

  // ../../../../../../../src/lib/saveMerge.ts
  function mergePreservingKeys(stored, incoming) {
    if (stored === null || stored === void 0) return incoming;
    if (incoming === null || incoming === void 0) return stored;
    const plain = (v) => v && typeof v === "object" && !Array.isArray(v);
    if (!plain(stored) || !plain(incoming)) return incoming;
    const out = { ...stored };
    for (const k of Object.keys(incoming)) {
      out[k] = plain(stored[k]) && plain(incoming[k]) ? mergePreservingKeys(stored[k], incoming[k]) : incoming[k];
    }
    return out;
  }
  var REPLACE_MARKER = "__replace";

  // mock_supabase.ts
  var T = window.__T = window.__T || {};
  T.calls = T.calls || [];
  T.rpcPlan = T.rpcPlan || {};
  T.unsubs = 0;
  function result(table, ops) {
    const sel = ops.find((o) => o.op === "select");
    if (ops.some((o) => o.op === "insert" || o.op === "upsert" || o.op === "update")) return { data: null, error: null };
    if (table === "achievements" && sel && /^id$/.test(sel.args[0])) return { data: { id: 7 }, error: null };
    if (table === "achievements") return { data: { points: 15, tier: "silver" }, error: null };
    if (table === "user_achievements") return { data: null, error: null };
    if (table === "daily_badge") return { data: null, error: null };
    if (table === "game_saves") return { data: { save_data: { keep: 1 } }, error: null };
    return { data: null, error: null };
  }
  function builder(table) {
    const ops = [];
    const b = {};
    for (const m of ["select", "eq", "order", "limit", "single", "maybeSingle", "insert", "upsert", "update"]) {
      b[m] = (...args) => {
        ops.push({ op: m, args });
        if (m === "insert" || m === "upsert" || m === "update") T.calls.push({ table, op: m, row: args[0] });
        return b;
      };
    }
    b.then = (res, rej) => Promise.resolve(result(table, ops)).then(res, rej);
    return b;
  }
  var supabase = {
    auth: {
      getUser: () => new Promise((r) => setTimeout(() => r({ data: { user: T.user || null } }), T.getUserDelay || 0)),
      onAuthStateChange: (cb) => {
        T.authCb = cb;
        setTimeout(() => cb("INITIAL_SESSION", T.user ? { user: T.user } : null), 0);
        return { data: { subscription: { unsubscribe() {
          T.unsubs++;
        } } } };
      }
    },
    from: (table) => builder(table),
    rpc: async (fn, args) => {
      T.calls.push({ rpc: fn, args, t: Date.now() });
      const plan = (T.rpcPlan[fn] || []).shift() || { status: 200, data: { new_bests: ["tonnage"], board_rank: { clear: 3, tonnage: 7 } } };
      return { data: plan.data ?? null, error: plan.error ?? null, status: plan.status };
    }
  };

  // mock_auth.ts
  var T2 = window.__T = window.__T || {};
  T2.calls = T2.calls || [];
  var addXP = async (u, n, why) => {
    T2.calls.push({ fn: "addXP", u, n, why });
  };
  var setOnlineStatus = async (u, on, slug) => {
    T2.calls.push({ fn: "setOnlineStatus", u, on, slug });
  };
  var submitScore = async (u, g, s) => {
    T2.calls.push({ fn: "submitScore", u, g, s });
  };
  var addRecentlyPlayed = (slug) => {
    T2.calls.push({ fn: "addRecentlyPlayed", slug });
  };
  var getProfile = async (u) => ({ id: u, username: "tester_" + u, avatar_url: null, xp: 260 });
  var getLevelFromXP = (xp) => xp >= 250 ? 3 : xp >= 100 ? 2 : 1;

  // ../../../../../../../src/lib/gameBridge.ts
  var GAME_STATS_RPC = {
    blocktooth: { run: "bt_submit_run", vs: "bt_report_vs" }
  };
  var currentUserId = null;
  var currentGameId = null;
  var currentGameSlug = null;
  var playStartTime = null;
  var playTimeInterval = null;
  var userReady = Promise.resolve();
  var authReadDone = false;
  var authSub = null;
  var identityCache = null;
  function initGameBridge(gameSlug, gameId) {
    currentGameSlug = gameSlug;
    currentGameId = gameId;
    playStartTime = Date.now();
    addRecentlyPlayed(gameSlug);
    if (authSub) authSub.unsubscribe();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const nextId = session?.user?.id ?? null;
      setTimeout(() => applyAuthUser(nextId), 0);
    });
    authSub = subscription;
    authReadDone = false;
    userReady = supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) {
        if (currentUserId !== user.id) identityCache = null;
        currentUserId = user.id;
        setOnlineStatus(user.id, true, gameSlug);
        supabase.from("user_game_activity").upsert({
          user_id: currentUserId,
          game_id: currentGameId,
          last_played_at: (/* @__PURE__ */ new Date()).toISOString(),
          total_play_seconds: 0,
          play_count: 1
        }, { onConflict: "user_id,game_id" });
        startActivityTicker();
      } else {
        currentUserId = null;
      }
    }).catch(() => {
    }).finally(() => {
      authReadDone = true;
    });
    window.addEventListener("message", handleGameMessage);
  }
  function applyAuthUser(nextId) {
    if (!authReadDone) return;
    if (nextId === currentUserId) return;
    if (currentGameId == null) return;
    currentUserId = nextId;
    identityCache = null;
    if (nextId) {
      setOnlineStatus(nextId, true, currentGameSlug ?? void 0);
      supabase.from("user_game_activity").upsert({
        user_id: nextId,
        game_id: currentGameId,
        last_played_at: (/* @__PURE__ */ new Date()).toISOString(),
        total_play_seconds: 0,
        play_count: 1
      }, { onConflict: "user_id,game_id" });
      startActivityTicker();
    }
    pushIdentity();
  }
  function startActivityTicker() {
    if (playTimeInterval) clearInterval(playTimeInterval);
    playTimeInterval = setInterval(() => {
      if (currentUserId) {
        supabase.from("user_game_activity").upsert({
          user_id: currentUserId,
          game_id: currentGameId,
          last_played_at: (/* @__PURE__ */ new Date()).toISOString(),
          total_play_seconds: Math.floor((Date.now() - (playStartTime || Date.now())) / 1e3),
          play_count: 1
        }, { onConflict: "user_id,game_id" });
      }
    }, 3e5);
  }
  async function buildIdentity() {
    const uid = currentUserId;
    if (!uid) return { signedIn: false, id: null, username: null, avatar_url: null, level: null };
    if (!identityCache || identityCache.userId !== uid) {
      const p = await getProfile(uid);
      identityCache = {
        userId: uid,
        username: p?.username ?? null,
        avatar_url: p?.avatar_url ?? null,
        level: p ? getLevelFromXP(p.xp || 0) : 1
      };
    }
    if (currentUserId !== uid) return buildIdentity();
    return { signedIn: true, id: uid, username: identityCache.username, avatar_url: identityCache.avatar_url, level: identityCache.level };
  }
  function replyToGame(msg) {
    if (gameFrame?.contentWindow) gameFrame.contentWindow.postMessage(msg, gameFrameOrigin);
  }
  function pushIdentity() {
    if (!gameFrame) return;
    buildIdentity().then((id) => replyToGame({ type: "forgeflow:identity", ...id }));
  }
  async function callStatsRpc(fn, p) {
    const delays = [1e3, 2e3, 4e3];
    for (let attempt = 0; ; attempt++) {
      let status = 0;
      let errMsg = "";
      try {
        const res = await supabase.rpc(fn, { p });
        status = res.status;
        if (!res.error) return { ok: true, data: res.data };
        errMsg = res.error.message || res.error.code || "rpc_error";
      } catch (e) {
        errMsg = String(e?.message || e);
      }
      const transient = status === 0 || status === 429 || status >= 500;
      if (!transient || attempt >= delays.length) return { ok: false, error: errMsg };
      await new Promise((r) => setTimeout(r, delays[attempt]));
    }
  }
  function handleStatsMessage(kind, payload) {
    const ackType = kind === "run" ? "forgeflow:run_result_ack" : "forgeflow:vs_result_ack";
    const rpc = currentGameSlug ? GAME_STATS_RPC[currentGameSlug] : void 0;
    if (!rpc) return;
    const reqId = payload._reqId;
    const body = payload.payload;
    const frame = gameFrame;
    const origin = gameFrameOrigin;
    const ack = (r) => {
      if (frame?.contentWindow) frame.contentWindow.postMessage({ type: ackType, _reqId: reqId, ...r }, origin);
    };
    if (!body || typeof body !== "object") {
      ack({ ok: false, error: "bad_payload", data: { error: "bad_payload" } });
      return;
    }
    userReady.then(() => {
      if (!currentUserId) {
        ack({ ok: false, error: "not_signed_in", data: { error: "not_signed_in" } });
        return;
      }
      callStatsRpc(kind === "run" ? rpc.run : rpc.vs, body).then((r) => {
        if (!r.ok) {
          ack({ ok: false, error: r.error, data: { error: r.error } });
          return;
        }
        const d = r.data;
        if (d && typeof d === "object" && d.ok === false) ack({ ok: false, error: String(d.error || "rejected"), data: d });
        else ack({ ok: true, data: d });
      });
    });
  }
  function destroyGameBridge() {
    window.removeEventListener("message", handleGameMessage);
    if (playTimeInterval) clearInterval(playTimeInterval);
    if (authSub) {
      authSub.unsubscribe();
      authSub = null;
    }
    if (currentUserId) {
      setOnlineStatus(currentUserId, true, null);
    }
    currentGameSlug = null;
    currentGameId = null;
    playStartTime = null;
  }
  var gameFrame = null;
  var gameFrameOrigin = "*";
  function handleGameMessage(event) {
    if (!event.data || typeof event.data !== "object" || !event.data.type) return;
    if (!event.data.type.startsWith("forgeflow:")) return;
    const frames = Array.from(document.querySelectorAll("iframe"));
    const src = frames.find((f) => f.contentWindow === event.source);
    if (!src) return;
    gameFrame = src;
    gameFrameOrigin = event.origin || "*";
    const { type, ...payload } = event.data;
    const numScore = typeof payload.score === "number" && isFinite(payload.score) ? payload.score : null;
    switch (type) {
      case "forgeflow:score":
        if (currentUserId && currentGameId && numScore != null) {
          submitScore(currentUserId, currentGameId, numScore);
        }
        break;
      case "forgeflow:achievement":
        if (currentUserId && payload.achievementId) {
          unlockAchievement(currentUserId, payload.achievementId);
        } else if (currentUserId && payload.achievementSlug && currentGameId) {
          unlockAchievementBySlug(currentUserId, currentGameId, payload.achievementSlug);
        }
        break;
      case "forgeflow:level_complete":
        if (currentUserId && numScore != null) {
          submitScore(currentUserId, currentGameId, numScore);
        }
        break;
      case "forgeflow:game_over":
        if (currentUserId && numScore != null) {
          submitScore(currentUserId, currentGameId, numScore);
        }
        break;
      case "forgeflow:save":
        if (currentUserId && currentGameId && payload.data) {
          saveGameData(currentUserId, currentGameId, payload.data, payload.slot || 1);
        }
        break;
      case "forgeflow:load":
        if (currentUserId && currentGameId) {
          const reqId = payload._reqId;
          loadGameData(currentUserId, currentGameId, payload.slot || 1).then((data) => {
            if (gameFrame?.contentWindow) {
              gameFrame.contentWindow.postMessage({
                type: "forgeflow:save_loaded",
                data,
                _reqId: reqId
              }, gameFrameOrigin);
            }
          });
        }
        break;
      case "forgeflow:whoami": {
        const reqId = payload._reqId;
        const frame = gameFrame;
        const origin = gameFrameOrigin;
        userReady.then(() => buildIdentity()).then((id) => {
          if (frame?.contentWindow) frame.contentWindow.postMessage({ type: "forgeflow:identity", _reqId: reqId, ...id }, origin);
        });
        break;
      }
      case "forgeflow:run_result":
        handleStatsMessage("run", payload);
        break;
      case "forgeflow:vs_result":
        handleStatsMessage("vs", payload);
        break;
    }
  }
  async function unlockAchievementBySlug(userId, gameId, slug) {
    const { data } = await supabase.from("achievements").select("id").eq("game_id", gameId).eq("slug", slug).single();
    if (data?.id) await unlockAchievement(userId, data.id);
  }
  async function unlockAchievement(userId, achievementId) {
    const { data: existing } = await supabase.from("user_achievements").select("id").eq("user_id", userId).eq("achievement_id", achievementId).single();
    if (existing) return;
    const { data: ach } = await supabase.from("achievements").select("points, tier").eq("id", achievementId).single();
    if (!ach) return;
    const today = (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
    const { data: daily } = await supabase.from("daily_badge").select("bonus_multiplier").eq("achievement_id", achievementId).eq("active_date", today).single();
    const multiplier = daily?.bonus_multiplier || 1;
    const xpGain = ach.points * multiplier;
    await supabase.from("user_achievements").insert({
      user_id: userId,
      achievement_id: achievementId
    });
    await addXP(userId, xpGain, `achievement_${achievementId}`);
  }
  async function saveGameData(userId, gameId, data, slot) {
    let next = data;
    if (data && typeof data === "object" && data[REPLACE_MARKER] === true) {
      next = { ...data };
      delete next[REPLACE_MARKER];
    } else {
      const { data: row, error } = await supabase.from("game_saves").select("save_data").eq("user_id", userId).eq("game_id", gameId).eq("slot", slot).maybeSingle();
      if (error) return;
      next = mergePreservingKeys(row?.save_data, data);
    }
    await supabase.from("game_saves").upsert({
      user_id: userId,
      game_id: gameId,
      save_data: next,
      slot,
      updated_at: (/* @__PURE__ */ new Date()).toISOString()
    }, { onConflict: "user_id,game_id,slot" });
  }
  async function loadGameData(userId, gameId, slot) {
    const { data } = await supabase.from("game_saves").select("save_data").eq("user_id", userId).eq("game_id", gameId).eq("slot", slot).single();
    return data?.save_data || null;
  }
  return __toCommonJS(gameBridge_exports);
})();
