"""歩く視点が重い原因探し: 景色の中身（メッシュ・インスタンス数・面数・Nanite・材質の透過方式）を表にする（読み取りのみ）。
ue_py.sh で流す（描画なし）。結果は Evidence/tmp/audit_perf_content.json。最後に ZANKA_PY_DONE を出す。
"""
import json
import os
import traceback

import unreal

PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
LEVEL = '/Game/Zanka/Maps/Kamakura_Escape'
les = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
sms = unreal.get_editor_subsystem(unreal.StaticMeshEditorSubsystem)
result = {}


def blend_of(mat):
    """材質（インスタンスなら親をたどって）の透過方式・両面。"""
    seen = 0
    while mat is not None and seen < 8:
        seen += 1
        if isinstance(mat, unreal.Material):
            return str(mat.get_editor_property('blend_mode')).split('.')[-1], bool(mat.get_editor_property('two_sided')), mat.get_name()
        if isinstance(mat, unreal.MaterialInstance):
            mat = mat.get_editor_property('parent')
            continue
        break
    return '?', False, '?'


try:
    result['loaded'] = bool(les.load_level(LEVEL))
    meshes = {}
    comps_total = 0
    for a in eas.get_all_level_actors():
        cls = a.get_class().get_name()
        for c in a.get_components_by_class(unreal.StaticMeshComponent):
            sm = c.get_editor_property('static_mesh')
            if sm is None:
                continue
            comps_total += 1
            n = 1
            if isinstance(c, unreal.InstancedStaticMeshComponent):
                n = int(c.get_instance_count())
            key = sm.get_name()
            e = meshes.get(key)
            if e is None:
                try:
                    tris = int(sms.get_number_verts(sm, 0))   # 面数の目安（頂点数）。get_number_triangles は無い
                except Exception:
                    tris = -1
                try:
                    nan = bool(sm.get_editor_property('nanite_settings').get_editor_property('enabled'))
                except Exception:
                    nan = None
                try:
                    lods = int(sms.get_lod_count(sm))
                except Exception:
                    lods = -1
                mats = []
                for m in sm.static_materials:
                    b, ts, mn = blend_of(m.material_interface)
                    mats.append(f'{b}{"/2side" if ts else ""}:{mn}')
                b = sm.get_bounds().box_extent
                e = {'tris': tris, 'nanite': nan, 'lods': lods, 'mats': mats, 'size_cm': [round(b.x * 2), round(b.y * 2), round(b.z * 2)],
                     'instances': 0, 'comps': 0, 'actor_class': cls, 'actor': a.get_actor_label(), 'tags': [str(t) for t in a.tags],
                     'cast_shadow': bool(c.get_editor_property('cast_shadow')), 'start_cull': int(c.get_editor_property('instance_start_cull_distance')) if isinstance(c, unreal.InstancedStaticMeshComponent) else None,
                     'end_cull': int(c.get_editor_property('instance_end_cull_distance')) if isinstance(c, unreal.InstancedStaticMeshComponent) else None, 'cull_end': float(c.get_editor_property('ld_max_draw_distance')) if hasattr(c, 'ld_max_draw_distance') else None}
                meshes[key] = e
            e['instances'] += n
            e['comps'] += 1
    for e in meshes.values():
        e['total_tris'] = e['instances'] * max(e['tris'], 0)
    result['components'] = comps_total
    result['meshes'] = dict(sorted(meshes.items(), key=lambda kv: -kv[1]['total_tris']))
    result['sum_instances'] = sum(e['instances'] for e in meshes.values())
    result['sum_tris'] = sum(e['total_tris'] for e in meshes.values())
    lands = [a for a in eas.get_all_level_actors() if a.get_class().get_name() == 'Landscape']
    result['landscapes'] = len(lands)
    for ls in lands:
        result['landscape_components'] = len(ls.get_components_by_class(unreal.LandscapeComponent))
    result['lights'] = {}
    for a in eas.get_all_level_actors():
        cn = a.get_class().get_name()
        if 'Light' in cn or 'Cloud' in cn or 'Sky' in cn or 'Fog' in cn or 'PostProcess' in cn:
            result['lights'][cn] = result['lights'].get(cn, 0) + 1
except Exception:
    result['error'] = traceback.format_exc()
out = os.path.join(PROJ, 'Evidence', 'tmp')
os.makedirs(out, exist_ok=True)
json.dump(result, open(os.path.join(out, 'audit_perf_content.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('ZANKA_PY audit done: ' + json.dumps({k: result.get(k) for k in ('loaded', 'components', 'sum_instances', 'sum_tris', 'landscapes', 'error')}, ensure_ascii=False)[:600])
print('ZANKA_PY_DONE')
