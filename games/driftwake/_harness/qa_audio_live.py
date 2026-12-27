# -*- coding: utf-8 -*-
"""Lane SOUND live check over CDP. play_rig.py 8971 9481 hi "?menu=1" first.
Drives the game with real key presses; meters the signal at the audio limiter."""
import json, sys, time
from playwright.sync_api import sync_playwright
P = sync_playwright().start()
B = P.chromium.connect_over_cdp("http://127.0.0.1:%s" % (sys.argv[1] if len(sys.argv) > 1 else "9481"))
pg = [p for c in B.contexts for p in c.pages if "driftwake" in p.url][0]
errs = []
pg.on("pageerror", lambda e: errs.append(str(e)[:300]))
pg.on("console", lambda m: errs.append(m.text[:300]) if m.type == "error" else None)
ev = pg.evaluate
def js(s): return json.loads(ev("JSON.stringify(%s)" % s))
def wait(expr, t=90):
    e = time.time() + t
    while time.time() < e:
        try:
            if ev("!!(%s)" % expr): return True
        except Exception: pass
        time.sleep(0.5)
    return False
def key(k, hold=0.08):
    pg.keyboard.down(k); time.sleep(hold); pg.keyboard.up(k)
def report(tag):
    print(tag, json.dumps(js("""(()=>{const a=SNOWFLOW.audio,s=a.score.stats,c={};for(const k in a.cues.counts)if(a.cues.counts[k])c[k]=a.cues.counts[k];
      return {ctx:a.state,phase:FFG.shell.phase,score:s.state,playing:s.playing,owns:s.owns,vol:+s.volume.toFixed(2),failed:s.failed,cues:c,element:!!FFG.shell._music,
      meter:window.__m?{peakDb:+(20*Math.log10(window.__m.peak+1e-9)).toFixed(1),rmsDb:+(10*Math.log10(window.__m.sq/Math.max(1,window.__m.n)+1e-12)).toFixed(1)}:null}})()""")), flush=True)
    ev("window.__m&&(window.__m.peak=0,window.__m.sq=0,window.__m.n=0)")

print("ready", wait("globalThis.SNOWFLOW&&SNOWFLOW.audio&&SNOWFLOW.audio.watch&&globalThis.FFG&&FFG.shell"), flush=True)
key("Shift")                       # a gesture that presses nothing: unlocks audio on the title
print("title piece", wait("SNOWFLOW.audio.score.stats.playing==='title'", 40))
ev("""(()=>{const a=SNOWFLOW.audio,c=a.ctx,n=c.createScriptProcessor(4096,2,2),mute=c.createGain();mute.gain.value=0;
  window.__m={peak:0,sq:0,n:0};n.onaudioprocess=e=>{for(let ch=0;ch<2;ch++){const d=e.inputBuffer.getChannelData(ch),m=window.__m;for(let i=0;i<d.length;i++){const v=Math.abs(d[i]);if(v>m.peak)m.peak=v;m.sq+=v*v;m.n++}}};
  a.limiter.connect(n);n.connect(mute);mute.connect(c.destination);window.__tap=n})()""")
time.sleep(5); report("TITLE")
pg.screenshot(path="F:/dwdev/shots/sound_title.jpg", type="jpeg", quality=70)
# hover and press real menu buttons
box = js("(()=>{const b=[...document.querySelectorAll('button')].filter(b=>b.offsetParent);return b.map(x=>{const r=x.getBoundingClientRect();return [x.textContent.trim(),r.x+r.width/2,r.y+r.height/2]})})()")
print("buttons", [b[0] for b in box])
for t, x, y in box: pg.mouse.move(x, y); time.sleep(0.15)
play = [b for b in box if "PLAY" in b[0].upper() and "HOW" not in b[0].upper()]
pg.mouse.click(play[0][1], play[0][2]); time.sleep(1)
for t in ("NEW RUN", "New run"):
    l = pg.get_by_text(t, exact=False)
    if l.count() and l.first.is_visible(): l.first.click(timeout=1500); break
