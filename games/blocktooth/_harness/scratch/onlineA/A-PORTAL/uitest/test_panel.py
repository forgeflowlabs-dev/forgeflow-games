"""Render check for the BLOCKTOOTH RECORDS & LEADERBOARDS panel + profile card on the REAL portal (vite dev server).

Supabase is intercepted in the browser: the blocktooth games row (unpublished live, so faked as published here), the
two stats RPCs, /auth/v1/user and the profile row are fulfilled locally; every other GET passes through to the live
public API (read-only); every other non-GET is aborted, so nothing is written anywhere.

    python test_panel.py [--base http://localhost:5191] [--shots DIR]
Exit 0 = all checks pass.
"""
import argparse, base64, json, os, sys, time
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument("--base", default="http://localhost:5191")
ap.add_argument("--shots", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "shots"))
args = ap.parse_args()
os.makedirs(args.shots, exist_ok=True)
SB = "https://qkidwgyapmitrdxnavmi.supabase.co"
UID = "11111111-2222-3333-4444-555555555555"
results = []


def check(name, ok, detail=None):
    results.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  :: " + json.dumps(detail, default=str)[:600]), flush=True)


GAME = {"id": 52, "title": "BLOCKTOOTH", "slug": "blocktooth", "description": "Kaiju survivor-like.", "short_description": "x",
        "genre": "action", "sub_genre": None, "thumbnail_url": None, "hero_image_url": None, "screenshot_urls": [],
        "game_url": "https://forgeflow-games-cdn.isimcha85.workers.dev/blocktooth/index.html", "controls_keyboard": "WASD",
        "controls_gamepad": None, "has_mobile_support": False, "mobile_support": "none", "difficulty": "medium",
        "play_count": 0, "rating_sum": 0, "rating_count": 0, "tags": ["action"], "status": "published",
        "build_version": "t", "created_at": "2026-10-01T00:00:00Z", "updated_at": "2026-10-01T00:00:00Z"}
CARD = {"lifetime": {"runs": 12, "clears": 9, "deaths": 3, "play_s": 14000, "kills": 31000, "tonnage": 612345, "blocks": 9000,
                     "bosses": 9, "best_level": 42, "best_peak_rank": 4, "vs_matches": 0, "vs_wins": 0, "vs_top2": 0, "vs_titans_eaten": 0},
        "titans": [{"titan": "molo", "runs": 8, "clears": 6, "play_s": 9000, "kills": 20000, "best_level": 42, "best_tonnage": 70000, "vs_wins": 0},
                   {"titan": "briarwick", "runs": 4, "clears": 3, "play_s": 5000, "kills": 11000, "best_level": 38, "best_tonnage": 50000, "vs_wins": 0}],
        "bests": [{"titan": "molo", "biome": "grideast", "clears": 4, "clear_s": 1101.3, "tonnage": 70000, "blocks": 1, "kills": 3000,
                   "level": 42, "peak_rank": 4, "survived_s": 1200, "endless_s": 0, "endless_score": 0},
                  {"titan": "briarwick", "biome": "lockwater", "clears": 0, "clear_s": None, "tonnage": 33000, "blocks": 1, "kills": 2000,
                   "level": 30, "peak_rank": 3, "survived_s": 900, "endless_s": 0, "endless_score": 0}]}


def lb_rows(body):
    v = {"clear": [1080.5, 1101.3, 1190.0], "tonnage": [91000, 70000, 40000], "endless": [5200, 4100, 900],
         "lifetime_kills": [99000, 31000, 1200], "lifetime_tonnage": [900000, 612345, 1000]}.get(body.get("p_board"), [1, 2, 3])
    names = [("speedy", "aaaaaaaa-0000-0000-0000-000000000001"), ("you_tester", UID), ("slowpoke", "aaaaaaaa-0000-0000-0000-000000000003")]
    return [{"rank": i + 1, "user_id": names[i][1], "username": names[i][0], "avatar_url": None, "value": v[i],
             "titan": body.get("p_titan") or "molo", "biome": body.get("p_biome"), "achieved_at": "2026-10-01T00:00:00Z"} for i in range(3)]


def jwt():
    enc = lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip("=")
    return enc({"alg": "HS256", "typ": "JWT"}) + "." + enc({"sub": UID, "exp": int(time.time()) + 3600, "role": "authenticated"}) + ".sig"


