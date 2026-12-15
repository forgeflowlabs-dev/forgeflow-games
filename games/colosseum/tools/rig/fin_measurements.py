# Finish lane (2026-12-07): gather this lane's numbers into shots/finish/measurements.json.
# python fin_measurements.py   (run from tools/rig after the runs it reads)
import json, os, glob, re
H = os.path.dirname(os.path.abspath(__file__))
F = os.path.join(H, 'shots', 'finish')
def jload(p, default=None):
    try:
        t = open(p, encoding='utf-8').read()
        try: return json.loads(t)
        except Exception: return json.loads(json.loads(t))
    except Exception: return default
out = {'what': 'Colosseum new fight, finish lane 2026-12-07 - measured by this lane\'s own tools (tools/rig/fin_*)'}
# opening shot: per bout/size, drawn heights of the men (px) and framing
rows = []
p = os.path.join(F, 'open', 'intro_px.jsonl')
if os.path.exists(p):
    for line in open(p, encoding='utf-8'):
        line = line.strip()
        if line.startswith('{'): rows.append(json.loads(line))
out['opening_shot'] = {'note': 'heights in px feet-to-crown from the live camera each frame from ENTRY (critic: ~20 px at 1536x798, 13 px at 844x390 for 2 s); centre = mean x / width; underCard = a man drawn inside the intro card band', 'runs': rows}
# audio
out['audio_before'] = jload(os.path.join(F, 'audio_measure_before.json'))
out['audio_after'] = jload(os.path.join(F, 'audio_measure.json'))
# spacing
out['spacing_min_centre_gap_m'] = jload(os.path.join(F, 'rollgap.json'))
# names
out['opponent_names_over_5_tries'] = jload(os.path.join(F, 'names.json'))
# training bout
out['t1_headless_yield'] = jload(os.path.join(F, 't1_yield_headless.json'))
# guard timing
gc = os.path.join(F, 'guardcheck_easy.txt')
out['enemy_windup_easy_honest'] = open(gc, encoding='utf-8').read().strip().splitlines() if os.path.exists(gc) else None
# browser checks
alls = sorted(glob.glob(os.path.join(F, 'all_*.json')))
if alls:
    a = jload(alls[-1])
    out['all_bouts_start'] = {'file': os.path.basename(alls[-1]), 'started': len(a['start']), 'reachedFight': sum(1 for s in a['start'] if s.get('reachedFight')), 'errors': sum(s.get('newErrs', 0) for s in a['start'])}
    out['bot_play_60s'] = [{'bout': b['id'], 'secs': b.get('secs'), 'end': b.get('last'), 'frozenSamples': b.get('frozenSamples'), 'errors': b.get('newErrs')} for b in a['bot']]
jp = os.path.join(F, 'joust_play.json')
if os.path.exists(jp):
    t = open(jp, encoding='utf-8').read(); i = t.find('{')
    try:
        j = json.loads(t[i:]); out['joust_by_real_J'] = {'passes': len(j.get('passes', [])), 'result': j.get('res')}
    except Exception: out['joust_by_real_J'] = 'see joust_play.json'
for k, fn in [('ruler_gate_text', 'fin2_gate.txt')]:
    p = os.path.join(H, 'runs', fn)
    out[k] = open(p, encoding='utf-8').read() if os.path.exists(p) else None
json.dump(out, open(os.path.join(F, 'measurements.json'), 'w', encoding='utf-8'), indent=1)
print('wrote', os.path.join(F, 'measurements.json'))
