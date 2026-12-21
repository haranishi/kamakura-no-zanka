"""エディタの中で動き続け、Evidence/inbox/ に置かれた命令ファイルを実行する「命令箱」の係。

なぜ要るか: 以前は Tools/ue_run.py が、エディタの Cmd 欄を MCP でクリックして文字を打っていた。そのクリックは
本物のマウスカーソルを動かし、エディタを最前面に出す＝本人が Chrome などで作業中でも奪ってしまう（2026-12-21に実測）。
この係はエディタの中から命令ファイルを読むだけなので、マウス・キー入力・前面化を一切使わない。

読み込み: Tools/launch_editor.sh が起動後に -ExecCmds="py …" で読ませる（-ExecutePythonScript はエディタが終了してしまうので使わない）。すでに開いているエディタには、
`Tools/ue_run.py --gui Scripts/Editor/inbox_listener.py` を一度だけ使う（それ以降は命令箱だけで足りる）。
命令ファイル <id>.job.json = {"script": 実行する .py の絶対パス, "output": 結果JSONの絶対パス}。
生きている印: Evidence/inbox/listener.alive =「時刻 エディタのpid」（約1秒ごとに更新。エディタが長い処理で止まっている間は更新されない）。
"""
import json
import os
import time
import traceback
from pathlib import Path

import unreal

ROOT = Path(os.path.normpath(os.path.join(unreal.Paths.project_dir(), '..')))
INBOX = ROOT / 'Evidence' / 'inbox'
INBOX.mkdir(parents=True, exist_ok=True)

# このファイルを読み直したとき、二重に登録しない。
_old = getattr(unreal, '_zanka_inbox_handle', None)
if _old is not None:
    try:
        unreal.unregister_slate_post_tick_callback(_old)
    except Exception:
        pass
for _f in INBOX.glob('*.running'):          # 前回のエディタが落ちたときの取り残し
    try:
        _f.unlink()
    except OSError:
        pass

STATE = {'beat': 0.0, 'poll': 0.0, 'busy': False}


def _run(spec):
    path = spec['script']
    output = Path(spec['output'])
    try:
        scope = {'__name__': '__main__', '__file__': path}
        exec(compile(Path(path).read_text(encoding='utf-8'), path, 'exec'), scope)
        result = {'ok': True, 'result': scope.get('RESULT')}
    except Exception:
        result = {'ok': False, 'error': traceback.format_exc()}
    tmp = output.with_name(output.name + '.tmp')
    tmp.write_text(json.dumps(result, default=str, ensure_ascii=False, indent=2), encoding='utf-8')
    os.replace(tmp, output)                 # 読む側が書きかけを見ないように、置き換えで出す


def _tick(delta_seconds):
    now = time.time()
    if now - STATE['beat'] >= 1.0:
        STATE['beat'] = now
        try:
            (INBOX / 'listener.alive').write_text('%.3f %d' % (now, os.getpid()))
        except OSError:
            pass
    if STATE['busy'] or now - STATE['poll'] < 0.2:
        return
    STATE['poll'] = now
    jobs = sorted(INBOX.glob('*.job.json'))
    if not jobs:
        return
    STATE['busy'] = True                    # 命令の中でレベルを読み込むと tick が入れ子で呼ばれる。その間は受け付けない。
    running = jobs[0].with_name(jobs[0].name.replace('.job.json', '.running'))
    try:
        spec = json.loads(jobs[0].read_text(encoding='utf-8'))
        os.replace(jobs[0], running)
        _run(spec)
    except Exception:
        print('ZANKA_INBOX_ERROR', traceback.format_exc())
    finally:
        try:
            running.unlink()
        except OSError:
            pass
        STATE['busy'] = False


# 背景でも描画を止めない（止まると、静止画の光の落ち着きが遅れる）。上限は30fpsにして GPU を食いすぎないようにする。
_notes = {}
try:
    _perf = unreal.get_default_object(unreal.EditorPerformanceSettings)
    _perf.set_editor_property('throttle_cpu_when_not_foreground', False)
    _notes['throttle_off'] = True
except Exception as exc:
    _notes['throttle_off'] = 'skipped: %s' % str(exc)[:80]
try:
    unreal.SystemLibrary.execute_console_command(None, 't.MaxFPS 30')
except Exception:
    pass

unreal._zanka_inbox_handle = unreal.register_slate_post_tick_callback(_tick)
RESULT = {'inbox': str(INBOX), 'installed': True, 'notes': _notes}
print('ZANKA_INBOX_READY', RESULT)
