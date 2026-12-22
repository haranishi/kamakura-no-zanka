"""斬られた体が一瞬だけ光る節を、体の親材質へ足す。遊びの側は Flash を 0→1→0 と動かすだけ。

夜の場面は露出が高く、決まった明るさの発光だと体全体が影絵のように白く飛ぶ。露出で割って画面での明るさを一定にし、
輪郭を強く、正面を弱くして、体の形を残す。親材質を作り直すと使う側の参照が古くなるので、節だけを足す。
色や強さを変えたら流し直す。前に足した節は、付けた名前（LABEL）で見分けて取り替える。
"""
import unreal as u

COLOR = (.42, .15, .06)   # 露出を掛けた後の明るさ
EDGE, FRONT = 2.2, .16    # 輪郭への寄り方と、正面の強さ
LABEL = 'hit flash'
NOW = '%s %s %s %s' % (LABEL, COLOR, EDGE, FRONT)


def add(material):
    """付けた・取り替えたときは True、同じ物が付いていれば False。"""
    lib = u.MaterialEditingLibrary
    emissive = u.MaterialProperty.MP_EMISSIVE_COLOR
    master = material.get_base_material()
    last = lib.get_material_property_input_node(master, emissive)
    label = last.get_editor_property('desc') if last else ''
    if label == NOW:
        return False
    if last and not label.startswith(LABEL):
        raise RuntimeError('発光が別の用途で使われています ' + master.get_name())
    for old in list(lib.get_material_expressions(master)):
        if old.get_editor_property('desc').startswith(LABEL):
            lib.delete_material_expression(master, old)

    def node(kind, x, y, **props):
        n = lib.create_material_expression(master, getattr(u, 'MaterialExpression' + kind), x, y)
        n.set_editor_properties(dict(props, desc=NOW))
        return n

    def link(source, target, pin):
        if not lib.connect_material_expressions(source, '', target, pin):
            raise RuntimeError('当たりの合図を接続できません ' + pin)

    color = node('VectorParameter', -900, 800, parameter_name='FlashColor', default_value=u.LinearColor(*COLOR, 1.))
    amount = node('ScalarParameter', -900, 1000, parameter_name='Flash', default_value=0.)
    edge = node('Fresnel', -900, 1100, exponent=EDGE, base_reflect_fraction=FRONT)
    tint, glow = node('Multiply', -650, 850), node('Multiply', -450, 900)
    exposed = node('EyeAdaptationInverse', -250, 900)
    link(color, tint, 'A')
    link(amount, tint, 'B')
    link(tint, glow, 'A')
    link(edge, glow, 'B')
    link(glow, exposed, 'LightValueInput')
    if not lib.connect_material_property(exposed, '', emissive):
        raise RuntimeError('当たりの合図を接続できません ' + master.get_name())
    lib.recompile_material(master)
    if not u.EditorAssetLibrary.save_loaded_asset(master, only_if_is_dirty=False):
        raise RuntimeError('保存失敗 ' + master.get_name())
    return True
