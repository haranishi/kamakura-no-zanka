"""エディタの中で、プロジェクトの Python ファイルを実行する。

既定は「命令箱」方式: Evidence/inbox/ に命令ファイルを置くだけで、エディタ内の係（Scripts/Editor/inbox_listener.py）が
実行する。マウス・キー入力・前面化を一切使わないので、本人が Chrome などで作業中でも邪魔にならない。
旧方式（--gui）は、MCP で Cmd 欄をクリックして文字を打つ。本物のマウスカーソルを動かし、エディタを最前面に出すので、
係をまだ読み込んでいないエディタに一度だけ入れるとき（inbox_listener.py を --gui で実行）にだけ使う。

使い方: ue_run.py <Unreal/ 配下の .py> [--params '{"キー":値}'] [--gui]    結果は Evidence/python-result.json（標準出力にも出す）
--params は、その命令だけの引数。係が実行の直前に Evidence/params.json へ書く（同時に2本出しても上書きし合わない）。
終了コード: 0=成功 / 1=スクリプトが失敗・結果が出ないまま命令が消えた / 6=命令箱の係が動いていない・待つ間にエディタが終了
"""
import json
from pathlib import Path
import os
import re
import sys
import time
sys.path.insert(0, str(Path(__file__).resolve().parent))

ROOT = Path(__file__).resolve().parents[1]

def dispatch(client, toolset, name, arguments):
    result = client.rpc('tools/call', {'name':'call_tool', 'arguments':{
        'toolset_name':toolset, 'tool_name':name, 'arguments':arguments}})
    if 'error' in result:
        raise RuntimeError(result['error'])
    result = result['result']
    if result.get('isError'):
        raise RuntimeError(result)
    for c in result.get('content', []):
        if c['type'] == 'text':
            return json.loads(c['text'])['returnValue']

def run_gui(path):
    from ue_mcp import Mcp
    path = Path(path).resolve()
    if not path.is_relative_to(ROOT):
        raise ValueError('Only scripts under Unreal/ are accepted')
    output = ROOT/'Evidence'/'python-result.json'
    output.parent.mkdir(exist_ok=True)
    output.unlink(missing_ok=True)
    wrapper = ROOT/'Tools'/'_console_runner.py'
    wrapper.write_text('import json, traceback\nfrom pathlib import Path\n'
        + 'try:\n    _scope = {"__name__": "__main__", "__file__": '+repr(str(path))+'}\n'
        + '    exec(compile(Path('+repr(str(path))+').read_text(), '+repr(str(path))+', "exec"), _scope)\n'
        + '    _result = {"ok": True, "result": _scope.get("RESULT")}\n'
        + 'except Exception:\n    _result = {"ok": False, "error": traceback.format_exc()}\n'
        + 'Path('+repr(str(output))+').write_text(json.dumps(_result, default=str, ensure_ascii=False, indent=2))\n')
    client = Mcp()
    slate = 'SlateInspectorToolset.SlateInspectorToolset'
    windows = json.loads(dispatch(client, slate, 'Windows', {'action':'list'}))
    main_window = next((w for w in windows if w['title'].endswith(' - Unreal Editor')), None)
    if main_window:
        dispatch(client, slate, 'Windows', {'action':'select','index':main_window['index']})
    observer = dispatch(client, slate, 'Observe', {'ref':'','maxDepth':90})
    try:
        # Slate's observer indexes newly visible widgets on its next (~100ms) scan.
        time.sleep(.4)
        snap = dispatch(client, slate, 'Snapshot', {'ref':'','maxDepth':90})
        lines = snap.splitlines()
        console_refs = []
        for index,line in enumerate(lines):
            if 'text "Cmd"' in line:
                for following in lines[index+1:index+12]:
                    match = re.search(r'textbox(?: "(.*?)")? .*?\[ref=(.*?)\]', following)
                    if match:
                        console_refs.append(match.group(2)); break
        if not console_refs:
            raise RuntimeError('No visible Cmd console textbox; inspect editor UI first')
        # Type sends characters into the current selection; it does not replace
        # a prior command. Focus first, then clear the whole editable field.
        assert dispatch(client, slate, 'Click', {'ref':console_refs[-1], 'button':'left','doubleClick':False})
        assert dispatch(client, slate, 'Type', {'ref':console_refs[-1], 'text':'','submit':False})
        assert dispatch(client, slate, 'PressKey', {'key':'Ctrl+A'})
        # Typing replaces the selected text. Never send BackSpace/Delete: if
        # another Slate window steals focus, those keys can delete scene actors.
        log = Path.home()/'Library'/'Logs'/'Unreal Engine'/'ZankaEditor'/'Zanka.log'
        for attempt in range(4):
            before = log.stat().st_size if log.exists() else 0
            try:
                assert dispatch(client, slate, 'Type', {'ref':console_refs[-1], 'text':'py '+str(wrapper),'submit':True})
            except (TimeoutError, OSError) as exc:
                print('editor is busy running the script (%s); waiting for the result file' % type(exc).__name__, file=sys.stderr)
                break
            if not output.exists():
                # Console autocomplete can consume the first Enter after editor
                # startup. Empty text preserves the command and commits it once.
                time.sleep(.25)
                if not output.exists():
                    assert dispatch(client, slate, 'Type', {'ref':console_refs[-1], 'text':'','submit':True})
            # 入力が途中で切れる（"py /" や "p" だけが実行される）ことがあるので、ログで見張って打ち直す。
            # 「Cmd: py …」の行が出ていなければ、命令が実行されていない（"p" だけのときは SyntaxError も出ない）。
            def read_fresh():
                if log.exists() and log.stat().st_size > before:
                    with open(log, 'rb') as fh:
                        fh.seek(before)
                        return fh.read()
                return b''
            time.sleep(1.5)
            fresh = read_fresh()
            if b'Cmd: py ' not in fresh and not output.exists():
                time.sleep(3.0)                      # 編集機が重いだけの場合を考えて、もう一度だけ待つ
                fresh = read_fresh()
            started = (b'Cmd: py ' in fresh) or output.exists()
            if b'SyntaxError' not in fresh and started:
                break
            print('console input was truncated or not executed; retrying', attempt + 1, file=sys.stderr)
            assert dispatch(client, slate, 'Click', {'ref':console_refs[-1], 'button':'left','doubleClick':False})
            assert dispatch(client, slate, 'PressKey', {'key':'Ctrl+A'})
    finally:
        try:
            dispatch(client, slate, 'Unobserve', {'identifier':observer})
        except Exception as exc:
            # A script may intentionally close the editor after saving its result, or keep the editor busy for minutes.
            print('Unobserve skipped (%s)' % type(exc).__name__, file=sys.stderr)
    for _ in range(7200):  # 最長 1 時間（重い取り込み用）
        if output.exists():
            result = json.loads(output.read_text())
            print(json.dumps(result,ensure_ascii=False,indent=2))
            return 0 if result['ok'] else 1
        time.sleep(0.5)
    raise TimeoutError('No Python result; inspect editor console/log')

