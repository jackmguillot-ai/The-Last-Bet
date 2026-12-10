#!/bin/bash
# Fetch the MakeHuman base human (CC0 1.0: base mesh, skeleton, weights and
# shape targets) into tools/blender/mh/. The Blender rebuild uses it as the
# anatomy under every character: real skulls, faces and bodies, morphed per
# character (age, sex, muscle, weight and the face's own traits).
set -eu
cd "$(dirname "$0")"
D=mh
MH=https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data
MP=https://raw.githubusercontent.com/makehumancommunity/mpfb2/master/src/mpfb/data
mkdir -p $D/targets
get() { [ -s "$2" ] || curl -sfL --retry 4 -m 120 -o "$2" "$1" || { echo "failed $1"; rm -f "$2"; }; }
get $MH/3dobjs/base.obj $D/base.obj
get $MH/rigs/default.mhskel $D/default.mhskel
get $MH/rigs/default_weights.mhw $D/default_weights.mhw
get $MP/targets/target.json $D/target.json
# macro targets: race x sex x age, and the universal sex x age x muscle x weight
list=()
for r in caucasian african asian; do for g in male female; do for a in child young old; do list+=("macrodetails/$r-$g-$a"); done; done; done
for g in male female; do for a in child young old; do for m in minmuscle averagemuscle maxmuscle; do for w in minweight averageweight maxweight; do
  list+=("macrodetails/universal-$g-$a-$m-$w"); done; done; done; done
for t in "${list[@]}"; do mkdir -p "$D/targets/$(dirname $t)"; echo "$MH/targets/$t.target $D/targets/$t.target"; done > $D/.urls
# detail targets (MPFB's gzipped copies of the same CC0 set)
python3 - "$D" "$MP" >> $D/.urls <<'EOF'
import json, sys, os
D, MP = sys.argv[1], sys.argv[2]
t = json.load(open(os.path.join(D, 'target.json')))
for grp in ['cheek', 'chin', 'nose', 'head', 'mouth', 'eyes', 'forehead', 'neck', 'ears', 'torso', 'stomach', 'eyebrows']:
    for c in t[grp]['categories']:
        names = []
        o = c.get('opposites', {})
        if c.get('has_left_and_right'):
            for k in ('negative-left', 'negative-right', 'positive-left', 'positive-right'):
                if o.get(k): names.append(o[k])
        else:
            for k in ('negative-unsided', 'positive-unsided'):
                if o.get(k): names.append(o[k])
        if not names: names = c['targets']
        for n in names:
            os.makedirs(os.path.join(D, 'targets', grp), exist_ok=True)
            print(f"{MP}/targets/{grp}/{n}.target.gz {D}/targets/{grp}/{n}.target.gz")
EOF
xargs -P 8 -L 1 bash -c '[ -s "$1" ] || curl -sfL --retry 4 -m 120 -o "$1" "$0" || echo "failed $0"' < $D/.urls
echo "mh: $(find $D/targets -type f | wc -l) targets"