for _ in range(20):
    time.sleep(0.7)
    s = js("({ph:FFG.shell.phase,fr:SNOWFLOW.S.freezeTime,i:(document.querySelector('#dw-intro')||{style:{}}).style.display})")
    if s["i"] not in ("", "none"): key("KeyV")
    elif s["ph"] == "playing" and not s["fr"]: break
    elif s["ph"] == "playing": pg.mouse.click(640, 380)
print("state", s)
print("cold piece", wait("(SNOWFLOW.audio.score.stats.playing||'').startsWith('cold')", 40))
time.sleep(6); report("EXPLORE")
pg.screenshot(path="F:/dwdev/shots/sound_play.jpg", type="jpeg", quality=70)
key("KeyQ"); time.sleep(1.2); key("Digit3"); time.sleep(0.6); report("DODGE+LOCKED SPELL")
key("KeyJ"); time.sleep(1.2); report("JOURNAL"); key("KeyJ"); time.sleep(0.8)
if js("SNOWFLOW.input.panel"): key("Escape"); time.sleep(0.6)
key("Escape"); time.sleep(1.5); report("PAUSE")
s = js("FFG.shell.phase")
if s == "paused": key("Escape"); time.sleep(1.0)
if js("FFG.shell.phase") == "paused": pg.get_by_text("RESUME", exact=False).first.click(); time.sleep(1)
report("RESUMED")

# a real fight: put a pack in front of the player and let it come
ev("""(()=>{SNOWFLOW.test(true);const e=SNOWFLOW.combat.enemies,p=SNOWFLOW.character.position,names=Object.keys(e.units||{});
  const k=e.units.map(u=>u.key||u.name);for(let i=0;i<4;i++)e.spawn(k[i%2],p.x+(i-1.5)*2,p.z-9,3)})()""")
print("combat piece", wait("(SNOWFLOW.audio.score.stats.playing||'').startsWith('combat')", 45))
key("KeyF"); time.sleep(0.5)
for i in range(14):
    for d in ("Digit1", "Digit3", "Digit4", "Digit5"): key(d)
    pg.mouse.down(); time.sleep(0.5); pg.mouse.up()
report("FIGHT")
pg.screenshot(path="F:/dwdev/shots/sound_fight.jpg", type="jpeg", quality=70)
# boss: the director's own force path
ev("SNOWFLOW.combat.bosses.spawnBoss('mini')")
print("boss piece", wait("(SNOWFLOW.audio.score.stats.playing||'').startsWith('boss')", 45))
e = time.time() + 30
while time.time() < e:
    for d in ("Digit1", "Digit3", "Digit5"): key(d)
    pg.mouse.down(); time.sleep(0.6); pg.mouse.up(); key("KeyQ")
    ev("SNOWFLOW.character.health=Math.max(SNOWFLOW.character.health,SNOWFLOW.character.healthMax*0.25)")
report("BOSS")
ev("(()=>{const f=SNOWFLOW.combat.bosses.fight,r=SNOWFLOW.combat.registry;if(f.on){const s=r.slot(f.id);r.hp[s]=r.hpMax[s]*0.5}})()")
print("boss layer 2", wait("SNOWFLOW.audio.score.stats.playing==='boss_b'", 30))
time.sleep(4); report("PHASE2")
# worst case: every cue and every voice at once over the boss piece
ev("""(()=>{const a=SNOWFLOW.audio;window.__w=setInterval(()=>{for(const n of ['boss_intro','boss_fall','stance_break','tell_ring','tell_disc','tell_cone','levelup','boss_rise','shrine','heartbeat','death_l','windup_l'])a.cues.play(n);
  for(const n of ['boss_impact','boss_roar','boss_phase','player_hurt','spell_spikes_detonate'])SNOWFLOW.sfx.trigger(n)},250);FFG.sfxVolume=1;FFG.shell.musicVolume=1;FFG.shell.sfxVolume=1})()""")
pg.mouse.down()
for i in range(8):
    for d in ("Digit3", "Digit4", "Digit5", "Space"): key(d)
    time.sleep(0.4)
report("WORSTCASE"); ev("clearInterval(window.__w)"); pg.mouse.up()
print("errors", errs[:10])
