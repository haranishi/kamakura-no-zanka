"""序幕のレベルを遊べる状態にする: 出発点（PlayerStart）を峠の位置へ置き、ゲームモードを ZankaGameMode にする。
何度でも流せる（前に置いた PlayerStart はタグ Zanka:playerstart で消す）。ue_py.sh で流す（描画なし）。
入力: Generated/kamakura-escape/route_down_cm.json の先頭（x=北cm, y=東cm, z=上cm）と start_yaw_deg。
"""
import json
import os
import traceback

import unreal

PROJ = os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..'))
GEN = os.path.join(PROJ, 'Generated', 'kamakura-escape')
LEVEL = '/Game/Zanka/Maps/Kamakura_Escape'
les = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
eas = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
notes = []
result = {'notes': notes}
TAG = 'Zanka:playerstart'


def main():
    route = json.load(open(os.path.join(GEN, 'route_down_cm.json'), encoding='utf-8'))
    p0 = route['points'][0]
    yaw = float(route['start_yaw_deg'])
    ok = les.load_level(LEVEL)
    result['loaded'] = bool(ok)
    # 前の出発点を消す
    removed = 0
    for a in eas.get_all_level_actors():
        if TAG in [str(t) for t in a.tags]:
            eas.destroy_actor(a)
            removed += 1
    result['removed_old'] = removed
    # 地面の高さ
    land = next((a for a in eas.get_all_level_actors() if a.get_class().get_name() == 'Landscape'), None)
    z_ground = None
    if land is not None:
        z_ground = unreal.ZankaLandscapeBuilder.sample_height_cm(land, p0['x'], p0['y'])
    result['ground_z_cm'] = z_ground
    z = (z_ground if z_ground is not None else p0['z']) + 120.0   # 地面から少し上（カプセルの半分の高さ程度）
    ps = eas.spawn_actor_from_class(unreal.PlayerStart, unreal.Vector(p0['x'], p0['y'], z), unreal.Rotator(roll=0, pitch=0, yaw=yaw))
    ps.set_actor_label('PlayerStart_Toge')
    ps.tags = [TAG]
    result['player_start'] = {'x': p0['x'], 'y': p0['y'], 'z': z, 'yaw': yaw}
    # ゲームモード（ワールド設定で上書き）
    gm = getattr(unreal, 'ZankaGameMode', None)
    if gm is None:
        notes.append('ZankaGameMode がまだ無い（ビルドが要る）')
    else:
        ws = unreal.EditorLevelLibrary.get_editor_world().get_world_settings()
        ws.set_editor_property('default_game_mode', gm)
        result['game_mode'] = str(ws.get_editor_property('default_game_mode'))
    result['saved'] = bool(les.save_current_level())


try:
    main()
except Exception:
    notes.append('致命: ' + traceback.format_exc()[-800:])
out = os.path.join(PROJ, 'Evidence', 'tmp')
os.makedirs(out, exist_ok=True)
with open(os.path.join(out, 'setup_play_level_result.json'), 'w', encoding='utf-8') as f:
    json.dump(result, f, ensure_ascii=False, indent=1, default=str)
print('ZANKA_PY_RESULT ' + json.dumps(result, ensure_ascii=False, default=str)[:600])
print('ZANKA_PY_DONE')
