"""Run with exec in the editor. The test actor is removed without saving the map."""
import math
from pathlib import Path
import struct
import zlib

import unreal


N = 253  # Two components on each axis, with an internal seam at 126.
ORIGIN = (-15400.0, 2300.0, 375.0)
SCALE = (87.25, 93.5, 100.0)
FOLDER = "/Game/Zanka/Tests/LandscapeImport"


def _chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))


def _gray_png(width, rows):
    header = struct.pack(">IIBBBBB", width, len(rows), 8, 0, 0, 0, 0)
    pixels = b"".join(b"\x00" + row for row in rows)
    return (b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", header)
            + _chunk(b"IDAT", zlib.compress(pixels)) + _chunk(b"IEND", b""))


def _fixtures(directory):
    directory.mkdir(parents=True, exist_ok=True)
    raw = bytearray()
    grass = []
    for y in range(N):
        row = bytearray()
        for x in range(N):
            hill = 18.0 * math.exp(-((x - 80) ** 2 + (y - 151) ** 2) / 4700.0)
            meters = hill - 2.0 + (6.0 if x >= N - 12 else 0.0)
            raw.extend(struct.pack("<H", 32768 + round(128 * meters)))
            row.append(round(255 * x / (N - 1)))
        grass.append(row)
    dirt = [bytes(255 - value for value in row) for row in grass]
    height = directory / "height_r16.raw"
    height.write_bytes(raw)
    for name, rows in (("Grass", grass), ("Dirt", dirt)):
        (directory / f"mask_{name}.png").write_bytes(_gray_png(N, rows))
    (directory / "short.raw").write_bytes(raw[:-2])
    (directory / "wrong_size.png").write_bytes(_gray_png(N, dirt[:-1]))
    return height


def _layer(name, path):
    layer = unreal.ZankaLandscapeLayerInput()
    layer.set_editor_property("layer_name", name)
    layer.set_editor_property("mask_png_path", str(path))
    layer.set_editor_property("no_weight_blend", False)
    return layer


def _run():
    project = Path(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_dir()))
    directory = project.parent / "Evidence" / "tmp" / "landscape_test"
    height = _fixtures(directory)
    raw = height.read_bytes()
    world = unreal.get_editor_subsystem(unreal.UnrealEditorSubsystem).get_editor_world()
    actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    builder = unreal.ZankaLandscapeBuilder
    layers = [_layer(name, directory / f"mask_{name}.png") for name in ("Grass", "Dirt")]

    def create(path, count, inputs):
        return builder.import_landscape(world, str(path), count, unreal.Vector(*ORIGIN),
                                        unreal.Vector(*SCALE), inputs, None, FOLDER)

    rejected = {}
    for case, path, count, inputs, reason in (
        ("grid", height, N - 1, layers, "126"),
        ("raw", directory / "short.raw", N, layers, "bytes"),
        ("png", height, N, [layers[0], _layer("Dirt", directory / "wrong_size.png")], "PNG"),
    ):
        actor, error = create(path, count, inputs)
        if actor is not None:
            actors.destroy_actor(actor)
            return {"ok": False, "unexpected_import": case}
        rejected[case] = error
        if reason not in error:
            return {"ok": False, "unexpected_error": case, "rejected": rejected}

    landscape, error = create(height, N, layers)
    if landscape is None:
        return {"ok": False, "import_error": error, "rejected": rejected}

    samples = []
    try:
        saved = builder.save_landscape_assets(FOLDER)
        assets = unreal.get_editor_subsystem(unreal.EditorAssetSubsystem)
        exists = all(assets.does_asset_exist(f"{FOLDER}/LI_{name}") for name in ("Grass", "Dirt"))
        for x, y in ((3, 4), (80, 151), (151, 80), (126, 126), (240, 61), (241, 61), (250, 229)):
            value, = struct.unpack_from("<H", raw, 2 * (y * N + x))
            expected = ORIGIN[2] + (value - 32768) * SCALE[2] / 128.0
            # Python folds a bool success flag plus one out parameter into a value or None.
            actual = builder.sample_height_cm(landscape, ORIGIN[0] + x * SCALE[0],
                                               ORIGIN[1] + y * SCALE[1])
            delta = None if actual is None else abs(actual - expected)
            samples.append({"xy": [x, y], "expected_cm": expected, "actual_cm": actual,
                            "error_cm": delta, "ok": delta is not None and delta <= 5.0})
    finally:
        removed = actors.destroy_actor(landscape)
    return {"ok": saved and exists and removed and all(s["ok"] for s in samples),
            "saved": saved, "assets_found": exists, "removed": removed,
            "samples": samples, "rejected": rejected}


RESULT = _run()
