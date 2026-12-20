import unreal
RESULT = {}
n = unreal.MaterialExpressionLandscapeGrassOutput()
RESULT['output_all'] = [p for p in dir(n) if not p.startswith('_')][:80]
try:
    RESULT['grass_types_value'] = str(n.get_editor_property('grass_types'))[:200]
except Exception as e:
    RESULT['grass_types_err'] = str(e)[:200]
gi = unreal.GrassInput()
RESULT['grassinput_all'] = [p for p in dir(gi) if not p.startswith('_')][:40]
atools = unreal.AssetToolsHelpers.get_asset_tools()
eal = unreal.EditorAssetLibrary
path = '/Game/Zanka/Landscape/LGT_Zanka'
if eal.does_asset_exist(path):
    eal.delete_asset(path)
try:
    a = atools.create_asset('LGT_Zanka', '/Game/Zanka/Landscape', unreal.LandscapeGrassType, unreal.LandscapeGrassTypeFactory())
    RESULT['lgt_created'] = str(a)
    RESULT['lgt_props'] = [p for p in dir(a) if not p.startswith('_')][:50]
except Exception as e:
    RESULT['lgt_err'] = str(e)[:300]