def make_ctx(b, signed_in, rpc_missing=False, width=1280):
    ctx = b.new_context(viewport={"width": width, "height": 900})
    log = {"rpc": [], "aborted": []}
    user = {"id": UID, "aud": "authenticated", "role": "authenticated", "email": "t@example.test", "app_metadata": {}, "user_metadata": {}}

    def handle(route):
        req = route.request
        url = req.url
        if "/rest/v1/rpc/bt_leaderboard" in url or "/rest/v1/rpc/bt_player_card" in url:
            body = json.loads(req.post_data or "{}")
            fn = "bt_leaderboard" if "bt_leaderboard" in url else "bt_player_card"
            log["rpc"].append({"fn": fn, "body": body})
            if rpc_missing:
                return route.fulfill(status=404, content_type="application/json",
                                     body=json.dumps({"code": "PGRST202", "message": "Could not find the function public.%s" % fn}))
            data = lb_rows(body) if fn == "bt_leaderboard" else CARD
            return route.fulfill(status=200, content_type="application/json", body=json.dumps(data))
        if "/rest/v1/games" in url and "slug=eq.blocktooth" in url:
            return route.fulfill(status=200, content_type="application/json", body=json.dumps(GAME))
        if "/auth/v1/user" in url:
            if signed_in:
                return route.fulfill(status=200, content_type="application/json", body=json.dumps(user))
            return route.fulfill(status=401, content_type="application/json", body=json.dumps({"message": "no session"}))
        if "/rest/v1/profiles" in url and req.method == "GET":
            return route.fulfill(status=200, content_type="application/json",
                                 body=json.dumps({"id": UID, "username": "you_tester", "avatar_url": None, "level": 3, "xp": 260,
                                                  "total_play_time_seconds": 14000, "games_played": 12, "is_online": True,
                                                  "current_game_slug": None, "created_at": "2026-01-01T00:00:00Z"}))
        if req.method not in ("GET", "HEAD"):
            log["aborted"].append(req.method + " " + url.split("?")[0])
            return route.abort()
        return route.continue_()

    ctx.route(SB + "/**", handle)
    if signed_in:
        sess = {"access_token": jwt(), "refresh_token": "r", "token_type": "bearer", "expires_in": 3600,
                "expires_at": int(time.time()) + 3600, "user": user}
        ctx.add_init_script("localStorage.setItem('sb-qkidwgyapmitrdxnavmi-auth-token', %s)" % json.dumps(json.dumps(sess)))
    return ctx, log


def wait_rpc(pg, log, body, t=15.0):
    """Wait until a bt_leaderboard call with exactly these args is seen. Polls with pg.wait_for_timeout, not
    time.sleep: the sync Playwright API only runs route handlers while a Playwright call is pumping events."""
    t0 = time.time()
    while time.time() - t0 < t:
        if any(x["body"] == body for x in log["rpc"]):
            return True
        pg.wait_for_timeout(200)
    return False


def wait_text(pg, text, t=20000):
    try:
        pg.get_by_text(text, exact=False).first.wait_for(timeout=t)
        return True
    except Exception:
        return False


