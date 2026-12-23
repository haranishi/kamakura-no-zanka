"""道を走る試験の判定。通し版でも足が止まる坂と柵だけを分け、ほかの引っかかりは見逃さない。"""
from pathlib import Path
import runpy
import unittest

R = runpy.run_path(str(Path(__file__).resolve().parents[1]/'Tools/maps_report.py'))


def cliff(east, north):
    """東へ進むと、東 20〜23 m で 6 m 上がる土手。"""
    return min(6., max(0., (east-20)*2))


def scene(**extra):
    return dict(sites=[dict(id='spawn', east=0., north=0.)], roads=[dict(id='bank-road', xyz_m=[[0, 0, 0], [40, 0, 6]])], **extra)


def log(*lines, done=True):
    text = 'LogZanka: ZANKA_WHERE pos=(0,0,90)\n' + '\n'.join(lines)
    return text + ('\nLogZanka: ZANKA_WALKBOT_DONE points=20 stuck=%d\n' % len(lines) if done else '')


# 記録は UE の cm。X が北、Y が東。
BANK = 'LogZanka: ZANKA_WALKBOT_STUCK index=9/20 at=(0,1880,90) to=(0,2100) hit=Landscape_Test slope=63'


class MapsReport(unittest.TestCase):
    def judge(self, text, height=cliff, **extra):
        return R['judge'](text, scene(**extra), height)

    def test_clean_run_passes(self):
        r = self.judge(log())
        self.assertTrue(r['ok'])
        self.assertEqual((r['stuck'], r['falls'], r['same']), ([], [], []))

    def test_bank_the_web_version_also_refuses_is_counted_apart(self):
        r = self.judge(log(BANK))
        self.assertTrue(r['ok'])
        self.assertEqual((r['stuck'], r['same']), ([], ['bank-road の坂']))

    def test_same_words_on_gentle_ground_fail(self):
        self.assertFalse(self.judge(log(BANK), height=lambda e, n: e*.5)['ok'])

    def test_building_in_front_of_the_bank_fails(self):
        self.assertFalse(self.judge(log(BANK.replace('Landscape_Test', 'Facilities_SM_Gate_Near')))['ok'])

    def test_bank_far_from_the_stop_does_not_excuse_it(self):
        self.assertFalse(self.judge(log(BANK.replace('1880', '300').replace('2100', '500')))['ok'])

    def test_steep_ground_under_a_bridge_does_not_excuse_a_missing_deck(self):
        # 床があれば渡れる所なので、橋の下の岸で止まったら不合格にする。橋の向きは道と同じ東西。
        bridge = dict(east=21.5, north=0., bearing=90., length_m=14., width_m=3.)
        self.assertFalse(self.judge(log(BANK), dressing=dict(bridges=[bridge]))['ok'])

    def test_only_a_fence_drawn_across_the_way_is_counted_apart(self):
        rail = BANK.replace('Landscape_Test', 'Fences_SM_Rail_Near')
        fence = lambda *xy: dict(works=dict(fences=[dict(id='barrier', xy_m=list(xy))]))
        r = self.judge(log(rail), **fence([20, -5], [20, 5]))
        self.assertEqual((r['ok'], r['same']), (True, ['barrier の柵']))
        # 横を通るだけの柵・元のデータに無い柵に当たったら、置き方の誤り。
        self.assertFalse(self.judge(log(rail), **fence([10, 2], [30, 2]))['ok'])
        self.assertFalse(self.judge(log(rail))['ok'])

    def test_unfinished_run_and_falls_fail(self):
        self.assertFalse(self.judge(log(done=False))['ok'])
        self.assertFalse(self.judge(log('LogZanka: ZANKA_SAFE_RETURN reason=fall'))['ok'])

    def test_running_through_a_person_fails(self):
        near = lambda cm: self.judge(log().replace('stuck=0', 'stuck=0 closest_cm=%d' % cm))
        self.assertEqual([(near(cm)['ok'], near(cm)['people']) for cm in (85, 50, 49, 0)], [(True, 85), (True, 50), (False, 49), (False, 0)])
        # 人のいない道と、この値を書かない古い記録は、隔たりを見ない。
        self.assertEqual([(r['ok'], r['people']) for r in (near(-1), self.judge(log()))], [(True, None)]*2)

    def test_people_must_walk_without_touching_jumping_or_floating(self):
        ready = 'LogZanka: ZANKA_PEOPLE ready people=20 bodies=3 routes=4 moving=4'
        line = 'LogZanka: ZANKA_PEOPLE_DONE moved=4 greeted=2 turned=5 blocked=0 overlap=0 shaken=0 stalled=0 jump_cm=6.0 float_cm=3.0 closest_cm=85 bow_cm=52 guard_cm=94'
        self.assertEqual((self.judge(log(ready, line))['ok'], self.judge(log(ready, line))['walkers']), (True, '人 20・歩いた 4・会釈 2'))
        for old, new, name in (('moved=4','moved=0','だれも歩いていない'), ('overlap=0','overlap=1','人どうしの重なり 1 組'),
                               ('shaken=0','shaken=2','左右に震えた人 2'), ('stalled=0','stalled=1','立ち止まったままの人 1'),
                               ('jump_cm=6.0','jump_cm=40.0','1 コマに 40.0cm 動いた'), ('float_cm=3.0','float_cm=30.0','足もとのずれ 30.0cm'),
                               ('bow_cm=52','bow_cm=20','下げた頭が主人公に 20cm まで寄った'),
                               ('guard_cm=94','guard_cm=60','主人公が立つ兵に 60cm まで寄った')):
            r = self.judge(log(ready, line.replace(old, new)))
            self.assertEqual((r['ok'], r['faults']), (False, [name]))
        # 立ち番だけの地図では、だれも歩かなくてよい。
        still = self.judge(log(ready.replace('moving=4','moving=0'), line.replace('moved=4','moved=0')))
        self.assertTrue(still['ok'])

    def test_people_that_failed_to_load_or_never_reported_fail(self):
        ready = 'LogZanka: ZANKA_PEOPLE ready people=20 bodies=3 routes=4 moving=4'
        self.assertEqual(self.judge(log(ready))['faults'], ['人の動きの記録が途中で終わった'])
        self.assertEqual(self.judge(log('LogZanka: Warning: ZANKA_PEOPLE build failed'))['faults'], ['build failed'])
        self.assertTrue(self.judge(log('LogZanka: ZANKA_PEOPLE none'))['ok'])

    def test_wrong_start_fails(self):
        self.assertFalse(self.judge(log().replace('pos=(0,0,90)', 'pos=(900,0,90)'))['ok'])

    def test_limits_match_the_web_version(self):
        source = (Path(__file__).resolve().parents[2]/'dist/valley/kamakura-terrain.js').read_text(encoding='utf-8')
        self.assertIn('KAMAKURA_MAX_WALK_SLOPE_DEG = %g;' % R['LIMIT_DEG'], source)
        self.assertIn('KAMAKURA_SLOPE_WINDOW_M = %g;' % R['WINDOW_M'], source)


if __name__ == '__main__':
    unittest.main()
