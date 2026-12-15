import re,sys
src=open('measure.ts',encoding='utf-8').read()
src=src.replace("const MAX_T = 720 * 30 + 600;          // pa.ts: 12 sim-minutes + 20 s","let MAX_T = 720 * 30 + 600;")
src=src.replace("    cm = await import('../../../../src/core/config.ts');","    cm = await import('../../../../src/core/config.ts');\n    { const pm = (cm.GATE2_V3 as { probeMinutes?: number }).probeMinutes; if (typeof pm === 'number' && pm > 0) MAX_T = Math.round(pm * 60 * 30) + 600; }")
# overrides
src=src.replace("    BRIAR_LASH_WH = bk.BRIAR","    { const sv = arg('set', ''); if (sv && bk.BRIAR) for (const kvp of sv.split(',')) { const [k, v] = kvp.split('='); (bk.BRIAR as Record<string, number>)[k] = Number(v); console.log('override BRIAR.' + k + '=' + v); } }\n    BRIAR_LASH_WH = bk.BRIAR",1)
# pair-kind dA + heading within60 + boss within60
src=src.replace("kw: Record<string, number>; mvD: number[]; fwdAvail: number; fwdAvailN: number }","kw: Record<string, number>; mvD: number[]; fwdAvail: number; fwdAvailN: number; hw60: number; pairs: Record<string, number[]> }")
src=src.replace("mvD: [], fwdAvail: 0, fwdAvailN: 0 }; }","mvD: [], fwdAvail: 0, fwdAvailN: 0, hw60: 0, pairs: {} }; }")
src=src.replace("let prevCastT = -9, prevCastDir = 0, prevMvDir = 0;","let prevCastT = -9, prevCastDir = 0, prevMvDir = 0, prevKind = '';")
src=src.replace("if (w.t - prevCastT <= 2.0) { A.dA.push(Math.abs(wrapA(ev.dir - prevCastDir)) * DEGM);","if (oh <= 60) A.hw60++;\n        if (w.t - prevCastT <= 2.0) { const pk = (prevKind === 'boss' ? 'B' : prevKind === 'enemy' ? 'F' : 'C') + (preKind === 'boss' ? 'B' : preKind === 'enemy' ? 'F' : 'C'); (A.pairs[pk] ??= []).push(Math.abs(wrapA(ev.dir - prevCastDir)) * DEGM); A.dA.push(Math.abs(wrapA(ev.dir - prevCastDir)) * DEGM);")
src=src.replace("prevCastT = w.t; prevCastDir = ev.dir; prevMvDir = mvDir;","prevCastT = w.t; prevCastDir = ev.dir; prevMvDir = mvDir; prevKind = preKind;")
src=src.replace("foe casts with a foe within +-60 of move in reach=${(100 * a.fwdAvail / Math.max(1, a.fwdAvailN)).toFixed(1)}%`);","foe casts with a foe within +-60 of move in reach=${(100 * a.fwdAvail / Math.max(1, a.fwdAvailN)).toFixed(1)}% | within60 of heading=${(100 * a.hw60 / Math.max(1, a.n)).toFixed(1)}% | dA by pair ${Object.entries(a.pairs).map(([k, v]) => `${k}:${(med(v) ?? 0).toFixed(1)}/n${v.length}`).join(' ')}`);")
assert src.count('hw60')>=4 and 'probeMinutes' in src and "arg('set'" in src
open('m3.ts','w',encoding='utf-8').write(src)
b=src.replace("'../../../../src/","'../src/").replace("'../../../bot.ts'","'./bot.ts'")
open('m3_base.ts','w',encoding='utf-8').write(b)
