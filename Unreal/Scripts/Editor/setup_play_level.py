"""序幕では往路の先頭、ほかの地図では出発点から歩き始める。"""
import json
from pathlib import Path
import runpy
import traceback

import unreal

ROOT = Path(unreal.Paths.project_dir()).resolve().parent
zk = runpy.run_path(str(ROOT / 'Scripts/Editor/zk_map.py'))
MAP = zk['Map'](ROOT)
les = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
notes = []
result = {'notes': notes}
TAG = 'Zanka:playerstart'


def main():
    if MAP.prologue:
        route = json.loads((MAP.generated / 'route_down_cm.json').read_text(encoding='utf-8'))
        p0, yaw = route['points'][0], float(route['start_yaw_deg'])
    else:
        p0, yaw = zk['player_start'](MAP.scene())
    world = MAP.open_level()
    result['loaded'] = True
    land = next((a for a in eas.get_all_level_actors() if a.get_class().get_name() == 'Landscape'), None)
    z_ground = zk['sample_height_cm'](land, p0['x'], p0['y']) if land is not None else None
    if z_ground is None and not MAP.prologue:
        raise RuntimeError('出発点の地面の高さを取得できません')
    result['ground_z_cm'] = z_ground
    # 前の出発点を消す
    removed = 0
    for a in eas.get_all_level_actors():
        if TAG in [str(t) for t in a.tags]:
            eas.destroy_actor(a)
            removed += 1
    result['removed_old'] = removed
    z = (z_ground if z_ground is not None else p0['z']) + 120.0   # 地面から少し上（カプセルの半分の高さ程度）
    ps = eas.spawn_actor_from_class(unreal.PlayerStart, unreal.Vector(p0['x'], p0['y'], z), unreal.Rotator(roll=0, pitch=0, yaw=yaw))
    ps.set_actor_label('PlayerStart_Toge' if MAP.prologue else 'PlayerStart_' + MAP.name)
    ps.tags = [TAG]
    result['player_start'] = {'x': p0['x'], 'y': p0['y'], 'z': z, 'yaw': yaw}
    # ゲームモード（ワールド設定で上書き）
    gm = getattr(unreal, 'ZankaGameMode', None)
    if gm is None and not MAP.prologue:
        raise RuntimeError('ZankaGameMode がまだありません')
    if gm is None:
        notes.append('ZankaGameMode がまだ無い（ビルドが要る）')
    else:
        ws = world.get_world_settings()
        ws.set_editor_property('default_game_mode', gm)
        result['game_mode'] = str(ws.get_editor_property('default_game_mode'))
    result['saved'] = bool(les.save_current_level())
    if not result['saved']:
        raise RuntimeError('レベルを保存できません: ' + MAP.level)


RESULT = result
try:
    main()
except Exception:
    notes.append('致命: ' + traceback.format_exc()[-900:])
    raise
finally:
    out = ROOT / 'Evidence/tmp'
    out.mkdir(parents=True, exist_ok=True)
    (out / 'setup_play_level_result.json').write_text(json.dumps(result, ensure_ascii=False, indent=1, default=str), encoding='utf-8')
    print('ZANKA_PY_RESULT ' + json.dumps(result, ensure_ascii=False, default=str)[:600])
    print('ZANKA_PY_DONE')
