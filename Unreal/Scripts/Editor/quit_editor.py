"""変更を全部保存してから、少し待ってエディタを終了する（結果ファイルを書いた後に閉じるため、遅らせる）。"""
import unreal

unreal._zanka_quitting = True   # 命令箱の係は、これ以降は新しい命令を取らない（終了の途中で別の命令が始まらないように）
saved = unreal.EditorLoadingAndSavingUtils.save_dirty_packages(True, True)
state = {'n': 0}


def _tick(delta):
    state['n'] += 1
    if state['n'] == 120:
        unreal.unregister_slate_post_tick_callback(handle)
        unreal.SystemLibrary.execute_console_command(None, 'QUIT_EDITOR')


handle = unreal.register_slate_post_tick_callback(_tick)
RESULT = {'saved_dirty_packages': bool(saved), 'quit': 'after 120 ticks'}
