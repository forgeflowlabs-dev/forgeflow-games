import sys
p = sys.argv[1]
s = open(p, encoding='utf-8', newline='').read()
crlf = '\r\n' in s
t = s.replace('\r\n', '\n')

def rep(old, new, cnt=1):
    global t
    if old not in t:
        print('MISSING ANCHOR:', old[:100].replace('\n', '\\n'))
        sys.exit(2)
    t = t.replace(old, new, cnt)

# ── Screen type ─────────────────────────────────────────────────────────────
rep("export type Screen = 'boot' | 'title' | 'select' | 'loading' | 'slate' | 'play' | 'draft' | 'pause' | 'end' | 'goals';",
    "export type Screen = 'boot' | 'title' | 'select' | 'lobby' | 'loading' | 'slate' | 'play' | 'draft' | 'pause' | 'end' | 'goals';")

# ── loadRun: adopt a prebuilt world (online: the session built it from the START) ───
rep("private async loadRun(ep: number, titan: TitanId, biome: BiomeId, seed: number, meta: RunMeta, vs: VsBuild | null = null): Promise<boolean> {",
    "private async loadRun(ep: number, titan: TitanId, biome: BiomeId, seed: number, meta: RunMeta, vs: VsBuild | null = null, preWorld: World | null = null): Promise<boolean> {")
rep("""    const w = vs
      ? createWorld({ mode: 'vs', biome, seed, players: vs.seats, view: vs.info.local })
      : createWorld({ titan, biome, seed, meta });""", """    const w = preWorld ?? (vs
      ? createWorld({ mode: 'vs', biome, seed, players: vs.seats, view: vs.info.local })
      : createWorld({ titan, biome, seed, meta }));""")

# ── per-frame: the online alpha + the input sample ──────────────────────────
rep("""  private readonly onFrame = (alpha: number, dt: number, time: number): void => {
    this.time = time;""", """  private readonly onFrame = (alpha: number, dt: number, time: number): void => {
    this.time = time;
    if (this.online && this.online.live) alpha = this.online.alpha;      // ONLINE VS: the session's Worker clock steps the sim, not this loop""")
rep("""        if (this.vsInfo && !this.ending) this.vsFrameInput();
      }""", """        if (this.vsInfo && !this.ending) this.vsFrameInput();
        if (this.online && this.online.live) this.onlineFrame(dt);
      }""")
rep("""        const live = !!w && this.live && this._screen === 'play' && this.loop.simEnabled && !this.ending && !this._testFrozen;""",
    """        const live = !!w && this.live && this._screen === 'play' && (this.loop.simEnabled || !!(this.online && this.online.live)) && !this.ending && !this._testFrozen;""")

# ── drawWorld: the cosmetic prediction wraps the draw ───────────────────────
rep("""  private drawWorld(w: World, alpha: number, dt: number, time: number, events: readonly SimEvent[], react: boolean, render = true): void {
    const f = this.fi;""", """  private drawWorld(w: World, alpha: number, dt: number, time: number, events: readonly SimEvent[], react: boolean, render = true): void {
    // ONLINE VS: the local titan is drawn where its own input will have taken it by the time the confirmed frames catch up
    // (render-side only: the sim's numbers are put back right after the draw, so the sim and the state hash never see it)
    const on = this.online;
    const pr = on && on.live && react && this._screen === 'play' && !this.ending
      ? on.beginPredict(w, dt, this.vsMode === 'own' && w.view === this.vsLocal) : null;
    try { this.drawWorldInner(w, alpha, dt, time, events, react, render); } finally { if (pr && on) on.endPredict(pr); }
  }

  private drawWorldInner(w: World, alpha: number, dt: number, time: number, events: readonly SimEvent[], react: boolean, render = true): void {
    const f = this.fi;""")

