#!/usr/bin/env python3
"""エディタのビューポートを撮って画像ファイルに保存する（MCP の CaptureViewport）。

使い方: python3 -I Tools/shot.py 出力.png [x y z pitch yaw roll]   （座標は UE の cm・度）
カメラを渡さなければ、いまのビューポートの視点で撮る。
"""
import base64
import json
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from ue_mcp import Mcp

out = Path(sys.argv[1])
args = {'bShowUI': False, 'annotations': {'gridSpacing': 0, 'maxLabelDistance': 0}}
if len(sys.argv) >= 8:
    x, y, z, pitch, yaw, roll = map(float, sys.argv[2:8])
    args['captureTransform'] = {'location': {'x': x, 'y': y, 'z': z},
                                'rotation': {'pitch': pitch, 'yaw': yaw, 'roll': roll}}
m = Mcp()
r = m.rpc('tools/call', {'name': 'call_tool', 'arguments': {
    'toolset_name': 'EditorToolset.EditorAppToolset', 'tool_name': 'CaptureViewport', 'arguments': args}})
res = r.get('result', r)
saved = False
for c in res.get('content', []):
    if c.get('type') == 'text':
        try:
            rv = json.loads(c['text']).get('returnValue', {})
        except Exception:
            print('text:', c['text'][:300]); continue
        img = rv.get('image') if isinstance(rv, dict) else None
        if img and img.get('data'):
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_bytes(base64.b64decode(img['data']))
            saved = True
            print('saved', out, out.stat().st_size, img.get('mimeType'))
        else:
            print('text:', json.dumps(rv, ensure_ascii=False)[:300])
if res.get('isError') or not saved:
    print('NOT SAVED', json.dumps(res, ensure_ascii=False)[:600])
