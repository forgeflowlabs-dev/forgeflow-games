const T: any = ((window as any).__T = (window as any).__T || {});
T.calls = T.calls || []; T.rpcPlan = T.rpcPlan || {}; T.unsubs = 0;
function result(table: string, ops: any[]) {
  const sel = ops.find((o) => o.op === "select");
  if (ops.some((o) => o.op === "insert" || o.op === "upsert" || o.op === "update")) return { data: null, error: null };
  if (table === "achievements" && sel && /^id$/.test(sel.args[0])) return { data: { id: 7 }, error: null };
  if (table === "achievements") return { data: { points: 15, tier: "silver" }, error: null };
  if (table === "user_achievements") return { data: null, error: null };
  if (table === "daily_badge") return { data: null, error: null };
  if (table === "game_saves") return { data: { save_data: { keep: 1 } }, error: null };
  return { data: null, error: null };
}
function builder(table: string) {
  const ops: any[] = [];
  const b: any = {};
  for (const m of ["select", "eq", "order", "limit", "single", "maybeSingle", "insert", "upsert", "update"]) {
    b[m] = (...args: any[]) => {
      ops.push({ op: m, args });
      if (m === "insert" || m === "upsert" || m === "update") T.calls.push({ table, op: m, row: args[0] });
      return b;
    };
  }
  b.then = (res: any, rej: any) => Promise.resolve(result(table, ops)).then(res, rej);
  return b;
}
export const supabase: any = {
  auth: {
    getUser: () => new Promise((r) => setTimeout(() => r({ data: { user: T.user || null } }), T.getUserDelay || 0)),
    onAuthStateChange: (cb: any) => {
      T.authCb = cb;
      setTimeout(() => cb("INITIAL_SESSION", T.user ? { user: T.user } : null), 0);
      return { data: { subscription: { unsubscribe() { T.unsubs++; } } } };
    },
  },
  from: (table: string) => builder(table),
  rpc: async (fn: string, args: any) => {
    T.calls.push({ rpc: fn, args, t: Date.now() });
    const plan = (T.rpcPlan[fn] || []).shift() || { status: 200, data: { new_bests: ["tonnage"], board_rank: { clear: 3, tonnage: 7 } } };
    return { data: plan.data ?? null, error: plan.error ?? null, status: plan.status };
  },
};
