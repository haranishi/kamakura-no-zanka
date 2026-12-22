"""時刻別の初期値。画を確認するときは params で個別に調整する。"""
import math


def daylight(sun, hemi, fog, sun_color, fill_color, fog_color, hill_color):
    # 空の光は、太陽に照らされた大気の明るさに掛ける倍率。1 が自然な強さで、日陰が読める 2 倍までにする。
    # 夕暮れの序幕で使う 12 を昼に合わせて増やすと、影が消えて景色が白く抜ける。
    ratio = sun / .85
    return dict(sun_intensity=round(12 * ratio, 2),
                skylight_intensity=round(2 * hemi, 2),
                exposure_ev=round(10 + math.log2(ratio), 2),
                fog_density=round(fog / .03, 5),
                haze_per_m=fog,  # 地図の外の地面にだけ掛ける霞
                # 日陰と日なたの差を詰める割合。1 のままだと、日陰の馬や人が黒くつぶれる。
                shadow_contrast=.6,
                sun_color=sun_color, fill_color=fill_color, fog_color=fog_color, hill_color=hill_color,
                ground_color=(.13, .175, .045))  # 地図の外に続く野山。草地と林の間の色


LOOKS = {
    # 序幕を組み直す既存の手順では、確定前の値を変えない。
    'dusk': dict(sun_intensity=10., skylight_intensity=1., exposure_ev=10., fog_density=.012,
                 fill_color=(140, 120, 200),
                 # 空の光が物に遮られるかを調べる距離。既定の 200m だと、その先の林だけが空の光をまともに受けて黄緑に光る。
                 sky_reach_m=800.),
    'morning': daylight(2.6, 1., .00012, (255, 230, 191), (185, 207, 231), (196, 216, 232), (.19, .27, .31)),
    'noon': daylight(2.8, 1.2, .00010, (255, 241, 214), (208, 225, 242), (207, 224, 234), (.24, .34, .36)),
    'golden': daylight(4.2, 1.28, .00011, (255, 208, 140), (179, 197, 234), (183, 198, 216), (.18, .23, .26)),
}


def look_for(atm, params, prologue=False):
    time = atm.get('time') or 'dusk'
    look = dict(LOOKS[time])
    preset = atm.get('preset') or {}
    turn = (atm.get('sun') or {}).get('turn_deg', 0.)
    look.update(sun_azimuth_deg=(250. + turn) % 360., sun_elevation_deg=3.,
                sun_source_angle=.6, fill_pitch_deg=38., fill_intensity=1.5,
                fog_falloff=.15, tree_cull_cm=0.)
    if not prologue:
        for key in ('sun_azimuth_deg', 'sun_elevation_deg'):
            look[key] = atm.get(key, preset.get(key, look[key]))
        # 霧の濃さは地図のデータを使う。山あいの隠れ谷は、開けた地図の 10 倍濃い。
        look['haze_per_m'] = preset.get('fogDensity') or look.get('haze_per_m')
    look.update(params)
    if prologue:
        look['sun_azimuth_deg'] = (250. + turn) % 360.
        look['fill_color'] = LOOKS['dusk']['fill_color']
    # UE の補正値は正で明るくなる。日中は EV を上げた分だけ補正を下げる。
    bias = look['exposure_ev'] if time == 'dusk' else 10. - (look['exposure_ev'] - 10.)
    look['auto_exposure_bias'] = bias if prologue else params.get('auto_exposure_bias', bias)
    return look


def linear(code):
    """#rrggbb を、材質の計算に使う線形の値へ直す。"""
    return [v / 12.92 if v <= .04045 else ((v + .055) / 1.055) ** 2.4
            for v in (int(code[k:k + 2], 16) / 255 for k in (1, 3, 5))]


def white_sky(sun_color):
    """太陽の色を打ち消して、同じ明るさの白い光で照らした空にする倍率。"""
    light = [(c / 255) ** 2.2 for c in sun_color]
    level = sum(a * b for a, b in zip(light, (.2126, .7152, .0722)))
    return [level / c for c in light]


def sea_height_cm(sea):
    for key in ('level_m', 'height_m', 'water_elev_m', 'elevation_m', 'up'):
        if key in sea:
            return float(sea[key]) * 100.
    return 0.
