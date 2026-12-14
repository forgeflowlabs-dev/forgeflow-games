"""Exercise the REAL src/lib/gameBridge.ts (bundled with mocked supabase/auth) in Chromium: an embedded iframe posts
forgeflow:* messages; we assert what the bridge wrote and what it replied. Exit 0 = all pass."""
import json, os, sys, time
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
BUNDLE = open(os.path.join(HERE, "bridge.js"), encoding="utf-8").read()
CHILD = "<script>window.__got=[];addEventListener('message',e=>{if(e.source===parent)window.__got.push(e.data)});</script>"
HOST = ('<!doctype html><meta charset=utf-8><body><script>window.__T = %s;</script><script src="/bridge.js"></script>'
        '<iframe id="game" srcdoc="' + CHILD.replace('"', "&quot;") + '"></iframe></body>')
results = []


def check(name, ok, detail=None):
    results.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  :: " + json.dumps(detail, default=str)[:700]))


def wait(pred, t=8.0):
    t0 = time.time()
    while time.time() - t0 < t:
        v = pred()
        if v:
            return v
        time.sleep(0.1)
    return pred()


def scenario(pw, T, slug, gid, body):
    b = pw.chromium.launch()
    pg = b.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.route("http://bridge.test/host.html", lambda r: r.fulfill(status=200, body=HOST % json.dumps(T), content_type="text/html"))
    pg.route("http://bridge.test/bridge.js", lambda r: r.fulfill(status=200, body=BUNDLE, content_type="application/javascript"))
    pg.goto("http://bridge.test/host.html")
    pg.wait_for_function("() => document.getElementById('game').contentWindow.__got !== undefined")
    fr = next(f for f in pg.frames if f != pg.main_frame)
    pg.evaluate("([s,g]) => GB.initGameBridge(s,g)", [slug, gid])

    def send(m):
        fr.evaluate("(m) => parent.postMessage(m, '*')", m)

    def got():
        return fr.evaluate("() => window.__got")

    def calls():
        return pg.evaluate("() => window.__T.calls")

    def T_(js):
        return pg.evaluate(js)

    body(send, got, calls, T_, pg)
    check(slug + ": no page errors", not errs, errs)
    b.close()


PAY = {"run_nonce": "bt-abc123-xyz9", "mode": "solo", "titan": "molo", "biome": "grideast", "result": "clear",
       "duration_s": 1210, "clear_s": 1201.4, "level": 37, "peak_rank": 4, "kills": 2743, "crushed": 70,
       "tonnage": 51234, "blocks": 827}


def A(send, got, calls, T, pg):
    time.sleep(0.3)
    c = calls()
    check("A: Play-time setOnlineStatus exactly once (no duplicate from INITIAL_SESSION)",
          sum(1 for x in c if x.get("fn") == "setOnlineStatus") == 1, c)
    check("A: activity upsert exactly once on Play", sum(1 for x in c if x.get("table") == "user_game_activity") == 1, c)
    send({"type": "forgeflow:load", "slot": 1, "_reqId": "r1"})
    r = wait(lambda: [m for m in got() if m.get("type") == "forgeflow:save_loaded"])
    check("A: forgeflow:load -> save_loaded with _reqId + data", r and r[0].get("_reqId") == "r1" and r[0].get("data") == {"keep": 1}, got())
    send({"type": "forgeflow:save", "slot": 1, "data": {"lc_progress": {"wins": 2}}})
    s = wait(lambda: [x for x in calls() if x.get("table") == "game_saves" and x.get("op") == "upsert"])
    check("A: forgeflow:save -> merged upsert keeps existing keys",
          s and s[0]["row"]["save_data"] == {"keep": 1, "lc_progress": {"wins": 2}} and s[0]["row"]["game_id"] == 19, s)
    send({"type": "forgeflow:achievement", "achievementSlug": "lc_first_win"})
    a = wait(lambda: [x for x in calls() if x.get("fn") == "addXP"])
    ins = [x for x in calls() if x.get("table") == "user_achievements" and x.get("op") == "insert"]
    check("A: forgeflow:achievement -> unlock insert + addXP(points)",
          a and a[0]["n"] == 15 and len(ins) == 1 and ins[0]["row"]["achievement_id"] == 7, calls())
    send({"type": "forgeflow:game_over", "score": 1700})
    g = wait(lambda: [x for x in calls() if x.get("fn") == "submitScore"])
    check("A: forgeflow:game_over -> submitScore(u1, 19, 1700)", g and g[0]["u"] == "u1" and g[0]["g"] == 19 and g[0]["s"] == 1700, g)
    send({"type": "forgeflow:run_result", "_reqId": "x1", "payload": {"run_nonce": "abcdefgh1"}})
    send({"type": "forgeflow:vs_result", "_reqId": "x2", "payload": {"match_id": "abcdefgh1"}})
    time.sleep(1.0)
    check("A: run_result/vs_result from a non-stats game -> no RPC call", not [x for x in calls() if "rpc" in x], calls())
    check("A: ... and no ack posted", not [m for m in got() if str(m.get("type", "")).endswith("_ack")], got())
    pg.evaluate("() => GB.destroyGameBridge()")
    check("A: destroyGameBridge unsubscribes the auth listener", T("() => window.__T.unsubs") == 1, T("() => window.__T.unsubs"))


