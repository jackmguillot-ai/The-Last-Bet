#!/bin/bash
# Rebuild every Blender asset from the blueprints (run export-blueprints.mjs
# and export-env.cjs first). Logs to $LOG_DIR (default /tmp/lb-build).
set -u
cd "$(dirname "$0")/../.."
PY=${BLENDER_PY:-/home/user/blender-venv/bin/python}
LOG_DIR=${LOG_DIR:-/tmp/lb-build}
mkdir -p "$LOG_DIR"
CHARS=${CHARS:-"dealer widow butcher gent drifter debtor saint kid masque"}
PROPS=${PROPS:-"revolver chamberFrame chamberCylinder chamberHammer chamberCrane turntableBase turntableBoom turntableCarriage bidCup croupierCane roundBlock spentDish roundTin chair sheet deerSkull saint jarThings"}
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
echo "== all done $(date +%T)"
