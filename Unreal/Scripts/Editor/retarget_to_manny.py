"""動きを標準の体（Manny）の骨へ写し替える。写し替えの組（IK の資産）は自動で作る。
組の一覧（PACKS）:
  UAL1・UAL2 … Quaternius の Universal Animation Library（Standard・CC0）。Assets/ThirdParty/quaternius/glb/ の GLB（ルートの骨に移動が入った版）を取り込んでから写す。
  Hero       … これまでの主人公（SK_hero）に付けてある動き（Meshy の動きと CMU の写し替え）。腰が根の骨なので、移動は腰に残る。
出力: /Game/Zanka/Anim/Manny/<組>/A_Manny_<動きの名前>、IK の資産は /Game/Zanka/Anim/Rigs/。
params.json: {"only": ["Hero"]} で一部だけ。{"force": true} で取り込みと IK の資産から作り直す。
ue_py.sh か命令箱で流す。結果は Evidence/tmp/retarget_<組>.json。エンジンのコードと付属素材の中身は読まない（体は写し替えの的として渡すだけ）。"""
import json
import os
import traceback

import unreal

eal = unreal.EditorAssetLibrary
atools = unreal.AssetToolsHelpers.get_asset_tools()
reg = unreal.AssetRegistryHelpers.get_asset_registry()
PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
GLB = os.path.join(PROJ, 'Assets', 'ThirdParty', 'quaternius', 'glb')
_pp = os.path.join(PROJ, 'Evidence', 'params.json')
P = json.load(open(_pp, encoding='utf-8')) if os.path.exists(_pp) else {}
MANNY = '/Game/Characters/Mannequins/Meshes/SKM_Manny_Simple'
PACKS = {
    'UAL1': {'glb': 'UAL1_Standard_RM.glb', 'raw': '/Game/Zanka/Anim/UAL/UAL1', 'search': 'UAL1_Standard_RM', 'root_motion': True},
    'UAL2': {'glb': 'UAL2_Standard_RM.glb', 'raw': '/Game/Zanka/Anim/UAL/UAL2', 'search': 'UAL2_Standard_RM', 'root_motion': True},
    'Hero': {'mesh': '/Game/Zanka/Characters/hero/SK_hero', 'raw': '/Game/Zanka/Characters/hero/Anims', 'search': 'A_hero_', 'root_motion': False},
}
RIGS = '/Game/Zanka/Anim/Rigs'
DEST = '/Game/Zanka/Anim/Manny'
result = {'engine': unreal.SystemLibrary.get_engine_version(), 'packs': {}, 'notes': []}


def assets_under(path, cls):
    out = []
    for ad in reg.get_assets_by_path(path, recursive=True):
        if str(ad.asset_class_path.asset_name) == cls:
            out.append(ad)
    return sorted(out, key=lambda a: str(a.asset_name))


def import_pack(pack):
    dest = PACKS[pack]['raw']
    if 'glb' not in PACKS[pack]:
        return dest
    if P.get('force') and eal.does_directory_exist(dest):
        eal.delete_directory(dest)
    if not assets_under(dest, 'AnimSequence'):
        t = unreal.AssetImportTask()
        t.set_editor_property('filename', os.path.join(GLB, PACKS[pack]['glb']))
        t.set_editor_property('destination_path', dest)
        t.set_editor_property('replace_existing', True)
        t.set_editor_property('automated', True)
        t.set_editor_property('save', True)
        atools.import_asset_tasks([t])
    reg.scan_paths_synchronous([dest], True)
    return dest


def rig_assets(pack, source, target):
    """IK の資産 3 つ。そろっていれば使い回し、欠けていれば 3 つとも作り直して自動で組む。"""
    names = ['RTG_%s_to_Manny' % pack, 'IK_%s' % pack, 'IK_Manny_for_%s' % pack]      # 消すときは、参照している側（写し替え役）から
    paths = ['%s/%s' % (RIGS, n) for n in names]
    if all(eal.does_asset_exist(x) for x in paths) and not P.get('force'):
        return eal.load_asset(paths[0]), None
    for x in paths:
        if eal.does_asset_exist(x) and not eal.delete_asset(x):
            raise RuntimeError('古い IK の資産を消せない: ' + x)
    rtg = atools.create_asset(names[0], RIGS, unreal.IKRetargeter, unreal.IKRetargetFactory())
    src_rig = atools.create_asset(names[1], RIGS, unreal.IKRigDefinition, unreal.IKRigDefinitionFactory())
    tgt_rig = atools.create_asset(names[2], RIGS, unreal.IKRigDefinition, unreal.IKRigDefinitionFactory())
    gen = unreal.IKRetargetBatchOperation.auto_generate_retarget_assets(source, target, src_rig, tgt_rig, rtg)
    for a in (src_rig, tgt_rig, rtg):
        eal.save_loaded_asset(a, False)
    return rtg, {'source': str(gen.source_template_name), 'target': str(gen.target_template_name)}


