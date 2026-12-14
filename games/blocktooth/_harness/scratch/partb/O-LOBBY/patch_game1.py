import sys, re
p = sys.argv[1]
s = open(p, encoding='utf-8', newline='').read()
crlf = '\r\n' in s
t = s.replace('\r\n', '\n')

def rep(old, new, cnt=1):
    global t
    if old not in t:
        print('MISSING ANCHOR:', old[:90].replace('\n', '\\n'))
        sys.exit(2)
    t = t.replace(old, new, cnt)

# ── 1. imports ──────────────────────────────────────────────────────────────
rep("import { CARD, decodeInput, encodeInput } from './net/proto.ts';",
    "import { CARD, decodeInput, encodeInput } from './net/proto.ts';\n"
    "import { Room } from './net/room.ts';                       // ONLINE VS (O-LOBBY): room codes (?room=)\n"
    "import { OnlineMatch, buildInfo, cleanName, guestName, rematchCode, type Connection, type LobbyState, type Notice, type OnlineMode } from './online.ts';\n"
    "import { LobbyScreen, type MenuChoice } from './ui/lobby.ts';\n"
    "import { NetNotices } from './ui/netnotice.ts';")
rep("newVsPracticeMatchId, type RunFiling,", "newVsPracticeMatchId, VsIdentityBook, type RunFiling,")

# ── 2. params ───────────────────────────────────────────────────────────────
rep("""  /** `?bots=rookie|regular|veteran` for `?vs=1` (default regular) */
  bots: BotLevel | null;
}""", """  /** `?bots=rookie|regular|veteran` for `?vs=1` (default regular) */
  bots: BotLevel | null;
  /** ONLINE VS (O-LOBBY) `?room=CODE`: an invite link (the portal forwards it): straight to the titan pick, then JOIN that room */
  room: string | null;
  /** DEV (`?dev=1`): `?autostart=1&online=quick|create|join[&code=ABCD]` skips the menus into the online flow (harness) */
  online: OnlineMode | null;
  /** DEV: `?ns=NAME` puts the room + lobby channels in their own namespace (tests never meet real players) */
  ns: string | null;
  /** DEV: `?build=X` overrides the build string rooms are grouped by (version-mismatch tests) */
  build: string | null;
  /** DEV: `?name=X` overrides the display name */
  uname: string | null;
}""")
rep("""    bots: (() => { const b = (q.get('bots') || '').toLowerCase(); return b === 'rookie' || b === 'regular' || b === 'veteran' ? b : null; })(),
  };""", """    bots: (() => { const b = (q.get('bots') || '').toLowerCase(); return b === 'rookie' || b === 'regular' || b === 'veteran' ? b : null; })(),
    room: Room.codeFromUrl(search),
    online: (() => {
      if (!flag('dev')) return null;
      const m = (q.get('online') || '').toLowerCase();
      return m === 'quick' || m === 'create' || m === 'join' ? (m as OnlineMode) : m === 'host' ? 'create' : null;
    })(),
    ns: flag('dev') ? (q.get('ns') || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24) || null : null,
    build: flag('dev') ? (q.get('build') || '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 40) || null : null,
    uname: flag('dev') ? cleanName(q.get('name') || '') || null : null,
  };""")

# ── 3. fields ───────────────────────────────────────────────────────────────
rep("""  readonly vsEndScreen: VsEndScreen;

  // audio""", """  readonly vsEndScreen: VsEndScreen;
  // ONLINE VS (O-LOBBY): the online menu + lobby, the in-match network notices, the live online match
  readonly lobbyUi: LobbyScreen;
  readonly netUi: NetNotices;

  // audio""")
rep("""  private readonly vsIn: (TitanInput | null)[] = [null, null, null, null];
  private readonly vsBuf = new Uint8Array(4);""", """  private readonly vsIn: (TitanInput | null)[] = [null, null, null, null];
  private readonly vsBuf = new Uint8Array(4);
  /** ONLINE VS (O-LOBBY): the live online match (null offline / in solo), the player's last online request (rematch), the account-id book */
  private online: OnlineMatch | null = null;
  private onlineReq: { mode: OnlineMode; code: string | null; titan: TitanId; biome: BiomeId } | null = null;
  private identityBook: VsIdentityBook | null = null;
  private rematchVoteEnd = 0;""")

rep("""    this.vsEndScreen = new VsEndScreen(uiRoot, this.input);""", """    this.vsEndScreen = new VsEndScreen(uiRoot, this.input);
    this.lobbyUi = new LobbyScreen(uiRoot, this.input);
    this.netUi = new NetNotices(uiRoot);
    this.netUi.onLeave = () => { void this.leaveOnline(); };""")

# ── 4. boot ─────────────────────────────────────────────────────────────────
rep("""    if (this.params.autostart) {
      const c = this._choice;
      if (this.params.vs) {""", """    if (this.params.autostart && this.params.online) {         // DEV (?dev=1&autostart=1&online=quick|create|join): straight into the online flow
      const c = this._choice;
      const mode = this.params.online;
      const code = mode === 'create' ? (this.params.room ?? Room.makeCode()) : mode === 'join' ? (this.params.room ?? null) : null;
      this.splash.hide();
      await this.runOnline({ mode, code, titan: c.titan, biome: c.biome });
      return;
    }
    if (!this.params.autostart && this.params.room) {          // an invite link: pick a titan, then join that room
      this.splash.hide();
      void this.goOnlineSelect(this.params.room);
      return;
    }
    if (this.params.autostart) {
      const c = this._choice;
      if (this.params.vs) {""")

# ── 5. goTitle ──────────────────────────────────────────────────────────────
rep("    let pick: 'play' | 'goals' | 'vs';\n", "    let pick: 'play' | 'goals' | 'vs' | 'online';\n")
rep("""    if (pick === 'vs') {             // ONLINE VS (B-VIEW): VS PRACTICE""", """    if (pick === 'online') {         // ONLINE VS (O-LOBBY): titan + city, then QUICK MATCH / CREATE ROOM / JOIN WITH CODE
      void this.audio.unlock();
      this.sfx.ui('confirm');
      void this.goOnlineSelect(null);
      return;
    }
    if (pick === 'vs') {             // ONLINE VS (B-VIEW): VS PRACTICE""")

open(p, 'w', encoding='utf-8', newline='').write(t.replace('\n', '\r\n') if crlf else t)
print('ok part 1')
