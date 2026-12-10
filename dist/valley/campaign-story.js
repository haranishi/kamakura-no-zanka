// campaign-story.js — 通し版の物語データ（data層）。筋と守ることは .kiro/specs/campaign-through/story-outline.md。
// 台詞は一画面40字以内（試験が見る）。語り（who:'narrator'）は kind を持つ：'history'＝史実（生成りの字・出典の範囲だけ）、'fiction'＝創作（朱の字）。
// ref はオープニングの語り（opening-data.js の lines）を名前で引く。when は保存した選択で行・人を選ぶ（kamakura-story.js が読む）。
// 目的の位置は place（地図の meta.places の名前）か en（東・北のメートル）。offset は place からのずれ。at は話し相手の、目的の位置からのずれ。
// 実在の人物（時行・直義・尊氏）に台詞を作らない。「門を離れた」謎の答え（泣いている子）は第一章の結末だけで明かす。
const freeze = o => { for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v); return Object.freeze(o); };
const L = (who, text, more = {}) => ({ who, text, ...more });
const N = (kind, text, more = {}) => ({ who: 'narrator', kind, text, ...more });

export const CAST = freeze({
  hero: '榊三郎景継', yajuro: '梓弥十郎', doen: '真壁道円', chizuru: '千鶴', genroku: '黒瀬源六', tsubaki: 'つばき', narrator: '語り',
  elder: '峠の年寄り', woman: '逃げ遅れた女', porter: '荷を負った男', soldier: '逃げる兵',
  envoy: '諏訪の使い', farmer: '農家の男', merchant: '市の女', townswoman: '町の女', child: '町の子',
});
// 人の模型は仮（dist/assets/characters/<名前>.glb）。専用の模型は範囲外。
export const MODELS = freeze({
  hero: 'hero', yajuro: 'archer', doen: 'soldier', chizuru: 'villager_f', genroku: 'villager_m', tsubaki: 'villager_f',
  elder: 'villager_m', woman: 'villager_f', porter: 'villager_m', soldier: 'soldier',
  envoy: 'officer', farmer: 'villager_m', merchant: 'villager_f', townswoman: 'villager_f', child: 'child',
});
// 選択。people:true は「人を先にする側」。選択2〜5のその数で結末の言葉を分ける（選択1は数えない）。
export const CHOICE_IDS = freeze(['home', 'road', 'hill', 'front', 'rice']);

