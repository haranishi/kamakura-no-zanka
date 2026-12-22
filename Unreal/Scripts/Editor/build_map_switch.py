"""序幕の地形に合わせた草と壁だけを切り替える。"""
import unreal as u

M = u.MaterialEditingLibrary
E = u.EditorAssetLibrary
DEST = '/Game/Zanka/Materials'
NAME = 'MPC_ZankaMap'
KEY = 'Prologue'
FOLIAGE = 'M_PH_FoliageT'
KIT = 'Kit/M_Kit_Tiled'
TAG = 'Zanka map switch'


def save(obj):
    if not E.save_loaded_asset(obj, only_if_is_dirty=False):
        raise RuntimeError('保存失敗 '+obj.get_name())


def collection():
    path = DEST+'/'+NAME
    if E.does_asset_exist(path):
        mpc = E.load_asset(path)
    else:
        mpc = u.AssetToolsHelpers.get_asset_tools().create_asset(
            NAME, DEST, u.MaterialParameterCollection, u.MaterialParameterCollectionFactoryNew())
    if not mpc:
        raise RuntimeError(path)
    scalars = list(mpc.get_editor_property('scalar_parameters'))
    for param in scalars:
        if str(param.get_editor_property('parameter_name')) == KEY:
            if param.get_editor_property('default_value') == 1.:
                return mpc
            break
    else:
        param = u.CollectionScalarParameter()
        param.set_editor_property('parameter_name', KEY)
        scalars.append(param)
    param.set_editor_property('default_value', 1.)
    mpc.set_editor_property('scalar_parameters', scalars)
    if not any(str(p.get_editor_property('parameter_name')) == KEY and
               p.get_editor_property('default_value') == 1. for p in mpc.get_editor_property('scalar_parameters')):
        raise RuntimeError('序幕の既定値を保存できません')
    save(mpc)
    return mpc


def connect(src, dest, pin):
    if not M.connect_material_expressions(src, '', dest, pin):
        raise RuntimeError(dest.get_name()+'.'+pin)


def parameter(mat, nodes, mpc):
    found = [n for n in nodes if isinstance(n, u.MaterialExpressionCollectionParameter)
             and n.get_editor_property('desc') == TAG]
    if found:
        node, = found
    else:
        node = M.create_material_expression(mat, u.MaterialExpressionCollectionParameter, -540, 2160)
        node.set_editor_property('desc', TAG)
    if (node.get_editor_property('collection') != mpc or
            str(node.get_editor_property('parameter_name')) != KEY):
        node.set_editor_property('collection', mpc)
        node.set_editor_property('parameter_name', KEY)
        return node, True
    return node, False


def foliage(mat, nodes, value):
    # 3枚の乗算と静的スイッチを残し、最後に元の葉の輪郭を選べるようにする。
    switch, = [n for n in nodes if isinstance(n, u.MaterialExpressionStaticSwitchParameter)
               and str(n.get_editor_property('parameter_name')) == 'PlantClearance']
    mask, = [n for n in M.get_inputs_for_material_expression(mat, switch)
             if isinstance(n, u.MaterialExpressionMax)]
    prop = u.MaterialProperty.MP_OPACITY_MASK
    output = M.get_material_property_input_node(mat, prop)
    found = [n for n in nodes if isinstance(n, u.MaterialExpressionIf) and n.get_editor_property('desc') == TAG]
    if found:
        select, = found
        if output == select and all(n in M.get_inputs_for_material_expression(mat, select)
                                    for n in (value, switch, mask)):
            return False
    else:
        if output != switch:
            raise RuntimeError('PlantClearance の接続先が違います')
        select = M.create_material_expression(mat, u.MaterialExpressionIf, 120, 650)
        select.set_editor_property('desc', TAG)
    select.set_editor_property('const_b', .5)
    pins = M.get_material_expression_input_names(select)
    for src, index in ((value, 0), (switch, 2), (mask, 4)):
        connect(src, select, pins[index])
    if not M.connect_material_property(select, '', prop):
        raise RuntimeError('草の不透明度を接続できません')
    return True


def weather(mat, nodes, value):
    shader, = [n for n in nodes if isinstance(n, u.MaterialExpressionCustom)
               and n.get_editor_property('description') == 'Rain, bleaching and damp joints']
    code = shader.get_editor_property('code')
    names = list(M.get_material_expression_input_names(shader))
    # 地表からの高さを使うのは wet だけ。木目・色むらと粗さの計算順を保つ。
    off = 'if (Prologue < 0.5) wet = 0.;'
    if off in code and KEY in names and M.get_inputs_for_material_expression(mat, shader)[names.index(KEY)] == value:
        return False
    if off not in code:
        marker = 'float wear ='
        if code.count(marker) != 1 or 'float wet =' not in code.split(marker)[0]:
            raise RuntimeError('壁の汚れの計算を確認できません')
        code = code.replace(marker, off+'\n'+marker)
    if KEY not in names:
        if M.add_custom_input(shader, KEY) != len(names):
            raise RuntimeError('壁の材質に入力を追加できません')
    connect(value, shader, KEY)
    shader.set_editor_property('code', code)
    return True


def install(*parents):
    mpc = collection()
    changed = []
    for name in parents or (FOLIAGE, KIT):
        mat = E.load_asset(DEST+'/'+name)
        if not mat:
            raise RuntimeError(name)
        nodes = list(M.get_material_expressions(mat))
        value, created = parameter(mat, nodes, mpc)
        patch = foliage if name == FOLIAGE else weather
        if patch(mat, nodes, value) or created:
            M.recompile_material(mat)
            save(mat)
            changed.append(name)
    return dict(collection=NAME, updated=changed)


if __name__ == '__main__':
    RESULT = install()