def B(send, got, calls, T, pg):
    send({"type": "forgeflow:whoami", "_reqId": "w1"})  # before the 400 ms getUser lands
    i = wait(lambda: [m for m in got() if m.get("type") == "forgeflow:identity" and m.get("_reqId") == "w1"])
    check("B: early whoami waits for auth -> identity signedIn:true id u1 username level",
          i and i[0]["signedIn"] is True and i[0]["id"] == "u1" and i[0]["username"] == "tester_u1" and i[0]["level"] == 3
          and "token" not in json.dumps(i[0]), got())
    send({"type": "forgeflow:run_result", "_reqId": "q1", "payload": PAY})
    k = wait(lambda: [m for m in got() if m.get("type") == "forgeflow:run_result_ack" and m.get("_reqId") == "q1"])
    rc = [x for x in calls() if x.get("rpc") == "bt_submit_run"]
    check("B: run_result -> rpc bt_submit_run({p: payload}) exactly once", len(rc) == 1 and rc[0]["args"] == {"p": PAY}, rc)
    check("B: run_result_ack {ok:true, data.board_rank}", k and k[0]["ok"] is True and k[0]["data"]["board_rank"]["tonnage"] == 7, got())
    send({"type": "forgeflow:vs_result", "_reqId": "v1", "payload": {"match_id": "blocktooth:ABCD:123456", "placement": 1}})
    v = wait(lambda: [m for m in got() if m.get("type") == "forgeflow:vs_result_ack" and m.get("_reqId") == "v1"])
    vc = [x for x in calls() if x.get("rpc") == "bt_report_vs"]
    check("B: vs_result -> rpc bt_report_vs + vs_result_ack ok",
          v and v[0]["ok"] is True and len(vc) == 1 and vc[0]["args"]["p"]["placement"] == 1, [got(), vc])
    send({"type": "forgeflow:run_result", "_reqId": "q2"})
    k2 = wait(lambda: [m for m in got() if m.get("_reqId") == "q2"])
    check("B: run_result without payload -> ack bad_payload, no RPC",
          k2 and k2[0]["ok"] is False and k2[0]["error"] == "bad_payload"
          and len([x for x in calls() if x.get("rpc") == "bt_submit_run"]) == 1, got())
    T("() => { window.__T.rpcPlan.bt_submit_run = [{status: 503, error: {message: 'unavailable'}}, {status: 200, data: {already: true}}]; }")
    send({"type": "forgeflow:run_result", "_reqId": "q3", "payload": PAY})
    k3 = wait(lambda: [m for m in got() if m.get("_reqId") == "q3"], 6)
    rc = [x for x in calls() if x.get("rpc") == "bt_submit_run"]
    check("B: 503 is retried once after ~1 s, then ack data.already",
          k3 and k3[0]["ok"] is True and k3[0]["data"] == {"already": True} and len(rc) == 3
          and 800 <= rc[2]["t"] - rc[1]["t"] <= 2500, [k3, [x.get("t") for x in rc]])
    T("() => { window.__T.rpcPlan.bt_submit_run = [{status: 400, error: {message: 'kills out of bounds', code: 'P0001'}}]; }")
    send({"type": "forgeflow:run_result", "_reqId": "q4", "payload": PAY})
    k4 = wait(lambda: [m for m in got() if m.get("_reqId") == "q4"])
    time.sleep(1.5)
    rc = [x for x in calls() if x.get("rpc") == "bt_submit_run"]
    check("B: 400 is NOT retried; ack ok:false with error + data.error",
          k4 and k4[0]["ok"] is False and k4[0]["error"] == "kills out of bounds"
          and k4[0]["data"]["error"] == "kills out of bounds" and len(rc) == 4, [k4, len(rc)])
    T("() => { window.__T.rpcPlan.bt_submit_run = [{status: 200, data: {ok: false, error: 'rejected', reason: 'clear_s_out_of_range'}}]; }")
    send({"type": "forgeflow:run_result", "_reqId": "q4b", "payload": PAY})
    k4b = wait(lambda: [m for m in got() if m.get("_reqId") == "q4b"])
    check("B: RPC-level rejection (200 {ok:false}) -> ack ok:false, error 'rejected', data.reason kept",
          k4b and k4b[0]["ok"] is False and k4b[0]["error"] == "rejected" and k4b[0]["data"]["reason"] == "clear_s_out_of_range", k4b)
    T("() => window.__T.authCb('SIGNED_OUT', null)")
    o = wait(lambda: [m for m in got() if m.get("type") == "forgeflow:identity" and "_reqId" not in m and m.get("signedIn") is False])
    check("B: sign-out after Play -> unsolicited forgeflow:identity {signedIn:false}", bool(o), got())
    send({"type": "forgeflow:run_result", "_reqId": "q5", "payload": PAY})
    k5 = wait(lambda: [m for m in got() if m.get("_reqId") == "q5"])
    check("B: signed-out run_result -> ack not_signed_in, no RPC",
          k5 and k5[0]["error"] == "not_signed_in" and len([x for x in calls() if x.get("rpc") == "bt_submit_run"]) == 5, got())
    T("() => window.__T.authCb('SIGNED_IN', {user: {id: 'u2'}})")
    p = wait(lambda: [m for m in got() if m.get("type") == "forgeflow:identity" and "_reqId" not in m and m.get("id") == "u2"])
    check("B: sign-in after Play -> unsolicited identity {signedIn:true, id:u2, username}",
          p and p[0]["signedIn"] is True and p[0]["username"] == "tester_u2", got())
    check("B: ... and online status + activity row for u2",
          [x for x in calls() if x.get("fn") == "setOnlineStatus" and x.get("u") == "u2"]
          and [x for x in calls() if x.get("table") == "user_game_activity" and x["row"]["user_id"] == "u2"], calls())
    send({"type": "forgeflow:game_over", "score": 51234})
    g = wait(lambda: [x for x in calls() if x.get("fn") == "submitScore"])
    check("B: score after mid-game sign-in is filed for u2 (no reload)", g and g[0]["u"] == "u2" and g[0]["g"] == 52, g)
    T("() => window.__T.authCb('TOKEN_REFRESHED', {user: {id: 'u2'}})")
    time.sleep(0.5)
    pushes = [m for m in got() if m.get("type") == "forgeflow:identity" and "_reqId" not in m]
    check("B: TOKEN_REFRESHED (same user) pushes nothing extra", len(pushes) == 2, pushes)


