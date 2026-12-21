#!/usr/bin/env python3
"""盲検の採点。使い方: python3 -I Tools/photoreal_score.py <key.json> <answer.md>...
各 answer.md は {"cells":[{"id","p_real","verdict","tells":[]}],"common_cg_tells":[]} の JSON（前後に文があってもよい）。
出力: 判定者ごとの正答数・「実写」と答えた確率の平均（実写の写真／UEの静止画）と、UEの静止画ごとの確率・指摘の多い順。"""
import collections
import json
import re
import sys


def load(path):
    text = open(path, encoding='utf-8').read()
    m = re.search(r'\{.*"cells".*\}', text, re.S)
    if not m:
        raise ValueError('JSON が見つからない: ' + path)
    blob = m.group(0)
    # 最後の閉じ括弧まで（後ろに説明文があっても拾えるように）
    depth, end = 0, None
    for i, ch in enumerate(blob):
        depth += ch == '{'
        depth -= ch == '}'
        if depth == 0:
            end = i + 1
            break
    return json.loads(blob[:end])


def main():
    key = json.load(open(sys.argv[1], encoding='utf-8'))
    per_name = collections.defaultdict(list)
    tells = collections.Counter()
    rows = []
    for path in sys.argv[2:]:
        d = load(path)
        ok = n = 0
        real_p, ue_p = [], []
        for c in d['cells']:
            k = key.get(c['id'])
            if not k:
                continue
            p = float(c['p_real'])
            is_real = k['kind'] == 'real'
            n += 1
            ok += (p >= 50) == is_real
            (real_p if is_real else ue_p).append(p)
            if not is_real:
                per_name[k['name']].append(p)
                for t in c.get('tells', []):
                    tells[t.strip().lower()] += 1
        rows.append((path.split('/')[-2][:34], ok, n, sum(real_p) / max(1, len(real_p)), sum(ue_p) / max(1, len(ue_p))))
    print('判定者の回ごとの結果（正答 / 枚数・実写の平均 p_real・UEの平均 p_real）')
    for r in rows:
        print('  %-34s %d/%d  実写 %.0f  UE %.0f' % r)
    print('UEの静止画ごとの p_real（判定者をならした値）')
    for name, ps in sorted(per_name.items()):
        print('  %-22s %s  平均 %.1f' % (name, ' '.join('%g' % p for p in ps), sum(ps) / len(ps)))
    print('UEと判定した理由（多い順・上位14）')
    for t, c in tells.most_common(14):
        print('  %2d  %s' % (c, t))


if __name__ == '__main__':
    main()