INBOX = ROOT/'Evidence'/'inbox'


def _alive_age():
    try:
        return time.time() - (INBOX/'listener.alive').stat().st_mtime
    except OSError:
        return None


def _editor_pid_alive():
    """係が書いたエディタの pid が、まだ生きているか。印が無ければ None。"""
    try:
        pid = int((INBOX/'listener.alive').read_text().split()[1])
    except (OSError, ValueError, IndexError):
        return None
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True


def run_inbox(path, params=None):
    """命令ファイルを置いて、結果ファイルが出るのを待つ。画面には一切触らない。"""
    path = Path(path).resolve()
    if not path.is_relative_to(ROOT):
        raise ValueError('Only scripts under Unreal/ are accepted')
    compat = ROOT/'Evidence'/'python-result.json'      # 従来の置き場。互換のため、結果が出たらここへも写す
    compat.parent.mkdir(exist_ok=True)
    INBOX.mkdir(parents=True, exist_ok=True)
    busy = any(INBOX.glob('*.running'))
    age = _alive_age()
    # 係が長い処理で止まっているだけ（.running がある）なら待つ。印がまったく無い・古すぎるなら、読み込まれていない。
    if _editor_pid_alive() is False:
        print('エディタが終了しています（命令箱の係の pid が見つかりません）。Tools/launch_editor.sh で起動してください。', file=sys.stderr)
        return 6
    if not busy and (age is None or age > 60):
        print('命令箱の係が動いていません（エディタ未起動、または起動時に読み込まれていません）。\n'
              '  Tools/launch_editor.sh で起動し直すか、開いているエディタには一度だけ\n'
              '  python3 -I Tools/ue_run.py --gui Scripts/Editor/inbox_listener.py を実行してください。', file=sys.stderr)
        return 6
    # 結果は命令ごとの専用ファイルへ出させる。共通の1枚だと、同時に出した別の命令の結果や前の命令の遅れた結果を読み違える。
    stem = '%d_%d' % (int(time.time() * 1000), os.getpid())
    job = INBOX/(stem + '.job.json')
    output = INBOX/(stem + '.result.json')
    tmp = job.with_name(job.name + '.tmp')
    spec = {'script': str(path), 'output': str(output)}
    if params is not None:
        spec['params'] = params
    tmp.write_text(json.dumps(spec, ensure_ascii=False), encoding='utf-8')
    compat.unlink(missing_ok=True)            # 前回の結果を、今回の結果と見間違えない
    os.replace(tmp, job)                      # 置き換えで出す（係が書きかけを読まないように）
    running = INBOX/(stem + '.running')
    lost = 0
    for tick in range(7200):                  # 最長 1 時間（重い取り込み用）
        if tick % 10 == 9 and not output.exists() and _editor_pid_alive() is False:
            job.unlink(missing_ok=True)       # 待っている間にエディタが終了した（落ちた）。いつまでも待たない。
            for stale in INBOX.glob('*.running'):
                stale.unlink(missing_ok=True)
            print('待っている間にエディタが終了しました。', file=sys.stderr)
            return 6
        if output.exists():
            result = json.loads(output.read_text(encoding='utf-8'))
            compat.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
            output.unlink(missing_ok=True)
            print(json.dumps(result, ensure_ascii=False, indent=2))
            return 0 if result['ok'] else 1
        if not job.exists() and not running.exists():
            lost += 1
            if lost >= 6:                     # 3 秒続けて、命令も実行中の印も結果も無い＝係が結果を出せないまま命令を消した
                print('結果ファイルが出ないまま、命令が消えました（係が結果を書けなかった）。エディタのログで ZANKA_INBOX_ERROR を探してください。', file=sys.stderr)
                return 1
        else:
            lost = 0
        time.sleep(0.5)
    raise TimeoutError('No Python result; inspect editor console/log')


def main():
    import argparse
    ap = argparse.ArgumentParser(add_help=False)
    ap.add_argument('script', nargs='?')
    ap.add_argument('--gui', action='store_true')
    ap.add_argument('--params')
    a = ap.parse_args()
    if not a.script:
        print(__doc__)
        return 2
    if a.gui:
        return run_gui(a.script)
    return run_inbox(a.script, json.loads(a.params) if a.params else None)


if __name__ == '__main__':
    sys.exit(main())
