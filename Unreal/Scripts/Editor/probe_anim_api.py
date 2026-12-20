"""読み取りだけ: アニメーション関連の Python API（ブレンドスペース・IK リターゲット・ポーズ検索・コントロールリグ）が
どこまで出ているかを調べて、Evidence/tmp/probe_anim_api.json へ書く。ue_py.sh で流す。"""
import json
from pathlib import Path

import unreal


def names(obj, keys=None, limit=300):
    out = sorted(n for n in dir(obj) if not n.startswith('_'))
    if keys:
        out = [n for n in out if any(k in n.lower() for k in keys)]
    return out[:limit]


res = {'engine': unreal.SystemLibrary.get_engine_version()}
res['unreal_blend'] = sorted(n for n in dir(unreal) if 'blendspace' in n.lower() or 'blendsample' in n.lower())
res['BlendSpace'] = names(unreal.BlendSpace)
res['anim_classes'] = sorted(n for n in dir(unreal) if n.startswith('Anim') and any(
    k in n for k in ('Blueprint', 'Montage', 'Composite', 'Factory', 'Library', 'Instance', 'Sequence', 'Notify')))[:120]
res['IK'] = sorted(n for n in dir(unreal) if n.startswith('IK'))[:80]
res['PoseSearch'] = sorted(n for n in dir(unreal) if 'posesearch' in n.lower())[:100]
res['ControlRig'] = sorted(n for n in dir(unreal) if 'controlrig' in n.lower() or 'rigvm' in n.lower())[:80]
res['AnimSequence'] = names(unreal.AnimSequence, ['add', 'set_', 'get_', 'key', 'curve', 'notify', 'rate', 'root', 'additive', 'import'])
res['AnimationLibraries'] = sorted(n for n in dir(unreal) if n.endswith('Library') and 'anim' in n.lower())
res['SkeletalMeshComponent_anim'] = names(unreal.SkeletalMeshComponent, ['anim', 'blend', 'single'])
res['Interchange'] = sorted(n for n in dir(unreal) if 'interchange' in n.lower())[:60]
res['FbxImportUI'] = names(unreal.FbxImportUI)
res['FbxAnimSequenceImportData'] = names(unreal.FbxAnimSequenceImportData)
res['FbxSkeletalMeshImportData'] = names(unreal.FbxSkeletalMeshImportData)

out = Path(unreal.Paths.project_dir()).parent / 'Evidence' / 'tmp'
out.mkdir(parents=True, exist_ok=True)
(out / 'probe_anim_api.json').write_text(json.dumps(res, ensure_ascii=False, indent=1))
print('ZANKA_PY_RESULT wrote probe_anim_api.json keys=%d' % len(res))
print('ZANKA_PY_DONE')
