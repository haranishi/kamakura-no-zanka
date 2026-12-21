"""主な描画用コンソール変数の現在値を読む（読み取りのみ）。"""
import unreal
names = ['r.DynamicGlobalIlluminationMethod', 'r.ReflectionMethod', 'r.Lumen.TraceMeshSDFs', 'r.Lumen.ScreenProbeGather.ScreenTraces',
         'r.Lumen.ScreenProbeGather.ShortRangeAO', 'r.Lumen.ScreenProbeGather.TracingOctahedronResolution',
         'r.Lumen.ScreenProbeGather.DownsampleFactor', 'r.Shadow.Virtual.Enable', 'r.Shadow.Virtual.Cache', 'r.AntiAliasingMethod',
         'r.ScreenPercentage', 'r.Lumen.Reflections.Allow', 'r.SkylightIntensityMultiplier', 'r.Lumen.DiffuseIndirect.Allow',
         'r.LumenScene.SurfaceCache.CardCaptureRefreshFraction', 'r.LumenScene.SurfaceCache.CardCapturesPerFrame', 'r.Nanite', 'r.VolumetricFog',
         'r.SkyLight.RealTimeReflectionCapture', 'r.Lumen.Radiosity.Allow', 'r.Lumen.SkylightLeaking.Intensity']
out = {}
for n in names:
    try:
        out[n] = unreal.SystemLibrary.get_console_variable_float_value(n)
    except Exception as e:
        out[n] = 'ERR'
RESULT = out
print('ZANKA_PY_DONE')
