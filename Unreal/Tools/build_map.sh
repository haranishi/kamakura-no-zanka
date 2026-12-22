#!/bin/zsh
# 序幕のほかの地図を、窓を出さずに UE の中で組み立てる。段を並べるとその段だけ、省くと全部を順に流す。
# build_map.sh <地図> [material switch level landscape sky sea trees houses temple hills fill dress plants clutter life fx sets troops collision start probe]
# Blender で書き出し済みのときは ZK_PREBUILT=1。描画距離は ZK_CULL_SCALE で調整する。
# 兵と馬の形は地図に依らないので、先に一度だけ Blender で Studio/blender/build_troops_meshes.py を流しておく。
# 作り直したときと、陣・兵・馬・地面・落ち葉の材質の式を変えたときは、ZK_REIMPORT=1 で取り込み直す。
# レベルを変える段を流したら、最後に grass（草の高さを作り直し、地形と突き合わせる）が自動で付く。
# 光（sky）の強さを変えたら sea と river も流す。水は光を受けず、空の光の強さに合わせて明るさを決めている。
set -eu
if (( $# == 0 )); then
  print -u2 "使い方: build_map.sh <地図> [段…]"
  exit 2
fi
map_id=$1
shift
if [[ "$map_id" == kamakura-escape ]]; then
  print -u2 "序幕はこの道具では組み立てない"
  exit 2
fi

tools=${0:A:h}
steps=$(mktemp -t zk-map.XXXXXXXX)
trap 'rm -f "$steps"' EXIT
python3 - "$tools" "$map_id" "$@" > "$steps" <<'PY'
import json
import math
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys

tools, map_id, *requested = sys.argv[1:]
tools = Path(tools)
root = tools.parent
try:
    runpy.run_path(str(root/'Scripts/Editor/zk_map.py'))['level_name'](map_id)
    scale = float(os.environ.get('ZK_CULL_SCALE', '1'))
    if not math.isfinite(scale) or scale <= 0:
        raise ValueError('ZK_CULL_SCALE は正の数にしてください')
except ValueError as error:
    sys.exit(str(error))

stages = 'level landscape sky sea trees houses temple hills'.split()
scripts = {'material': 'build_landscape_material', 'switch': 'build_map_switch',
           'collision': 'build_collision', 'start': 'setup_play_level', 'probe': 'probe_tags'}
aliases = {'play': 'start', 'setup_play_level': 'start', 'probe_tags': 'probe',
           'landscape_material': 'material', 'smoke': 'fx', 'map_switch': 'switch'}
layers = ['fill', 'dress', 'plants', 'clutter', 'life', 'fx', 'sets', 'troops']
imported = ('fill', 'dress', 'sets', 'troops')
order = ['material', 'switch', *stages, *layers, 'collision', 'start', 'probe']
steps, prep = [], []


def add(script, **params):
    if scale != 1.:
        params['cull_scale'] = scale
    steps.append(dict(script='Scripts/Editor/'+script+'.py', params=dict(map=map_id, **params)))


def clearance():
    # 後から足した草と幹の当たりも、橋や施設の下に残さない。
    add('build_fill', stages=['clearance'])
    add('build_dress', stages=['clearance'])


remake = os.environ.get('ZK_REIMPORT') == '1'
pending = False
for name in requested or order:
    stage = aliases.get(name, name)
    if pending and stage in ('probe', 'start'):
        clearance()
        pending = False
    if stage in (*stages, 'grass'):
        add('build_s1', stages=[stage])
    elif stage in scripts:
        add(scripts[stage], **(dict(rebuild_parent=True) if stage == 'material' and remake else {}))
    elif stage == 'river':
        add('build_fill', stages=['river'])
    elif stage in layers:
        if stage in imported:
            add('import_'+stage, **(dict(reimport=True) if remake and stage in ('sets', 'troops') else {}))
        if stage in ('fill', 'dress', 'plants', 'clutter', 'sets') and stage not in prep:
            prep.append(stage)
        add('build_'+stage, **(dict(materials=True) if remake and stage == 'life' else {}))
    elif stage == 'clearance':
        clearance()
        pending = False
    else:
        sys.exit('不明な段です: ' + name)
    pending |= stage in ('trees', 'plants', 'clutter', 'collision')
if pending:
    clearance()
# 描画ありで保存すると、エンジンが草の高さを描き直すことがある。地形の絵の準備が済む前だと、記録が壊れて株が空に浮く。
if {aliases.get(name, name) for name in requested or order} - {'material', 'switch', 'level', 'grass', 'probe'}:
    add('build_s1', stages=['grass'])

# 段名をすべて検査してから、エディタの起動前に外部計算を済ませる。
for stage in prep:
    if stage in imported:
        if os.environ.get('ZK_PREBUILT') == '1':
            continue
        if stage == 'sets':
            subprocess.run(['node', root/'Studio/export-sets.mjs', '--map', map_id], check=True, stdout=sys.stderr)
            if not (root/'Generated'/map_id/'sets_mesh.json').is_file():
                continue  # 陣も田も無い地図
        blender = (os.environ.get('BLENDER_BIN') or os.environ.get('BLENDER') or shutil.which('blender')
                   or Path(sys.prefix).anchor+'Applications/Blender.app/Contents/MacOS/Blender')
        script = root/'Studio/blender'/('build_'+stage+'_meshes.py')
        cmd = [blender, '--background', '--factory-startup', '--python-exit-code', '1', '--python', script, '--']
    else:
        cmd = [sys.executable, tools/('scatter_'+stage+'.py')]
    subprocess.run([*cmd, '--map', map_id], check=True, stdout=sys.stderr)
json.dump(steps, sys.stdout)
PY
# 海・丘・取り込み・煙の段も材質を作る。描画なしだと 5.9 が断る。
ZK_RENDER=1 "$tools/ue_batch.sh" "map_$map_id" "$steps"
