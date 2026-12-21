import unreal
ar = unreal.AssetRegistryHelpers.get_asset_registry()
out = {}
for cls in ('NiagaraSystem', 'NiagaraEmitter'):
    flt = unreal.ARFilter(class_names=[cls], recursive_classes=True)
    paths = sorted(str(a.package_name) for a in ar.get_assets(flt))
    out[cls] = [p for p in paths if p.startswith('/Niagara') or p.startswith('/Engine') or 'Template' in p][:80]
    out[cls + '_total'] = len(paths)
RESULT = out
