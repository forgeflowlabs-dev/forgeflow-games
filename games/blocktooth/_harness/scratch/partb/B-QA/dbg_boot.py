import sys, time, argparse
sys.path.insert(0, '..'); sys.path.insert(0,'../vs')
sys.path.insert(0, '../..')
import os
sys.path.insert(0, os.path.abspath('_harness'))
from common import Session, add_common_args, build_url
ap = argparse.ArgumentParser(); add_common_args(ap); args = ap.parse_args(['--base','http://localhost:5197/','--no-serve','--headless'])
s = Session(args,'dbg'); s.start()
s.goto(build_url(args.base, autostart=1, dev=1, titan='molo', biome='grideast', seed=1337, mode='vs', bots='regular'))
s.wait_bt(60)
for i in range(16):
    st = s.state() or {}
    print(i, st.get('screen'), st.get('tick'), s.frames(), (s.safe_js("()=>{const W=window.__H_W__&&window.__H_W__(); return W&&[W.mode,W.tick,W.vs&&W.vs.phase,W.run&&W.run.phase]}")))
    time.sleep(2)
print(s.diagnostics())
s.close()