export const STOPS = freeze([
  {
    id: 'prologue', kind: 'map', map: 'kamakura-escape', node: 'kamakura',
    chapter: '序幕', title: '炎の夜', era: '元弘三年（1333年）五月', place: '鎌倉',
    party: [],
    travel: [N('fiction', '序幕は、燃える鎌倉の北の峠から始まる。')],
    arrival: [N('history', '', { ref: 'op_n1' }), N('history', '', { ref: 'op_n2' }), N('fiction', '北の峠道を、焼け出された人々が逃れていく。')],
    points: [
      { id: 'elder', en: [-96, 144], r: 5, label: '峠道の年寄りに声をかける', npcs: [{ id: 'elder' }], lines: [
        L('elder', 'お侍さま。寺の下に、まだ人が残っとる。'), L('elder', '足を痛めた女と、荷を負った男だ。'), L('hero', 'どこだ。'),
        L('elder', '浄智寺の門の前だ。火が、もうそこまで来とる。'), L('hero', '先に峠を越えろ。向こうまで、火は来ない。')] },
      { id: 'stragglers', place: '浄智寺', offset: [0, -6], r: 6, after: ['elder'], label: '浄智寺の前で、逃げ遅れた二人を探す',
        npcs: [{ id: 'woman', at: [1.5, 0] }, { id: 'porter', at: [-1.5, 0.5] }], joins: ['woman', 'porter'], lines: [
          L('woman', '来てくださった……。足が、もう動かなくて。'), L('porter', 'わしが肩を貸す。だが、煙で道が見えん。'),
          L('hero', '峠へ出る。私の背中だけを見て歩け。'), L('woman', '……はい。')] },
    ],
    exit: { en: [-113, 163], r: 6, after: ['stragglers'], label: '二人を連れて、峠を越える', lines: [
      L('woman', 'ありがとう、ございました。'), L('hero', '礼はいい。振り返るな。'), N('fiction', '', { ref: 'op_n4' })] },
    banter: [
      { after: 'stragglers', delay: 6, lines: [L('soldier', '景継殿か！　門は……あの門は、どうなった。'), L('hero', '……', { pause: 1.2 }), L('soldier', '……いや、いい。生きて会おう。')] },
      { after: 'stragglers', delay: 30, lines: [L('porter', '町が……町が、燃えとる。'), L('hero', '見るな。足元だけを見ろ。')] },
    ],
  },
  {
    id: 'ch1', kind: 'valley', node: 'valley', chapter: '第一章', title: '隠れ谷の灯', era: '元弘三年（1333年）', place: '隠れ谷',
    party: [],
    travel: [N('fiction', '景継は二人を峠の向こうへ送り、ひとり西の山へ入った。'), N('fiction', '行き着いたのは、諏訪の山あいの、名もない谷だった。')],
    note: '隠れ谷は、この物語のために作った架空の谷です。',
  },
  {
    id: 'ch2', kind: 'map', map: 'suwa', node: 'suwa', chapter: '第二章', title: '旗の下に集う', era: '建武二年（1335年）夏', place: '諏訪',
    party: ['yajuro', 'doen'],
    travel: [
      N('fiction', '隠れ谷で、景継たちは橋の関所を取り戻し、烏峰の山砦を落とした。'), N('fiction', '山砦では、真壁道円という僧が、退く者の道を開いた。'),
      N('fiction', '道円は、そのまま一行に加わった。'), N('fiction', 'それから二年。谷から諏訪へ、道が開けた。')],
    note: '橋と山砦の場面は、まだ作っていません。語りで先へ進みます。',
    arrival: [N('history', '建武二年（1335年）。北条時行を擁した諏訪の人々が、信濃で兵を挙げた。'), N('fiction', '景継たちは、隠れ谷の米と矢を携えて、諏訪の湖のほとりに着いた。')],
    points: [
      { id: 'envoy', place: '結集の陣', r: 6, label: '結集の陣で、諏訪の使いに会う', npcs: [{ id: 'envoy' }], lines: [
        L('envoy', '隠れ谷から来た者か。何を持って来た。'), L('hero', '米を少し。矢を少し。それと、人だ。'),
        L('envoy', '人は要る。だが、飢えた人は軍を弱くする。'), L('doen', 'ならば、荷を運ぶ手があればよい。'),
        L('envoy', '湖畔の里に、山の荷運びが来ている。話してみよ。')] },
      { id: 'chizuru', place: '湖畔の里', r: 6, after: ['envoy'], label: '湖畔の里で、荷運びのまとめ役と話す', npcs: [{ id: 'chizuru' }], recruits: ['chizuru'], lines: [
        L('chizuru', '軍の荷を運べって？　運ぶのは構わない。払いは確かに頼むよ。'), L('hero', '払える物は少ない。……約束なら、守る。'),
        L('chizuru', '約束で腹はふくれないよ。'), L('chizuru', 'でも、嘘をつく顔じゃないね。'), L('chizuru', 'よし、乗った。山道は、うちの者が案内する。')] },
      { id: 'genroku', place: '桟橋', r: 6, after: ['envoy'], label: '桟橋で、鍛冶に仕事を頼む', npcs: [{ id: 'genroku' }], recruits: ['genroku'], lines: [
        L('genroku', '刀なら打たんぞ。もう打たんと決めた。'), L('hero', '刀は頼まん。荷車の車輪と、矢じりを頼みたい。'), L('genroku', '……矢じりも、刃のうちだ。'),
        L('yajuro', 'その矢で追手を止めて、人を逃がす。'), L('genroku', '……車輪から打つ。矢じりは、そのあとだ。')] },
      { id: 'shrine', place: '丘の社', r: 6, after: ['chizuru', 'genroku'], label: '丘の社で、出陣の前に決める', lines: [
        L('doen', '出陣の前に、決めておくことがある。'), L('doen', '隠れ谷を、誰が守る。皆が出れば、帰る場所が空になる。'),
        L('yajuro', 'つばき殿は、里に残ると言っていた。'), L('yajuro', 'だが、戦になれば、手当てのできる者が要る。')],
        choice: { id: 'home', options: [
          { value: 'tsubaki', label: 'つばきに隠れ谷を任せる（帰る場所が守られる）', lines: [L('hero', '隠れ谷は、つばきに任せる。'), L('doen', 'よい。帰る場所があれば、兵は退くことができる。')] },
          { value: 'medic', label: 'つばきを救護に呼ぶ（傷を負った者を診られる）', lines: [L('hero', 'つばきを呼ぼう。傷を負う者が、必ず出る。'), L('yajuro', '里には久作殿が残る。……何とかなろう。')] }] } },
    ],
    exit: { en: [262, -535], r: 6, after: ['shrine'], label: '陣へ戻り、出陣する', lines: [
      L('hero', '支度はできた。出よう。'), N('fiction', '軍が動き出した。目指すは武蔵、そして鎌倉。')] },
    banter: [
      { after: 'envoy', delay: 8, lines: [L('yajuro', '湖が広い。谷の空とは、色が違う。'), L('doen', '空はどこも同じだ。見る者の腹が違う。')] },
      { after: 'genroku', delay: 6, lines: [L('doen', '刀を打たぬ鍛冶か。……わしと似ておる。')] },
    ],
  },
  {
    id: 'pass', kind: 'map', map: 'toge', node: 'toge', chapter: '移動', title: '峠の宿営', era: '建武二年（1335年）夏', place: '峠',
    party: ['yajuro', 'chizuru'],
    travel: [N('fiction', '諏訪を発った軍は、山の道を東へ進んだ。')],
    arrival: [N('history', '軍は信濃を出て、武蔵へ向かった。'), N('fiction', '峠の宿営。千鶴の一団が、この先の道を見てきた。')],
    points: [
      { id: 'camp', place: '宿営地', r: 6, label: '宿営の焚き火へ', npcs: [{ id: 'doen', at: [1.5, 0] }, { id: 'genroku', at: [-1.5, 0.5] }], lines: [
        L('genroku', '車輪は直した。三つ、割れておった。'), L('doen', 'この先は下りだ。荷が重いと、車が走り出す。'), L('chizuru', '近道がある。半日は早く着く。'),
        L('chizuru', 'でも、途中の村から逃げてきた人たちがいる。'), L('chizuru', '連れていくなら、遠回りの道になる。決めて。')],
        choice: { id: 'road', options: [
          { value: 'fast', label: '近道で急ぐ（前の味方に早く追いつける）', lines: [L('hero', '急ごう。遅れれば、前の味方が持たん。'), L('chizuru', '分かった。逃げてきた人には、道だけ教えておく。')] },
          { value: 'detour', people: true, label: '遠回りして、逃げてきた人を連れていく（着くのは遅れる）', lines: [L('hero', '遠回りでいい。置いていけば、また誰かに襲われる。'), L('chizuru', '……そう言うと思った。')] }] } },
      { id: 'watch', place: '見張り台', r: 6, after: ['camp'], label: '見張り台から、先の道を見る', lines: [
        L('yajuro', '見えるか、景継殿。あの山の向こうが武蔵だ。'), L('hero', '……鎌倉は、まだ先か。'), L('yajuro', '山を幾つか越え、川を幾つか渡れば。'),
        L('yajuro', '鎌倉に着いたら、あの門を見に行かれるか。'), L('hero', '……行く。')] },
    ],
    exit: { place: '崖の道', r: 6, after: ['watch'], label: '崖の道を下る', lines: [
      L('chizuru', 'ここで転んだら、荷より先にあなたを運ぶことになるよ。'), N('fiction', '峠を下ると、武蔵の野が広がっていた。')] },
    banter: [
      { after: null, delay: 15, lines: [L('chizuru', '山道は好き。嘘をつく人がいないから。'), L('yajuro', '獣は嘘をつかぬ、か。')] },
      { after: 'camp', delay: 8, when: { road: 'detour' }, lines: [L('chizuru', '連れてきた人たち、荷を押すのを手伝うって。')] },
      { after: 'camp', delay: 8, when: { road: 'fast' }, lines: [L('yajuro', '急ぐ道は、静かだな。')] },
    ],
  },
  {
    id: 'ch3a', kind: 'map', map: 'onakage', node: 'onakage', chapter: '第三章', title: '武蔵への道', era: '建武二年（1335年）七月', place: '女影原',
    party: ['yajuro', 'doen'],
    travel: [N('fiction', '山を抜けると、空が急に広くなった。')],
    arrival: [N('history', '武蔵に入った軍は、女影原で足利方の軍と戦った。'), N('fiction', '景継の隊は、味方が渡る道を守る役を任された。')],
    points: [
      { id: 'rock', place: '弓手の岩', r: 6, label: '弓手の岩から、丘と道を見る', lines: [
        L('yajuro', 'ここからなら、丘も道も見える。'), L('yajuro', '丘の上を先に取れば、敵を見下ろせる。'), L('doen', 'だが、道を空ければ、退く味方が詰まる。')],
        choice: { id: 'hill', options: [
          { value: 'high', label: '先に丘の上を押さえる（敵の動きが見える）', lines: [L('hero', '丘を取る。上から見れば、無駄に斬らずに済む。'), L('yajuro', '承知。矢で合図を送る。')] },
          { value: 'road', people: true, label: '退く道を守る（味方が詰まらない）', lines: [L('hero', '道を守る。退く者が、背中から斬られぬように。'), L('doen', '殿（しんがり）は任せよ。わしの薙刀は、そのためにある。')] }] } },
      { id: 'farm', place: '農家', r: 6, after: ['rock'], label: '農家の様子を見る', npcs: [{ id: 'farmer' }, { id: 'tsubaki', at: [2, 0.5], when: { home: 'medic' } }], lines: [
        L('farmer', 'あんた方の軍か。……畑は、踏まんでくれ。'), L('hero', '畦を通る。約束する。'),
        L('tsubaki', '傷の浅い人から手当てします。重い人は営へ。', { when: { home: 'medic' } }),
        L('farmer', '怪我人が出たら、うちの土間を使え。', { when: { home: 'tsubaki' } })] },
      { id: 'camp', place: '営', r: 6, after: ['farm'], label: '営へ戻る', npcs: [{ id: 'envoy' }], lines: [
        N('fiction', '戦は、昼すぎに終わった。'), L('envoy', '女影原は抜けた。次は小手指原だ。'),
        L('yajuro', '丘の上から、敵が崩れていくのが見えた。', { when: { hill: 'high' } }), L('doen', '退く者は、一人も斬らせなんだ。', { when: { hill: 'road' } }),
        L('hero', '……行こう。')] },
    ],
    exit: { place: '関所', r: 6, after: ['camp'], label: '関所を抜けて、次の原へ', lines: [N('fiction', '軍は休まず、次の原へ向かった。')] },
    banter: [
      { after: 'rock', delay: 10, lines: [L('doen', '若い頃は、斬った数を誇った。'), L('doen', '今は、帰した数を数えておる。'), L('yajuro', '……私は、どちらも数えられぬ。')] },
    ],
  },
  {
    id: 'ch3b', kind: 'map', map: 'kotesashi', node: 'kotesashi', chapter: '第三章', title: '小手指原', era: '建武二年（1335年）七月', place: '小手指原',
    party: ['yajuro', 'doen'],
    travel: [N('fiction', '勝ちの知らせが届くたびに、軍の足は速くなった。')],
    arrival: [N('history', '続いて、軍は小手指原でも足利方と戦った。'), N('fiction', '勝ちが続き、前の隊は、速すぎるほどに進んでいた。')],
    points: [
      { id: 'supply', place: '補給の拠点', r: 6, label: '補給の拠点へ', npcs: [{ id: 'genroku' }, { id: 'chizuru', at: [2, 1] }], lines: [
        L('genroku', '荷車が二台、車軸をやられた。半刻くれ。'), L('chizuru', '待てない隊は、先に行ってしまった。'),
        L('chizuru', '連れてきた人たちが、荷を押してくれてる。', { when: { road: 'detour' } }), L('chizuru', '近道で来たぶん、荷は揃ってる。', { when: { road: 'fast' } }),
        L('hero', '直ったら、すぐに追う。')] },
      { id: 'hill', place: '小丘', r: 6, after: ['supply'], label: '小丘から、前の隊を見る', lines: [
        L('yajuro', '前の隊が突き出ている。あれでは囲まれる。'), L('doen', '支えに出るか。一度退かせて、列を整えるか。')],
        choice: { id: 'front', options: [
          { value: 'support', label: '突き出た隊を支えに出る（勢いを保てる）', lines: [L('hero', '支えに出る。見捨てれば、次は我らが孤立する。'), L('yajuro', '矢で道を開く。続かれよ。')] },
          { value: 'regroup', people: true, label: '一度退かせ、列を整える（誰も置いていかない）', lines: [L('hero', '退かせる。列を整えれば、誰も置いていかずに済む。'), L('doen', 'では、殿はわしが引き受けよう。')] }] } },
      { id: 'field', place: '原野', r: 7, after: ['hill'], label: '原野へ出る', lines: [
        N('fiction', '小手指原の戦も、日暮れ前に終わった。'), L('yajuro', '勝った……のだな。'), L('hero', '勝った。だが、まだ鎌倉ではない。'),
        L('doen', '列は崩れなんだ。皆、自分の足で帰ってきた。', { when: { front: 'regroup' } }), L('yajuro', '突き出た隊は、どうにか持ちこたえた。', { when: { front: 'support' } })] },
    ],
    exit: { place: '森の縁', r: 6, after: ['field'], label: '森の縁から、府中へ向かう', lines: [N('fiction', '軍は、府中へ向かった。')] },
    banter: [
      { after: 'hill', delay: 8, lines: [L('doen', '勝ちが続くと、人は退き方を忘れる。'), L('yajuro', '忘れぬよう、我らが覚えておこう。')] },
    ],
  },
  {
    id: 'ch4a', kind: 'map', map: 'fuchu', node: 'fuchu', chapter: '第四章', title: '鎌倉へ続く川', era: '建武二年（1335年）七月', place: '府中',
    party: ['yajuro', 'chizuru'],
    travel: [N('fiction', '戦の跡を越えて、軍は大きな町に着いた。')],
    arrival: [N('history', '軍は府中でも、足利方の軍と戦った。'), N('fiction', '戦のあとの町。人々は戸を閉め、軍が通り過ぎるのを待っていた。')],
    points: [
      { id: 'gate', place: '営の門', r: 6, label: '営の門で、命を受ける', npcs: [{ id: 'envoy' }], lines: [
        L('envoy', '兵糧が足りぬ。町から集めよ。手段は任せる。'), L('chizuru', '任せる、ね。……便利な言葉。'), L('hero', '……行こう。')] },
      { id: 'market', place: '社寺', r: 7, after: ['gate'], label: '社寺の前で、町の者と話す', npcs: [{ id: 'merchant' }], lines: [
        L('merchant', 'また軍かい。蔵は、この前も開けさせられた。'), L('chizuru', '銭はある。少しだけど。')],
        choice: { id: 'rice', options: [
          { value: 'buy', people: true, label: '銭を払って、米を買う（軍の銭が減る）', lines: [L('hero', '買わせてくれ。値は、そちらが決めてよい。'), L('merchant', '……武士に値を聞かれたのは、初めてだよ。')] },
          { value: 'take', label: '軍の名で、米を出させる（早く集まる）', lines: [L('hero', '軍の名で頼む。返せる日が来たら、必ず返す。'), L('merchant', '返す日、ね。……覚えておくよ。'), L('chizuru', '約束が、また一つ増えたね。')] }] } },
      { id: 'shed', place: '作業小屋', r: 6, after: ['market'], label: '作業小屋の源六を訪ねる', npcs: [{ id: 'genroku' }], lines: [
        L('genroku', 'この先の井出沢は、川が深い。'), L('genroku', '刀は打たんが、橋なら掛けられる。板を足して広げる。'), L('hero', '頼む。皆が渡れるように。')] },
    ],
    exit: { place: '板橋', r: 6, after: ['shed'], label: '板橋を渡り、井出沢へ', lines: [N('fiction', '鎌倉までの道に、あと一つ川があった。')] },
    banter: [
      { after: 'gate', delay: 10, lines: [L('yajuro', '戸の隙間から、町の子がこちらを見ている。'), L('hero', '……怖がらせたな。')] },
      { after: 'market', delay: 8, lines: [L('chizuru', '銭の話は、私の仕事。剣の話は、あなたの仕事。')] },
    ],
  },
  {
    id: 'ch4b', kind: 'map', map: 'idesawa', node: 'idesawa', chapter: '第四章', title: '井出沢', era: '建武二年（1335年）七月', place: '井出沢',
    party: ['yajuro', 'doen'],
    travel: [N('fiction', '井出沢。この川を渡れば、鎌倉はもう近い。')],
    arrival: [N('history', '建武二年七月、井出沢で、足利直義の率いる軍が敗れた。'), N('fiction', '景継の隊は、渡し口で味方の列を守った。')],
    points: [
      { id: 'ford', place: '左岸の渡し口', r: 6, label: '左岸の渡し口へ', npcs: [{ id: 'genroku' }], lines: [
        L('genroku', '浅瀬に杭を打った。縄を伝えば、荷も渡れる。'), L('doen', 'わしは最後に渡る。殿には慣れておる。'), L('hero', '先に行く。皆、縄を離すな。')] },
      { id: 'shallows', place: '浅瀬の中', r: 6, after: ['ford'], label: '浅瀬を渡る', lines: [
        L('yajuro', '流れが速い。足を取られるな。'), L('hero', '前の者の背だけを見ろ。……あの夜と、同じだ。')] },
      { id: 'camp', place: '宿営', r: 7, after: ['shallows'], label: '宿営で、夜を待つ', npcs: [{ id: 'chizuru' }, { id: 'tsubaki', at: [2, 0.5], when: { home: 'medic' } }], lines: [
        L('chizuru', '荷は全部渡った。一つも流さなかったよ。'), L('tsubaki', '怪我をした人は、みんな手当てを終えました。', { when: { home: 'medic' } }),
        L('doen', '鎌倉は、もう近い。'), L('yajuro', '景継殿。……眠れぬか。'), L('hero', '門を、思い出していた。'),
        L('yajuro', 'あの夜の門は、もう焼けて無いかもしれぬ。'), L('hero', 'それでも、見に行く。')] },
    ],
    exit: { place: '宿営の門', r: 6, after: ['camp'], label: '宿営の門から、鎌倉へ', lines: [N('fiction', '夜明けとともに、軍は鎌倉へ向かった。')] },
    banter: [
      { after: 'ford', delay: 6, lines: [L('doen', '橋も杭も、戦が終われば村の役に立つ。'), L('yajuro', '源六殿が刀を打たぬわけが、少し分かった。')] },
    ],
  },
  {
    id: 'ch5', kind: 'map', map: 'kamakura-return', node: 'kamakura', chapter: '第五章', title: '帰る場所', era: '建武二年（1335年）七月', place: '鎌倉',
    party: ['yajuro', 'doen'],
    travel: [N('fiction', '二年ぶりに見る鎌倉は、思っていたより小さかった。')],
    arrival: [N('history', '建武二年七月、時行の軍は足利方を退け、鎌倉に入った。'), N('fiction', '焼け跡には、もう新しい家が建ち始めていた。')],
    points: [
      { id: 'avenue', place: '若宮大路', r: 7, label: '若宮大路で、町の様子を見る', npcs: [{ id: 'townswoman' }, { id: 'child', at: [1.2, -0.6] }], lines: [
        L('townswoman', 'また戦かい。今度は、どっちの軍だい。'), L('hero', 'どちらでもいい。家に入っていろ。火は、つけさせない。'),
        L('doen', '兵が家に押し入らぬよう、わしが辻に立とう。'), L('child', '……お侍さま、こわくない人？'), L('hero', '……こわくない人に、なりたい。')] },
      { id: 'gate', en: [40, -120], r: 6, after: ['avenue'], label: '焼けた門の跡へ', lines: [
        L('hero', 'ここだ。あの夜、私はこの門を守っていた。'), L('yajuro', '門は……もう、無いな。'), L('hero', '門は無い。だが、人は戻ってきている。'),
        L('yajuro', 'あの夜、貴殿が逃がした子も、どこかで生きておろう。'), L('hero', '……そうであれば、いい。')] },
      { id: 'temple', place: '東勝寺跡', r: 7, after: ['gate'], label: '東勝寺の跡へ', lines: [
        L('doen', '東勝寺の跡か。……経を上げてもよいか。'), L('hero', '頼む。私には、上げる経がない。'),
        N('fiction', '道円の低い声が、焼け跡に流れた。'), L('doen', '経は死んだ者のためにある。だが、聞くのは生きている者だ。')] },
      { id: 'beach', place: '由比ヶ浜', r: 8, after: ['temple'], label: '由比ヶ浜へ戻る', ending: true,
        npcs: [{ id: 'chizuru' }, { id: 'genroku', at: [2, 1] }, { id: 'tsubaki', at: [-2, 1], when: { home: 'medic' } }], lines: [
          N('history', '鎌倉を取り戻した日々は、長くは続かなかった。'), N('history', '足利尊氏の軍が攻め下り、時行は、ふたたび鎌倉を逃れた。'),
          L('doen', '尊氏の軍が来る。ここは、守りきれぬ。'), L('yajuro', '町の者は、どうする。'), L('hero', '連れて出る。あの夜と同じだ。'),
          L('hero', '……いや。あの夜とは違う。今度は、一人ではない。'),
          L('chizuru', '荷車は空けてある。年寄りと子から乗せるよ。', { when: { people: [2, 4] } }), L('genroku', '車輪は、ちゃんと回る。わしが直した。', { when: { people: [2, 4] } }),
          L('chizuru', '荷を下ろせば、人が乗れる。下ろしていいね。', { when: { people: [0, 1] } }),
          L('tsubaki', '歩けない人は、私が付き添います。', { when: { home: 'medic' } }),
          N('fiction', '隠れ谷では、つばきが灯を守り、皆の帰りを待っていた。', { when: { home: 'tsubaki' } }),
          N('fiction', '景継たちは、人々とともに鎌倉を出た。'), N('fiction', '灯は、まだ消えていない。')] },
    ],
    exit: null,
    banter: [
      { after: null, delay: 12, lines: [L('yajuro', '浜の匂いは、変わらぬな。'), L('hero', '……ああ。')] },
      { after: 'gate', delay: 10, lines: [L('doen', '門の跡で、何を見た。'), L('hero', '……人が、帰ってきていた。')] },
    ],
  },
]);

