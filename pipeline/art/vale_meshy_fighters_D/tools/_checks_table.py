import sys,re
for l in open(sys.argv[1],encoding='utf-8'):
    m=re.search(r'v3x check (\w+) (\{.*?\}) ?(.*)$',l.strip())
    if not m: continue
    d=eval(m.group(2).replace('np.float64',''))
    print('%-11s clr %6.2f in %3d wlow %5.1f jit %5.2f/%5.2f bodylow %-14s %s'%(m.group(1),d['weapon_to_body_clearance_min_cm'],d['body_verts_inside_weapon_max'],d['weapon_lowest_cm'],d['weapon_top_jitter_max_cm'],d['weapon_bottom_jitter_max_cm'],d['body_lowest_cm'],m.group(3)[:160]))