with sync_playwright() as pw:
    b = pw.chromium.launch()

    # 1. guest, blocktooth
    ctx, log = make_ctx(b, signed_in=False)
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(args.base + "/games/blocktooth")
    check("guest: panel heading renders on /games/blocktooth", wait_text(pg, "RECORDS & LEADERBOARDS"))
    check("guest: first board rows render (speedy, 18:00.5)", wait_text(pg, "speedy") and wait_text(pg, "18:00.5"), pg.inner_text("body")[:800])
    first = log["rpc"][0]["body"] if log["rpc"] else None
    check("guest: default query = clear / grideast / all titans / all time",
          first == {"p_board": "clear", "p_titan": None, "p_biome": "grideast", "p_period": "all"}, log["rpc"])
    check("guest: sign-in prompt in Your records", wait_text(pg, "Sign in to save your runs"))
    pg.screenshot(path=os.path.join(args.shots, "guest_blocktooth.png"), full_page=True)
    pg.get_by_role("button", name="Biggest Appetite").click()
    check("guest: Biggest Appetite tab -> tonnage rows (91,000 t)", wait_text(pg, "91,000 t"))
    pg.get_by_role("button", name="WHITE STACKS").click()
    pg.get_by_label("Titan").select_option("voltkite")
    pg.get_by_role("button", name="This week").click()
    want = {"p_board": "tonnage", "p_titan": "voltkite", "p_biome": "whitestacks", "p_period": "week"}
    seen = wait_rpc(pg, log, want)
    check("guest: city + titan + period tabs drive the RPC args", seen, log["rpc"][-4:])
    pg.get_by_role("button", name="Lifetime Kills").click()
    want = {"p_board": "lifetime_kills", "p_titan": None, "p_biome": None, "p_period": "week"}
    seen = wait_rpc(pg, log, want)
    check("guest: lifetime board hides city tabs + titan filter, sends nulls",
          seen and pg.get_by_role("button", name="GRID-EAST").count() == 0 and pg.get_by_label("Titan").count() == 0, log["rpc"][-3:])
    check("guest: no page errors", not errs, errs)
    check("guest: no writes attempted", not log["aborted"], log["aborted"])
    ctx.close()

    # 2. guest, last-circle (real published game) -> no panel
    ctx, log = make_ctx(b, signed_in=False)
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(args.base + "/games/last-circle")
    ok_h1 = wait_text(pg, "Controls") or wait_text(pg, "Last Circle")
    pg.wait_for_timeout(2000)
    body = pg.inner_text("body")
    check("last-circle: page renders", ok_h1, body[:400])
    check("last-circle: NO stats panel and no stats RPC", "RECORDS & LEADERBOARDS" not in body and not log["rpc"], log["rpc"])
    check("last-circle: no page errors", not errs, errs)
    ctx.close()

    # 3. signed in, blocktooth -> Your records
    ctx, log = make_ctx(b, signed_in=True)
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(args.base + "/games/blocktooth")
    check("signed-in: Your records shows lifetime + city bests (18:21.3 MOLO, 612,345 t)",
          wait_text(pg, "612,345 t") and wait_text(pg, "18:21.3"), pg.inner_text("body")[-1500:])
    check("signed-in: own board row marked (you) + rank line", wait_text(pg, "you_tester (you)") and wait_text(pg, "You're #2"))
    cards = [x for x in log["rpc"] if x["fn"] == "bt_player_card"]
    check("signed-in: bt_player_card called with p_user = session user", cards and cards[0]["body"] == {"p_user": UID}, cards)
    pg.screenshot(path=os.path.join(args.shots, "signedin_blocktooth.png"), full_page=True)
    check("signed-in: no page errors", not errs, errs)

    # 4. signed in, profile card
    pg.goto(args.base + "/profile")
    check("profile: BLOCKTOOTH card renders (Favourite titan MOLO, 12 / 9)",
          wait_text(pg, "Favourite titan") and wait_text(pg, "12 / 9") and wait_text(pg, "Leaderboards →"), pg.inner_text("body")[-1200:])
    pg.screenshot(path=os.path.join(args.shots, "profile_card.png"), full_page=True)
    check("profile: no page errors", not errs, errs)
    ctx.close()

    # 5. migration not applied yet -> quiet placeholders
    ctx, log = make_ctx(b, signed_in=True, rpc_missing=True)
    pg = ctx.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(args.base + "/games/blocktooth")
    check("no-backend: board says 'Leaderboards open soon.'", wait_text(pg, "Leaderboards open soon."))
    check("no-backend: records say 'Records open soon.'", wait_text(pg, "Records open soon."))
    pg.goto(args.base + "/profile")
    wait_text(pg, "Recently Played")
    pg.wait_for_timeout(2000)
    check("no-backend: profile shows no BLOCKTOOTH card", "Favourite titan" not in pg.inner_text("body"))
    check("no-backend: no page errors", not errs, errs)
    ctx.close()

    # 6. phone width
    ctx, log = make_ctx(b, signed_in=True, width=375)
    pg = ctx.new_page()
    pg.goto(args.base + "/games/blocktooth")
    wait_text(pg, "612,345 t")
    sw = pg.evaluate("() => [document.documentElement.scrollWidth, window.innerWidth]")
    check("phone 375: no horizontal page scroll", sw[0] <= sw[1] + 1, sw)
    pg.screenshot(path=os.path.join(args.shots, "phone_blocktooth.png"), full_page=True)
    ctx.close()
    b.close()

npass = sum(1 for _, ok in results if ok)
print("\n%d/%d checks passed" % (npass, len(results)))
sys.exit(0 if npass == len(results) else 1)