def run(pack, target):
    info = {}
    result['packs'][pack] = info
    dest = import_pack(pack)
    meshes = assets_under(PACKS[pack]['mesh'].rsplit('/', 1)[0], 'SkeletalMesh') if 'mesh' in PACKS[pack] else assets_under(dest, 'SkeletalMesh')
    if 'mesh' in PACKS[pack]:
        meshes = [m for m in meshes if str(m.package_name) == PACKS[pack]['mesh']]
    anims = assets_under(dest, 'AnimSequence')
    info['raw'] = {'path': dest, 'meshes': [str(a.asset_name) for a in meshes], 'skeletons': [str(a.asset_name) for a in assets_under(dest, 'Skeleton')],
                   'anims': len(anims), 'other': sorted({str(a.asset_class_path.asset_name) for a in reg.get_assets_by_path(dest, recursive=True)})}
    if not meshes or not anims:
        info['error'] = '取り込みで体か動きができていない'
        return
    source = meshes[0].get_asset()
    rtg, templates = rig_assets(pack, source, target)
    info['templates'] = templates or 'reused'
    out_dir = '%s/%s' % (DEST, pack)
    if eal.does_directory_exist(out_dir):      # 前の回の写し替え（名前の付け方が違う分も）を残さない
        eal.delete_directory(out_dir)
    inputs = unreal.IKRetargetBatchOperationInputs()
    inputs.search = PACKS[pack]['search']       # 元の名前の頭（取り込みが付けるファイル名など）を A_Manny_ へ
    inputs.replace = 'A_Manny_'
    inputs.assets_to_retarget = anims
    inputs.source_mesh = source
    inputs.target_mesh = target
    inputs.ik_retarget_asset = rtg
    inputs.target_path = out_dir
    inputs.use_source_path = False
    inputs.include_referenced_assets = False
    inputs.overwrite_existing_files = True
    res = unreal.IKRetargetBatchOperation.run_batch_retarget_with_results(inputs)
    done, failed = [], []
    for r in res:
        name = str(r.source_asset.asset_name)
        if r.retargeted_asset.is_valid():
            done.append(str(r.retargeted_asset.package_name))
        else:
            failed.append([name, str(r.status), r.reason])
    info['retargeted'] = len(done)
    info['failed'] = failed
    clips = {}
    for pkg in done:
        anim = eal.load_asset(pkg)
        if anim is None:
            continue
        anim.set_editor_property('enable_root_motion', bool(PACKS[pack]['root_motion']))
        eal.save_loaded_asset(anim, False)
        clips[str(anim.get_name())] = {'path': pkg, 'seconds': round(anim.get_play_length(), 3)}
    info['clips'] = clips


try:
    manny = eal.load_asset(MANNY)
    if manny is None:
        raise RuntimeError('標準の体が無い: ' + MANNY)
    for pack in P.get('only', list(PACKS)):
        result['packs'] = {}
        try:
            run(pack, manny)
        except Exception:
            result['packs'].setdefault(pack, {})['error'] = traceback.format_exc()[-1500:]
        out = os.path.join(PROJ, 'Evidence', 'tmp', 'retarget_%s.json' % pack)
        os.makedirs(os.path.dirname(out), exist_ok=True)
        json.dump(result, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
except Exception:
    result['error'] = traceback.format_exc()[-1500:]
RESULT = {k: (v.get('retargeted'), len(v.get('failed') or []), (v.get('error') or '')[-300:]) for k, v in result['packs'].items()}
RESULT['error'] = result.get('error')
print('ZANKA_PY_DONE')
