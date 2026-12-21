"""読み取りだけ: 体の載せ替え・動きの写し替え・戦闘で使う Python の入口を、名前と説明の1行目で一覧にする。
結果は Evidence/tmp/api59.json。エンジンのコードは読まない（実行時に Python から見える公開の名前だけ）。ue_py.sh で流す。"""
import json
import os

import unreal

OUT = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..', 'Evidence', 'tmp', 'api59.json'))
os.makedirs(os.path.dirname(OUT), exist_ok=True)


def names(*needles):
    return sorted(n for n in dir(unreal) if any(k in n.lower() for k in needles))


def members(cls_name):
    cls = getattr(unreal, cls_name, None)
    if cls is None:
        return None
    out = {}
    for m in dir(cls):
        if m.startswith('_'):
            continue
        try:
            doc = (getattr(cls, m).__doc__ or '').strip().splitlines()
        except Exception:
            doc = []
        out[m] = ' / '.join(x.strip() for x in doc[:3])[:300]
    return out


GROUPS = {
    'blendspace': names('blendspace', 'blendsample', 'blendparameter'),
    'retarget': names('ikretarget', 'ikrig', 'retarget'),
    'interchange': [n for n in names('interchange') if any(k in n.lower() for k in ('manager', 'pipeline', 'sourcedata', 'importparam', 'result', 'gltf', 'skeletal', 'anim'))][:80],
    'anim': names('animationlibrary', 'animmontage', 'animnotify', 'animsequencefactory', 'animcomposite', 'rootmotion')[:80],
    'skeleton': names('skeletalmeshsocket', 'skeletalmesheditor', 'skeletonmodifier', 'physicsassetfactory')[:40],
    'ai': names('navmesh', 'navigationsystem', 'aicontroller')[:30],
}
DETAIL = ['BlendSpaceController', 'BlendSpaceLibrary', 'BlendSpace', 'BlendSpace1D', 'BlendSample', 'BlendSpaceFactory1D', 'BlendSpaceFactoryNew',
          'IKRigController', 'IKRigDefinitionFactory', 'IKRetargeterController', 'IKRetargetFactory', 'IKRetargetBatchOperation',
          'RetargetBatchOperationContext', 'IKRetargetOpControllerBase', 'AnimationLibrary', 'AnimMontageFactory', 'AnimMontage',
          'AnimSequence', 'AnimationAsset', 'Skeleton', 'SkeletalMesh', 'SkeletalMeshSocket', 'SkeletalMeshEditorSubsystem',
          'InterchangeManager', 'InterchangeSourceData', 'ImportAssetParameters', 'InterchangeGenericAssetsPipeline',
          'InterchangeGenericAnimationPipeline', 'InterchangeGenericMeshPipeline', 'InterchangeGenericCommonSkeletalMeshesAndAnimationsProperties',
          'EditorAssetLibrary', 'EditorAssetSubsystem', 'AssetToolsHelpers', 'AssetTools', 'AssetImportTask',
          'MaterialEditingLibrary', 'MaterialInstanceConstantFactoryNew', 'EditorActorSubsystem', 'LevelEditorSubsystem', 'EditorLevelLibrary',
          'RecastNavMesh', 'NavMeshBoundsVolume', 'NavigationSystemV1']
for g in ('blendspace', 'retarget'):
    for n in GROUPS[g]:
        if n not in DETAIL:
            DETAIL.append(n)
RESULT = {'engine': unreal.SystemLibrary.get_engine_version(), 'groups': GROUPS, 'classes': {n: members(n) for n in DETAIL}}
json.dump(RESULT, open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('ZANKA_PY_DONE')
