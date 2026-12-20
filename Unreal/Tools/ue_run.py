"""Run a project Python file using the editor's standard `py` console command.

MCP's programmatic tool only orchestrates tool calls. General Unreal Python
instead uses the visible editor console, with output saved inside Evidence.
"""
import base64
import json
from pathlib import Path
import re
import sys
import time
sys.path.insert(0, str(Path(__file__).resolve().parent))
from ue_mcp import Mcp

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

def main():
    path = Path(sys.argv[1]).resolve()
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
            # 入力が途中で切れる（"py /" だけが実行される）ことがあるので、ログで見張って打ち直す
            time.sleep(1.5)
            fresh = b''
            if log.exists() and log.stat().st_size > before:
                with open(log, 'rb') as fh:
                    fh.seek(before); fresh = fh.read()
            if b'SyntaxError' not in fresh:
                break
            print('console input was truncated; retrying', attempt + 1, file=sys.stderr)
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

if __name__ == '__main__':
    sys.exit(main())
