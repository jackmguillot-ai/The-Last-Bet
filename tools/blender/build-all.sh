#!/bin/bash
# Rebuild every Blender asset from the blueprints (run export-blueprints.mjs
# and export-env.cjs first). Logs to $LOG_DIR (default /tmp/lb-build).
# CHARS= / PROPS= (set but empty) skip that half.
set -u
cd "$(dirname "$0")/../.."
PY=${BLENDER_PY:-/home/user/blender-venv/bin/python}
LOG_DIR=${LOG_DIR:-/tmp/lb-build}
mkdir -p "$LOG_DIR"
CHARS=${CHARS-"dealer widow butcher gent drifter debtor saint kid masque"}
PROPS=${PROPS-"revolver chamberFrame chamberCylinder chamberHammer chamberCrane turntableBase turntableBoom turntableCarriage bidCup croupierCane roundBlock spentDish roundTin chair sheet deerSkull saint jarThings rigHelmet rigYoke rigAntenna shellCup glassEye skullBowl shellMat"}
for c in $CHARS; do
  echo "== char $c $(date +%T)"
  "$PY" tools/blender/char.py "$c" --preview="$LOG_DIR/$c.png" > "$LOG_DIR/$c.log" 2>&1 || echo "FAILED $c"
  grep -E "^\[.*wrote" "$LOG_DIR/$c.log"
done
for p in $PROPS; do
  echo "== prop $p $(date +%T)"
  "$PY" tools/blender/char.py "$p" --prop --preview="$LOG_DIR/prop_$p.png" > "$LOG_DIR/prop_$p.log" 2>&1 || echo "FAILED $p"
  grep -E "^\[.*wrote" "$LOG_DIR/prop_$p.log"
done
# pack the material maps the game loads (half-res lossy RGB); char.py writes
# them full-res RGBA, four or five times the size
ids="$CHARS"; for p in $PROPS; do ids="$ids prop_$p"; done
if [ -n "${ids// /}" ]; then
  echo "== repack material maps $(date +%T)"
  "$PY" tools/blender/repack_m.py $ids > "$LOG_DIR/repack_m.log" 2>&1 || echo "FAILED repack_m"
  grep -E "^\[.* m [0-9]+" "$LOG_DIR/repack_m.log"
fi
echo "== all done $(date +%T)"
