"""読み取りだけ: Landscape の取り込み・編集に使える関数が Python に出ているかを確かめる。"""
import unreal

lands = sorted(n for n in dir(unreal) if 'landscape' in n.lower())
lc = unreal.Landscape
meths = sorted(m for m in dir(lc) if not m.startswith('_') and any(k in m.lower() for k in ('import', 'heightmap', 'weight', 'layer', 'create', 'export', 'edit')))
subs = sorted(n for n in dir(unreal) if 'subsystem' in n.lower() and any(k in n.lower() for k in ('landscape', 'foliage', 'pcg', 'editor')))
libs = sorted(n for n in dir(unreal) if n.endswith('Library') and any(k in n.lower() for k in ('landscape', 'foliage', 'heightmap', 'texture', 'importer', 'editor', 'level', 'asset', 'mesh')))
RESULT = {'landscape_rest': lands[40:], 'landscape_methods': meths[:80], 'subsystems': subs, 'libraries': libs}
