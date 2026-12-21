import json,sys,time
sys.path.insert(0,'tools')
import meshy_v4 as m
for kind in ("multi-image-to-3d","image-to-3d","remesh","rigging"):
    try:
        r=m.api(f"/openapi/v1/{kind}?page_size=8&sort_by=-created_at")
    except SystemExit as e:
        print(kind,"ERR",e); continue
    for t in r if isinstance(r,list) else r.get("result",r):
        print(kind,t.get("id"),time.strftime("%m-%d %H:%M",time.localtime(t.get("created_at",0)/1000)),t.get("status"),t.get("consumed_credits"))
print("balance",m.balance())
