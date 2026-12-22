#!/usr/bin/env python3
"""序幕の戦いの手前から始まる、保存の見本を作る（試験と撮影用。通しで 1〜4 分歩くのを省く）。

使い方: python3 -I Tools/fight_save.py <戦いの id> <出力.json>
  ZK_SAVE_FIXTURE=<出力.json> Tools/story_test.sh <ラベル> 60 1280x720 "2,4,6,8"
座標は書き出した台本（Git の外）から読む。見本にも座標が入るので、Git に入れない。
"""
import json
from pathlib import Path
import sys

fight_id, out = sys.argv[1:]
story = json.loads((Path(__file__).resolve().parents[1]/'Zanka/Content/Zanka/Data/story_prologue.json').read_text())
fights = story['encounters']
ids = [f['id'] for f in fights]
if fight_id not in ids:
    sys.exit('戦いの id は ' + '・'.join(ids))
at = ids.index(fight_id)
p = fights[at]['retry']
Path(out).write_text(json.dumps(dict(
    version=1, beat=fights[at]['after']+'_done', updated_utc='2026-01-01T00:00:00.000Z',
    hero=[p['north']*100, p['east']*100, p['up']*100, (p['bearing']+180)%360-180],  # 向きは ±180 度で書く（読む側が照合する）
    banter_played=[], encounter=fight_id, encounters_cleared=ids[:at])))
