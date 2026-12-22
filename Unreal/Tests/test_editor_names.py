"""UE の中でだけ動くスクリプトに、消えた名前を呼ぶ行が残っていないかを、UE なしで見る。"""
import ast
import builtins
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
EDITOR = ROOT / 'Scripts/Editor'


def names(tree):
    """ファイルのどこかで作っている名前。"""
    made = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Name) and not isinstance(node.ctx, ast.Load):
            made.add(node.id)
        elif isinstance(node, (ast.FunctionDef, ast.ClassDef, ast.ExceptHandler)):
            made.add(node.name)
        elif isinstance(node, ast.arg):
            made.add(node.arg)
        elif isinstance(node, (ast.Import, ast.ImportFrom)):
            made.update((a.asname or a.name).split('.')[0] for a in node.names)
    return made


def unknown(source):
    """ファイルのどこでも作っていない名前。"""
    tree = ast.parse(source)
    made = names(tree) | set(dir(builtins)) | {'__file__', '__name__', '__doc__'}
    return {n.id: n.lineno for n in ast.walk(tree)
            if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Load) and n.id not in made}


def borrowed(source):
    """runpy で読んだほかのファイルから取り出す名前。(ファイル名, 名前, 行) の一覧。"""
    tree, held, found = ast.parse(source), {}, []

    def loaded(node):
        if isinstance(node, ast.Call) and getattr(node.func, 'attr', '') == 'run_path':
            files = [n.value for n in ast.walk(node) if isinstance(n, ast.Constant) and str(n.value).endswith('.py')]
            return Path(files[0]).name if len(files) == 1 else None
    for node in ast.walk(tree):
        if isinstance(node, ast.Assign) and loaded(node.value) and isinstance(node.targets[0], ast.Name):
            held[node.targets[0].id] = loaded(node.value)
    for node in ast.walk(tree):
        if isinstance(node, ast.Subscript) and isinstance(node.slice, ast.Constant):
            file = loaded(node.value) or held.get(getattr(node.value, 'id', None))
            if file:
                found.append((file, node.slice.value, node.lineno))
    return found


class Names(unittest.TestCase):
    def test_every_name_is_made_somewhere(self):
        self.assertEqual(unknown('def f(a):\n    return a+b\n'), {'b': 2})
        for path in sorted(EDITOR.glob('*.py')):
            with self.subTest(path.name):
                self.assertEqual(unknown(path.read_text()), {})

    def test_names_taken_from_another_file_exist_there(self):
        # 枝を合わせると、片方で変えた名前を、もう片方が古い名前のまま取り出す行が残ることがある。
        self.assertEqual(borrowed("t = runpy.run_path(str(R/'S/t.py'))\nt['a'](runpy.run_path('u.py')['b'])\n"),
                         [('t.py', 'a', 2), ('u.py', 'b', 2)])
        files = {p.name: p for folder in ('Tools', 'Scripts', 'Scripts/Editor') for p in (ROOT/folder).glob('*.py')}
        seen = 0
        for path in sorted(files.values()):
            for file, name, line in borrowed(path.read_text()):
                with self.subTest('%s:%d' % (path.name, line)):
                    self.assertIn(name, names(ast.parse(files[file].read_text())))
                seen += 1
        self.assertGreater(seen, 20)


if __name__ == '__main__':
    unittest.main()
