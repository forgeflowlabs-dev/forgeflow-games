#!/bin/sh
# identity reference sheets for the xAI edits: Edge renders of each look's GLB (dark bg like the dsl refs), 4 panels
# usage: sh tools/make_refs.sh <look_id> ...   -> shots/ref_<look>_*.png + images/_work/refs/ref_<look>.png
set -e
export PYTHONIOENCODING=utf-8
for look in "$@"; do
  fid=${look%%_*}; base=../vale_meshy_fighters_A/build/_${fid}_v5a/${fid}_2k.glb
  case $look in *_base) m=$base;; *) m=$look.glb;; esac
  python -I tools/render_views.py $m ref_$look --clipsfrom $base --bg 2b2e33 \
    --views "full:clip=idle_lobby&t=0.3&yaw=20&cam=full&d=4.6&ty=1.15;full2:clip=idle&t=0.3&yaw=-35&cam=full&d=4.6&ty=1.15;back:clip=idle&t=0.3&yaw=160&cam=full&d=4.6&ty=1.15;face:clip=idle_lobby&t=0.3&yaw=15&cam=face"
  python -I -c "
from PIL import Image
import sys
L=sys.argv[1]; ims=[Image.open(f'shots/ref_{L}_{v}.png').convert('RGB') for v in ('full','full2','back','face')]
S=Image.new('RGB',(sum(i.width for i in ims),ims[0].height)); x=0
for i in ims: S.paste(i,(x,0)); x+=i.width
S.save(f'images/_work/refs/ref_{L}.png')" $look
done
