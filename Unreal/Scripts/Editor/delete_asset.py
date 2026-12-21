"""資産を1つ消す（使わなくなった物の片づけ用）。params.json の {"asset": "/Game/..."}。レベルが参照していないことを先に確かめる。"""
import json
import os
import unreal

P = json.load(open(os.path.join(unreal.Paths.project_dir(), '..', 'Evidence', 'params.json'), encoding='utf-8'))
path = P['asset']
eal = unreal.EditorAssetLibrary
refs = [str(r) for r in eal.find_package_referencers_for_asset(path, True)] if hasattr(eal, 'find_package_referencers_for_asset') else []
existed = eal.does_asset_exist(path)
deleted = eal.delete_asset(path) if existed and not refs else False
RESULT = {'asset': path, 'existed': existed, 'referencers': refs, 'deleted': bool(deleted)}
print('ZANKA_PY_DONE', RESULT)
