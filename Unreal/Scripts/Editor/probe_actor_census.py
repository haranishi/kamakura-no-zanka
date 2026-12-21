"""レベル内のアクターを、クラスとラベルの先頭で数える（読み取りのみ）。"""
import collections
import re
import unreal

cnt = collections.Counter()
inst = {}
for a in unreal.EditorLevelLibrary.get_all_level_actors():
    cn = a.get_class().get_name()
    lab = re.sub(r'[_\d]+$', '', a.get_actor_label())[:28]
    cnt[(cn, lab)] += 1
    comps = a.get_components_by_class(unreal.InstancedStaticMeshComponent)
    n = 0
    for c in comps:
        try:
            n += c.get_instance_count()
        except Exception:
            pass
    if n:
        inst[(cn, lab)] = inst.get((cn, lab), 0) + n
rows = sorted(cnt.items(), key=lambda kv: -kv[1])
RESULT = [{'class': k[0], 'label': k[1], 'actors': v, 'instances': inst.get(k, 0)} for k, v in rows[:40]]
print('ZANKA_PY_DONE')
