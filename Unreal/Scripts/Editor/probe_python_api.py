"""読み取りだけ: エディタの Python から見える Landscape / 植生 / 空 / 撮影まわりの API を一覧にする。"""
import unreal

def names(*needles):
    out = []
    for n in dir(unreal):
        low = n.lower()
        if any(k in low for k in needles):
            out.append(n)
    return sorted(out)

RESULT = {
    'engine': unreal.SystemLibrary.get_engine_version(),
    'landscape': names('landscape'),
    'pcg': names('pcg')[:60],
    'vegetation': names('vegetation', 'foliage')[:60],
    'sky': names('skyatmosphere', 'volumetriccloud', 'exponentialheightfog', 'skylight', 'directionallight'),
    'capture': names('screenshot', 'highres', 'scenecapture')[:40],
}
