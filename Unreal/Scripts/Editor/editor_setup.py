"""撮影前の編集画面の準備: 背面でも間引かず、透視ビューを実時間描画にする。エディタを起動し直すたびに 1 回流す。"""
import unreal
res = {}
try:
    s = unreal.get_default_object(unreal.EditorPerformanceSettings) if hasattr(unreal, 'get_default_object') else unreal.EditorPerformanceSettings.get_default_object()
    for k in ('throttle_cpu_when_not_foreground',):
        try:
            s.set_editor_property(k, False)
            res[k] = False
        except Exception as e:  # noqa
            res[k] = 'err ' + str(e)[:80]
except Exception as e:  # noqa
    res['perf_settings'] = 'err ' + str(e)[:120]
try:
    res['realtime'] = unreal.ZankaSceneTools.set_perspective_viewport_realtime(True)
except Exception as e:  # noqa
    res['realtime'] = 'err ' + str(e)[:120]
RESULT = res
