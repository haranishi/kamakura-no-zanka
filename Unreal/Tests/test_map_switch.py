"""エディタなしで材質の接続と再適用の範囲を確認する。"""
from pathlib import Path
import runpy
import sys
import unittest
from unittest.mock import Mock, patch

SCRIPT = Path(__file__).resolve().parents[1]/'Scripts/Editor/build_map_switch.py'


class Node:
    def __init__(self, **props):
        self.props = dict(desc='', **props)
        self.links = {}

    def get_editor_property(self, name):
        return self.props.get(name)

    def set_editor_property(self, name, value):
        self.props[name] = value
        if name == 'inputs':
            self.links.clear()


class Switch(unittest.TestCase):
    def setUp(self):
        u = self.ue = Mock()
        for name in ('CollectionParameter','Max','If','StaticSwitchParameter','Custom'):
            setattr(u,'MaterialExpression'+name,type(name,(Node,),{}))
        u.CollectionScalarParameter = Node
        with patch.dict(sys.modules, unreal=u):
            self.api = runpy.run_path(str(SCRIPT))
        self.mpc = Node(scalar_parameters=[])
        self.assets = {}
        self.saved = []
        e = u.EditorAssetLibrary
        e.load_asset.side_effect = self.assets.get
        e.does_asset_exist.side_effect = self.assets.__contains__
        e.save_loaded_asset.side_effect = self.save
        self.factory = u.AssetToolsHelpers.get_asset_tools.return_value.create_asset
        self.factory.side_effect = self.create
        self.graph = graph = u.MaterialEditingLibrary
        graph.get_material_expressions.side_effect = lambda m: m.nodes
        graph.create_material_expression.side_effect = self.add
        graph.get_inputs_for_material_expression.side_effect = lambda m,n: list(n.links.values())
        graph.get_material_property_input_node.side_effect = lambda m,p:m.output
        graph.get_material_expression_input_names.side_effect = lambda n: (
            [p.props['input_name'] for p in n.props['inputs']]
            if isinstance(n, u.MaterialExpressionCustom) else ['A','B','gt','eq','lt'])
        graph.add_custom_input.side_effect = self.add_input
        graph.connect_material_expressions.side_effect = self.connect
        graph.connect_material_property.side_effect = self.output
        self.leaf = u.MaterialExpressionMax()
        self.branch = u.MaterialExpressionStaticSwitchParameter(parameter_name='PlantClearance')
        self.branch.links = {'True':Node(),'False':self.leaf}
        self.grass = self.parent('FOLIAGE',[self.leaf, self.branch])
        self.grass.output = self.branch
        self.kit = self.parent('KIT',[])
        self.rebuild_weather()

    def parent(self, key, nodes):
        mat = Node()
        mat.nodes = nodes
        self.assets[self.api['DEST']+'/'+self.api[key]] = mat
        return mat

    def rebuild_weather(self):
        self.before = dict(Pos=Node(),Ground=Node(),Albedo=Node(),Packed=Node())
        self.weather = self.ue.MaterialExpressionCustom(
            description='Rain, bleaching and damp joints',
            inputs=[Node(input_name=key) for key in self.before],
            code='float wet = base;\nfloat wear = wearBase;\nreturn wet;')
        self.weather.links.update(self.before)
        self.kit.nodes.append(self.weather)

    def create(self, name, folder, cls, factory):
        self.assets[folder+'/'+name] = self.mpc
        return self.mpc

    def save(self, obj, **kwargs):
        self.saved.append(obj)
        return True

    @staticmethod
    def add(mat, cls, x, y):
        node = cls()
        mat.nodes.append(node)
        return node

    @staticmethod
    def add_input(node, name):
        pins = node.props['inputs']
        pins.append(Node(input_name=name))
        return len(pins)-1

    @staticmethod
    def connect(src, output, dst, name):
        dst.links[name] = src
        return True

    def output(self, node, output, prop):
        self.grass.output = node
        return True

    def test_defaults_reuse_and_full_opacity_path(self):
        self.api['install']()
        param, = self.mpc.props['scalar_parameters']
        self.assertEqual((param.props['parameter_name'],param.props['default_value']),('Prologue',1.))
        self.assertEqual(self.grass.output.links['gt'],self.branch)
        self.assertEqual(self.grass.output.links['lt'],self.leaf)
        self.assertEqual(self.grass.output.links['A'].props['collection'],self.mpc)
        self.assertEqual(self.grass.output.props['const_b'],.5)
        self.assertIn('if (Prologue < 0.5) wet = 0.;',self.weather.props['code'])
        self.assertEqual(self.weather.links,dict(self.before, Prologue=self.kit.nodes[-1]))
        self.assertFalse(self.api['install']()['updated'])
        self.graph.add_custom_input.assert_called_once_with(self.weather,'Prologue')
        self.assertEqual(self.factory.call_count,1)
        self.assertEqual(self.saved,[self.mpc,self.grass,self.kit])

    def test_rebuilt_weather_reuses_parameter(self):
        self.api['install']()
        value = self.weather.links['Prologue']
        self.kit.nodes.remove(self.weather)
        self.rebuild_weather()
        self.api['install'](self.api['KIT'])
        self.assertIs(self.weather.links['Prologue'],value)
        self.assertEqual(len(self.kit.nodes),2)
        self.assertFalse(self.api['install']()['updated'])

    def test_unknown_graph_refused(self):
        self.grass.output = Node()
        with self.assertRaisesRegex(RuntimeError,'PlantClearance'):
            self.api['install']()
        self.assertNotIn(self.grass,self.saved)


if __name__ == '__main__':
    unittest.main()
