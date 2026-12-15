# sh qa_strip.sh <dir> <name> <start> <end> <step> [cols]   (QA lane: montage consecutive frames)
d=$1; n=$2; s=$3; e=$4; st=$5; c=${6:-6}
fs=""; for i in $(seq $s $st $e); do fs="$fs $d/f_$(printf %05d $i).jpg"; done
python qa_mont.py "$(dirname $d)/strip_$(basename $d)_$n.jpg" $c 400 $fs