// 結末の画面（作戦画面のページ）。people は選択2〜5で人を先にした数。どの段も劣った結末として描かない。
export const ENDING = freeze({
  title: '終わり　灯',
  tiers: [
    { people: [0, 1], text: '速さを選び続けた軍は、多くの味方を鎌倉まで届けた。' },
    { people: [2, 3], text: '速さと人の間で迷いながら、景継たちは帰る場所を守った。' },
    { people: [4, 4], text: '景継が連れて歩いた人々は、その後も互いを助けて生きた。' },
  ],
  lines: [N('fiction', 'その先の物語は、まだ書かれていない。')],
  note: '通し版は試作です。合戦・第一章の橋と山砦・仲間の物語は、これから作ります。',
});

// 作戦画面の道筋の模式図（0〜100の箱）。位置と距離は縮めてある。1333年の線は象徴的な移動で、実際に通った道ではない。
export const ROUTE = freeze({
  nodes: {
    kamakura: { x: 86, y: 78, label: '鎌倉' }, valley: { x: 12, y: 70, label: '隠れ谷（創作）' }, suwa: { x: 18, y: 54, label: '諏訪' },
    toge: { x: 38, y: 44, label: '峠の宿営' }, onakage: { x: 57, y: 33, label: '女影原' }, kotesashi: { x: 66, y: 40, label: '小手指原' },
    fuchu: { x: 72, y: 52, label: '府中' }, idesawa: { x: 76, y: 64, label: '井出沢' },
  },
  legs: [
    { from: 'kamakura', to: 'valley', year: 1333 }, { from: 'valley', to: 'suwa', year: 1335 }, { from: 'suwa', to: 'toge', year: 1335 },
    { from: 'toge', to: 'onakage', year: 1335 }, { from: 'onakage', to: 'kotesashi', year: 1335 }, { from: 'kotesashi', to: 'fuchu', year: 1335 },
    { from: 'fuchu', to: 'idesawa', year: 1335 }, { from: 'idesawa', to: 'kamakura', year: 1335 },
  ],
  note: '模式図です。位置と距離は縮めてあり、実際の道筋ではありません。1333年の線は象徴的な移動です。',
});