def C(send, got, calls, T, pg):
    send({"type": "forgeflow:whoami", "_reqId": "w1"})
    i = wait(lambda: [m for m in got() if m.get("_reqId") == "w1"])
    check("C: guest whoami -> identity {signedIn:false, id:null}", i and i[0]["signedIn"] is False and i[0]["id"] is None, got())
    send({"type": "forgeflow:run_result", "_reqId": "q1", "payload": PAY})
    send({"type": "forgeflow:save", "slot": 1, "data": {"blocktooth": {"v": 1}}})
    send({"type": "forgeflow:achievement", "achievementSlug": "g_first_broadcast"})
    k = wait(lambda: [m for m in got() if m.get("_reqId") == "q1"])
    time.sleep(0.5)
    writes = [x for x in calls() if x.get("op") in ("insert", "upsert", "update") or "rpc" in x]
    check("C: guest run_result -> ack not_signed_in", k and k[0]["error"] == "not_signed_in", got())
    check("C: guest makes zero writes/RPCs", not writes, writes)


with sync_playwright() as pw:
    scenario(pw, {"user": {"id": "u1"}}, "last-circle", 19, A)
    scenario(pw, {"user": {"id": "u1"}, "getUserDelay": 400}, "blocktooth", 52, B)
    scenario(pw, {"user": None}, "blocktooth", 52, C)

npass = sum(1 for _, ok in results if ok)
print("\n%d/%d checks passed" % (npass, len(results)))
sys.exit(0 if npass == len(results) else 1)
