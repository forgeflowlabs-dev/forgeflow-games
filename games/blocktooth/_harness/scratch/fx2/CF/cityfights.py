import re,sys
for f in sys.argv[1:]:
    cur=None; rows=[]
    for line in open(f,encoding='utf-8'):
        m=re.match(r'\s+(\w+)/(\w+)\s+early draft',line)
        if m: cur=m.group(1)+'/'+m.group(2)
        m=re.search(r'city lock \d+ spawn (\d+) kill (\d+)',line)
        if m and cur: rows.append((cur,int(m.group(2))-int(m.group(1)))); cur=None
    print(f, ' '.join('%s %d'%r for r in rows))
    by={}
    for k,v in rows: by.setdefault(k.split('/')[0],[]).append(v)
    print('  per titan:', {k:sorted(v) for k,v in by.items()})
