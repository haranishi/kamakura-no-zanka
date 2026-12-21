"""材質ノードのクラスが Python から使えるかを調べる（読み取りのみ）。"""
import unreal
names = ['MaterialExpressionCustom', 'MaterialExpressionSkyLightEnvMapSample', 'MaterialExpressionSkyAtmosphereLightDirection',
         'MaterialExpressionSkyAtmosphereLightIlluminance', 'MaterialExpressionSkyAtmosphereLightDiskLuminance',
         'MaterialExpressionSkyAtmosphereViewLuminance', 'MaterialExpressionCameraPositionWS', 'MaterialExpressionCameraVectorWS',
         'MaterialExpressionReflectionVectorWS', 'MaterialExpressionVectorParameter', 'MaterialExpressionExponential',
         'MaterialExpressionNormalize', 'MaterialExpressionTransformPosition', 'MaterialExpressionViewSize', 'MaterialExpressionScreenPosition']
out = {n: hasattr(unreal, n) for n in names}
info = {}
if hasattr(unreal, 'MaterialExpressionCustom'):
    c = unreal.MaterialExpressionCustom
    info['custom_props'] = [p for p in dir(c) if not p.startswith('_') and not callable(getattr(c, p, None))][:40]
    info['custom_inputs'] = hasattr(unreal, 'CustomInput')
    info['custom_output_type'] = [x for x in dir(unreal.CustomMaterialOutputType) if x.startswith('CMOT')] if hasattr(unreal, 'CustomMaterialOutputType') else None
RESULT = {'nodes': out, 'info': info}
print('ZANKA_PY_DONE')