# ── pause / blur / hidden ───────────────────────────────────────────────────
rep("""  pause(): void {
    if (this._screen === 'play' && !this.ending && this.live) void this.runPause();
  }""", """  pause(): void {
    if (this.online) {                                    // ONLINE VS: there is no pause; Esc asks LEAVE THE MATCH? and the match runs behind it
      if (this._screen === 'play' && !this.ending && this.online.live) { if (this.netUi.leaveAsked) this.netUi.closeLeave(); else this.netUi.askLeave(); }
      return;
    }
    if (this._screen === 'play' && !this.ending && this.live) void this.runPause();
  }

  /** the tab got hidden / the window lost focus: solo and practice pause; an online match cannot (the titan just stands still) */
  private autoPause(): void {
    if (this.online) { if (this.online.live) this.online.idleInput(); return; }
    this.pause();
  }""")
rep("""    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.pause();
    });""", """    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.autoPause();
    });""")
rep("    window.addEventListener('blur', () => this.pause());", "    window.addEventListener('blur', () => this.autoPause());")

# ── teardown / closeScreens / showHud ───────────────────────────────────────
rep("""    this._world = null;
    this.vsInfo = null;
    try { this.vsHud.clear(); this.railUi.clear(); this.vsEndScreen.clear(); } catch (e) { console.error('[blocktooth] vs ui clear failed', e); }""", """    this._world = null;
    this.vsInfo = null;
    if (this.online) { try { this.online.leave(); } catch (e) { console.error('[blocktooth] online leave failed', e); } this.online = null; }
    if (this.identityBook) { try { this.identityBook.detach(); } catch { /* gone */ } }
    try { this.netUi.show(false); this.lobbyUi.clear(); } catch (e) { console.error('[blocktooth] online ui clear failed', e); }
    try { this.vsHud.clear(); this.railUi.clear(); this.vsEndScreen.clear(); } catch (e) { console.error('[blocktooth] vs ui clear failed', e); }""")
rep("""  private async closeScreens(): Promise<void> {
    this.broadcast.clear();
    this.vsEndScreen.clear();""", """  private async closeScreens(): Promise<void> {
    this.broadcast.clear();
    this.vsEndScreen.clear();
    this.lobbyUi.clear();""")
rep("""    this.vsHud.show(vs);                                // ONLINE VS (B-VIEW)
    this.railUi.show(vs);""", """    this.vsHud.show(vs);                                // ONLINE VS (B-VIEW)
    this.railUi.show(vs);
    this.netUi.show(vs && !!this.online);               // ONLINE VS (O-LOBBY): the notices + connection overlays""")

# ── runVsEnd: the vote + rematch / leave online ─────────────────────────────
rep("""    let choice: Awaited<ReturnType<VsEndScreen['open']>>;
    try {
      choice = await this.vsEndScreen.open({ w, info, photo, portraits, voteS: null, end: this.vsEndEv });""", """    let choice: Awaited<ReturnType<VsEndScreen['open']>>;
    if (this.online) this.rematchVoteEnd = performance.now() + VS.rematch.voteS * 1000;
    try {
      choice = await this.vsEndScreen.open({ w, info, photo, portraits, voteS: this.online ? VS.rematch.voteS : null, end: this.vsEndEv });""")
rep("""    this.sfx.ui('confirm');
    if (choice.kind === 'rematch') {
      const r = this.vsReq;""", """    this.sfx.ui('confirm');
    if (this.online) {                      // ONLINE: REMATCH = the same cast in a new room (a fresh seed, the next city); LEAVE = the title
      if (choice.kind === 'rematch') this.rematchOnline(choice.titan, info.biome);
      else void this.leaveOnline();
      return;
    }
    if (choice.kind === 'rematch') {
      const r = this.vsReq;""")

# ── the online section ──────────────────────────────────────────────────────
marker = "  // ─────────────────────────────── ONLINE VS (lane B-VIEW) ───────────────────────────────\n\n  /** The events of the VIEW seat"
rep(marker, open(sys.argv[2], encoding='utf-8').read() + "\n" + marker)

open(p, 'w', encoding='utf-8', newline='').write(t.replace('\n', '\r\n') if crlf else t)
print('ok part 2')
