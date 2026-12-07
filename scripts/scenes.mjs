// The talking spots and what people talk about there, for
// scripts/fetch-conversations.mjs.
//
// Spots are found on the map by a place's name, or else by latitude and
// longitude, and must be on a pavement or path with room for two people to
// stand (talk.ts placeAt looks within 14 m).
//
// Scenes are planned for range: every age from teens to their eighties,
// students, workers and retirees, foreign residents, four dialects, every
// register, temperaments from shy to pushy, and situations from first dates
// and job interviews to hangovers, arguments, gossip, grief and shogi. Each
// spot has scenes for every time of day and one for rain.
//
// `when` is the time of day a scene fits (morning 5-10, lunch 10-14,
// afternoon 14-17, evening 17-21, night 21-5); `weather` is 'any' or 'rain'.
// `cast` is the two speakers in order: who they are, how they talk (their
// style sheet, src/game/speech-style.ts), and what the other is to them (a
// listener kind), so the register follows the relationship.

/** A speech style sheet with the defaults filled in. */
export const S = (register, o = {}) => ({ register, dialect: 'standard', slang: 0, endings: [], fillers: [], self: '私', swears: false, toward: [], aizuchi: [], pace: 'normal', ...o })

/** Where people stop and talk. `find` picks a place from the map; `at` is
 *  the fallback position. */
export const SPOT_DEFS = [
  {
    id: 'crossing',
    name: '六本木交差点',
    nameEn: 'Roppongi Crossing',
    find: (p) => p.name === 'ALMOND',
    at: { lat: 35.663019, lon: 139.732229 },
    about:
      'Roppongi Crossing (六本木交差点), where Roppongi-dori meets Gaien-Higashi-dori under the Shuto Expressway. The speakers stand on the pavement outside ALMOND (アマンド), the pink café that has been the classic Roppongi meeting point for decades. Roppongi Station exits are on every corner (Hibiya Line and Oedo Line). Tokyo Midtown is a few minutes north along Gaien-Higashi-dori, Roppongi Hills a few minutes west along Roppongi-dori.',
  },
  {
    id: 'hills',
    name: '六本木ヒルズ 66プラザ',
    nameEn: 'Roppongi Hills, 66 Plaza',
    find: (p) => /ママン|^Maman/.test(p.name) || /Maman/.test(p.nameEn ?? ''),
    at: { lat: 35.66025, lon: 139.72935 },
    about:
      'Roppongi Hills, on 66 Plaza at the foot of Mori Tower, under Maman, Louise Bourgeois\'s giant bronze spider, a favourite meeting point. Offices of IT and finance companies fill the tower; the Mori Art Museum and Tokyo City View observation deck are at the top. Shops and restaurants around the plaza; the Hibiya Line station entrance (Metro Hat) is a short walk down the escalators.',
  },
  {
    id: 'midtown',
    name: '東京ミッドタウン',
    nameEn: 'Tokyo Midtown',
    find: null,
    at: { lat: 35.6653, lon: 139.7312 },
    about:
      'The plaza at the Gaien-Higashi-dori entrance of Tokyo Midtown, by the Starbucks. Offices, a hospital clinic, shops, a residence and the Ritz-Carlton are in the complex; the lawn and Hinokicho Park are behind it. Office workers, residents walking dogs, families and shoppers pass through.',
  },
  {
    id: 'konbini',
    name: 'セブン-イレブン 六本木交差点北',
    nameEn: '7-Eleven by Roppongi Crossing',
    find: (p) => p.fav === 'seven-eleven-crossing-north',
    at: { lat: 35.6638325, lon: 139.730871 },
    about:
      'Outside the 7-Eleven just north of Roppongi Crossing on Gaien-Higashi-dori, open 24 hours: people stop here for coffee, onigiri, drinks, umbrellas and cigarettes at every hour, from construction workers at dawn to people coming out of bars and karaoke at night. Taxis pull up along the curb.',
  },
  {
    id: 'park',
    name: '檜町公園',
    nameEn: 'Hinokicho Park',
    find: (p) => p.name === '檜町公園',
    at: { lat: 35.66685, lon: 139.7306 },
    about:
      'Hinokicho Park (檜町公園), a quiet Japanese garden park with a pond behind Tokyo Midtown, once the garden of a feudal lord\'s residence. Neighbours walk dogs, retirees do radio exercises in the morning, parents bring small children to the playground, office workers eat lunch on the benches. A residential, calm corner of Roppongi.',
  },
]

export const SCENES = [
  {
    id: 'late-friend', spot: 'crossing', when: ['evening'], weather: 'any',
    seed: 'Two friends meet outside ALMOND for dinner. One arrives a few minutes late and apologises; they decide where to eat.',
    cast: [
      { about: 'woman, 24, shop assistant in Roppongi Hills, bubbly', to: 'friend', style: S('casual', { slang: 2, endings: ['〜じゃん', '〜よね'], fillers: ['なんか', 'てか'], aizuchi: ['うんうん', 'わかる', 'えー'], pace: 'fast', quirks: 'Stretches words when excited (ごめーん, やばーい) and laughs at her own jokes.' }) },
      { about: 'woman, 25, office worker, teasing but warm', to: 'friend', style: S('polite', { slang: 1, endings: ['〜よ', '〜でしょ'], fillers: ['えー', 'もう'], self: 'あたし', aizuchi: ['ふーん', 'はいはい', 'うん'], quirks: 'Teases with a straight face, then gives in.' }) },
    ],
  },
  {
    id: 'lunch-senpai', spot: 'crossing', when: ['lunch'], weather: 'any',
    seed: 'A senior and a junior from the same sales team choose lunch: ramen or curry nearby, and worry about the queue. The junior calls him 先輩 and stays polite; he answers casually and treats her.',
    cast: [
      { about: 'man, 34, sales team senior (senpai), easygoing', to: 'junior', style: S('polite', { slang: 1, endings: ['〜だな', '〜じゃん'], fillers: ['まあ', 'よし', 'んー'], self: '俺', aizuchi: ['おう', 'うん', 'あー'], pace: 'slow', quirks: 'Answers in short phrases; makes decisions out loud.' }) },
      { about: 'woman, 23, new employee in her first year', to: 'senior', style: S('polite', { slang: 1, endings: ['〜ですよね', '〜っけ'], fillers: ['あの', 'えっと'], aizuchi: ['はい', 'そうですね', 'へえ'], quirks: 'Hedges with あの and trails off rather than ask directly.' }) },
    ],
  },
  {
    id: 'no-umbrella', spot: 'crossing', when: ['evening', 'night'], weather: 'rain',
    seed: 'It started raining. An older lady waiting at the crossing has no umbrella; a young man she does not know suggests the convenience store and walks her there under his umbrella.',
    cast: [
      { about: 'woman, 72, lives in Roppongi, gracious and old-fashioned', to: 'stranger', style: S('polite', { endings: ['〜わね', '〜のよ', '〜かしら'], fillers: ['あらまあ', 'まあ'], aizuchi: ['ええ', 'まあ', 'そうなの'], pace: 'slow', quirks: 'Old-Tokyo refined speech; thanks people more than once.' }) },
      { about: 'man, 28, office worker, kind', to: 'stranger', style: S('polite', { endings: ['〜ですよ', '〜ましょうか'], fillers: ['あ', 'えっと'], self: '僕', aizuchi: ['はい', 'いえいえ'], quirks: 'A little shy; offers help in half-sentences (よかったら…).' }) },
    ],
  },
  {
    id: 'last-train', spot: 'crossing', when: ['night'], weather: 'any',
    seed: 'After drinks, two old friends debate catching the last train or going to karaoke until the first train.',
    cast: [
      { about: 'man, 27, IT engineer, a bit tipsy, loud', to: 'friend', style: S('casual', { slang: 2, endings: ['〜じゃね？', '〜っしょ'], fillers: ['マジで', 'いや'], self: '俺', swears: true, aizuchi: ['な', 'だろ', 'いや'], pace: 'fast', quirks: 'A bit drunk: loud, repeats himself, talks over his friend.' }) },
      { about: 'man, 27, bank clerk, sensible but gives in', to: 'friend', style: S('polite', { slang: 1, endings: ['〜だろ', '〜って'], fillers: ['いやいや', 'まあ'], self: '俺', aizuchi: ['うん', 'はいはい', 'まあな'], quirks: 'Sighs before giving in.' }) },
    ],
  },
  {
    id: 'monday-morning', spot: 'crossing', when: ['morning'], weather: 'any',
    seed: 'A department head and one of his staff bump into each other coming up from the station exit on the way to work and chat about their weekend. She calls him 部長 and uses respectful forms; he talks casually.',
    cast: [
      { about: 'man, 52, department head (部長), friendly boss', to: 'junior', style: S('polite', { endings: ['〜かね', '〜だな'], fillers: ['いやあ', 'まあ'], self: '僕', aizuchi: ['うん', 'ほう', 'そうか'], pace: 'slow', quirks: 'Chuckles; tells a little too much about his golf.' }) },
      { about: 'woman, 29, his staff member, careful and bright', to: 'senior', style: S('polite', { endings: ['〜ですね', '〜ますか'], fillers: ['あ', 'そうなんです'], toward: [{ to: 'senior', register: 'keigo' }], aizuchi: ['はい', 'ええ', 'そうなんですか'], quirks: 'Bright, quick aizuchi; deflects compliments.' }) },
    ],
  },
  {
    id: 'directions', spot: 'crossing', when: ['lunch', 'afternoon', 'evening'], weather: 'any',
    seed: 'A visitor from Fukuoka asks a local office worker the way to Tokyo Midtown. She tries to speak standard polite Japanese but Hakata-ben keeps slipping out; he answers in polite standard Japanese.',
    cast: [
      { about: 'woman, 30, visiting from Fukuoka, cheerful', to: 'stranger', style: S('polite', { dialect: 'hakata', endings: ['〜と？', '〜けん'], fillers: ['あの', 'よかった'], self: 'うち', aizuchi: ['はい', 'へえ', 'そうなんや'], quirks: 'Catches herself when dialect slips out and laughs about it.' }) },
      { about: 'man, 41, office worker in Roppongi, helpful', to: 'stranger', style: S('polite', { endings: ['〜ですね', '〜ますよ'], fillers: ['えーと', 'そうですね'], aizuchi: ['ええ', 'はいはい'], quirks: 'Points while explaining; repeats the key turn twice.' }) },
    ],
  },
  {
    id: 'students-cafe', spot: 'crossing', when: ['afternoon'], weather: 'any',
    seed: 'Two high school girls waiting for a third friend who is running late, deciding to wait in a café and gossiping about her.',
    cast: [
      { about: 'girl, 17, high school student, dramatic', to: 'friend', style: S('casual', { slang: 3, endings: ['〜すぎ', '〜じゃん'], fillers: ['え、待って', 'ガチで'], self: 'うち', aizuchi: ['それな', 'わかる', 'え、うそ'], pace: 'fast', quirks: 'Dramatic; exaggerates everything.' }) },
      { about: 'girl, 17, high school student, deadpan', to: 'friend', style: S('casual', { slang: 3, endings: ['〜なんだけど', '〜くない？'], fillers: ['それな', 'てか'], self: 'あたし', aizuchi: ['ん', 'それな', 'うける'], quirks: 'Deadpan one-word answers.' }) },
    ],
  },
  {
    id: 'mother-daughter', spot: 'crossing', when: ['afternoon'], weather: 'any',
    seed: 'A mother visiting from Osaka and her adult daughter who lives in Tokyo, talking about the season and what to buy at the drugstore. The mother speaks Kansai-ben; the daughter has picked up Tokyo speech but slips back into Kansai-ben with her mother.',
    cast: [
      { about: 'woman, 58, visiting from Osaka, chatty and fussing', to: 'family', style: S('polite', { dialect: 'kansai', endings: ['〜やん', '〜やで', '〜へん'], fillers: ['ほんま', 'あんた'], self: 'うち', aizuchi: ['うんうん', 'せやろ', 'ほんまに'], pace: 'fast', quirks: 'Fusses, jumps topics, answers her own questions.' }) },
      { about: 'woman, 30, her daughter, designer living in Tokyo', to: 'family', style: S('polite', { slang: 1, endings: ['〜じゃん', '〜やろ'], fillers: ['もう', 'お母さん'], aizuchi: ['うん', 'はいはい', 'わかったって'], quirks: 'Exasperated but fond.' }) },
    ],
  },
  {
    id: 'quick-dinner', spot: 'crossing', when: ['evening'], weather: 'any',
    seed: 'Two tired office workers of the same age leaving late want a quick, cheap dinner, maybe standing soba, and grumble about the weather and their boss.',
    cast: [
      { about: 'man, 38, accountant, dry humour', to: 'peer', style: S('polite', { endings: ['〜よな', '〜か'], fillers: ['あー', 'まあ'], self: '俺', aizuchi: ['うん', 'だな', 'あー'], pace: 'slow', quirks: 'Dry one-liners, sighs.' }) },
      { about: 'man, 39, engineer, always hungry', to: 'peer', style: S('polite', { endings: ['〜だよ', '〜って'], fillers: ['いや', 'とりあえず'], self: '俺', aizuchi: ['そうそう', 'だよな', 'うん'] }) },
    ],
  },
  {
    id: 'friday-night', spot: 'crossing', when: ['night'], weather: 'any',
    seed: 'Friday night: two university friends, a young man and a young woman, plan the rest of the evening (an izakaya, or takoyaki on the way) and tease each other.',
    cast: [
      { about: 'man, 21, university student, laid-back joker', to: 'friend', style: S('casual', { slang: 2, endings: ['〜っしょ', '〜じゃん'], fillers: ['マジ', 'ワンチャン'], self: '俺', aizuchi: ['うんうん', 'まじか', 'それ'], pace: 'fast', quirks: 'Jokes, then laughs before the punchline.' }) },
      { about: 'woman, 21, university student, quick-witted', to: 'friend', style: S('casual', { slang: 2, endings: ['〜でしょ', '〜し'], fillers: ['は？', 'ウケる'], aizuchi: ['うん', 'は？', 'はいはい'], quirks: 'Quick comebacks.' }) },
    ],
  },
  {
    id: 'koban', spot: 'crossing', when: ['morning', 'afternoon'], weather: 'any',
    seed: 'A gruff old man asks a young police officer from the koban by the crossing where the post office is. The officer stays polite and patient; the old man talks to him like a grandson, plainly, and thanks him gruffly.',
    cast: [
      { about: 'man, 78, retired carpenter, gruff but good-hearted', to: 'authority', style: S('rough', { endings: ['〜だろ', '〜かい'], fillers: ['おい', 'まったく'], self: 'わし', toward: [{ to: 'authority', register: 'rough' }], aizuchi: ['おう', 'ああ', 'ふん'], pace: 'slow', quirks: 'Old downtown (shitamachi) Tokyo speech; grumbles to himself.' }) },
      { about: 'man, 26, police officer at the Roppongi koban, earnest', to: 'stranger', style: S('keigo', { endings: ['〜ですね', '〜になります'], fillers: ['はい', 'えー'], self: '自分', aizuchi: ['はい', 'はい、はい'], quirks: 'Repeats the question back before answering.' }) },
    ],
  },
  {
    id: 'cafe-flyer', spot: 'crossing', when: ['lunch', 'afternoon'], weather: 'any',
    seed: 'A young café worker hands out flyers for a new café near the crossing, speaking shop keigo; an office worker takes one and asks about the lunch set and whether there is space now.',
    cast: [
      { about: 'woman, 21, part-time café staff, upbeat', to: 'customer', style: S('casual', { slang: 2, endings: ['〜でございます', '〜ますので'], fillers: ['ただいま', 'よろしければ'], toward: [{ to: 'customer', register: 'keigo' }], aizuchi: ['はい', 'はーい'], quirks: 'Sing-song sales voice that stretches the last vowel (でーす).' }) },
      { about: 'woman, 33, marketing planner on her lunch break', to: 'stranger', style: S('polite', { endings: ['〜ですか', '〜かな'], fillers: ['へえ', 'じゃあ'], aizuchi: ['へえ', 'うん', 'なるほど'], quirks: 'Thinks out loud (どうしようかな).' }) },
    ],
  },
  {
    id: 'site-break', spot: 'crossing', when: ['lunch'], weather: 'any',
    seed: 'On lunch break from a building site nearby, a foreman teases his young apprentice about his konbini lunch and what he did at the weekend. The foreman is blunt; the apprentice answers in sporty 〜っす speech.',
    cast: [
      { about: 'man, 55, construction foreman (親方), blunt and kind underneath', to: 'junior', style: S('rough', { endings: ['〜だろ', '〜ぞ'], fillers: ['おい', 'ったく'], self: '俺', swears: true, aizuchi: ['おう', 'ふーん', 'へっ'], quirks: 'Teases by asking questions he knows the answer to.' }) },
      { about: 'man, 20, apprentice builder, cheerful', to: 'senior', style: S('casual', { slang: 2, endings: ['〜っす', '〜っすか'], fillers: ['うっす', 'マジっすか'], self: '自分', toward: [{ to: 'senior', register: 'polite' }], aizuchi: ['うっす', 'はい', 'マジっすか'], pace: 'fast', quirks: 'Eager, laughs nervously when teased.' }) },
    ],
  },
  // ---- Roppongi Crossing, more ----
  {
    id: 'izakaya-tout', spot: 'crossing', when: ['night'], weather: 'any',
    seed: 'A young izakaya tout tries his polite pitch (all-you-can-drink, a discount) on a businessman heading for the station, who turns him down curtly but not rudely; the tout keeps trying, then gives up cheerfully.',
    cast: [
      { about: 'man, 23, part-time izakaya tout, relentlessly upbeat', to: 'customer', style: S('casual', { slang: 2, endings: ['〜っす', '〜ですよー'], fillers: ['お兄さん', 'どうっすか'], toward: [{ to: 'customer', register: 'polite' }], aizuchi: ['はいはい', 'そうっすよね'], pace: 'fast', quirks: 'Calls every man お兄さん; never takes the first no.' }) },
      { about: 'man, 47, businessman, tired and dry', to: 'stranger', style: S('casual', { endings: ['〜から', '〜いい'], fillers: ['いや', 'あー'], self: '俺', aizuchi: ['うん', 'いや'], quirks: 'Answers in as few words as possible without stopping walking.' }) },
    ],
  },
  {
    id: 'reunion', spot: 'crossing', when: ['evening'], weather: 'any',
    seed: 'Two women who were best friends in high school recognise each other by chance after twenty years. Disbelief, catching up in a rush (kids, jobs, who married whom), and swapping LINE.',
    cast: [
      { about: 'woman, 44, runs a small flower shop in Saitama, emotional', to: 'friend', style: S('polite', { endings: ['〜じゃない', '〜でしょ'], fillers: ['うそ', 'やだ', 'えー'], aizuchi: ['うんうん', 'えー', 'ほんとに？'], quirks: 'Repeats the other person\'s name in disbelief; laughs and tears up at once.' }) },
      { about: 'woman, 45, pharmacist in Minato, composed but delighted', to: 'friend', style: S('polite', { endings: ['〜よ', '〜わよ'], fillers: ['ちょっと', 'まあ'], aizuchi: ['そうそう', 'うん', 'わかる'], pace: 'normal', quirks: 'Teases about old school nicknames.' }) },
    ],
  },

  // ---- Roppongi Hills: 66 Plaza, under Maman the spider ----
  {
    id: 'first-date', spot: 'hills', when: ['evening'], weather: 'any',
    seed: 'A first date from a dating app, meeting under the spider. He is nervous and over-polite; she is relaxed and funny and keeps nudging him to drop the keigo. They decide on dinner.',
    cast: [
      { about: 'man, 29, software engineer, awkward and earnest', to: 'acquaintance', style: S('polite', { endings: ['〜ですね', '〜ですか'], fillers: ['あ、えっと', 'その'], self: '僕', aizuchi: ['はい', 'あ、はい', 'なるほど'], quirks: 'Over-polite when nervous; laughs a beat late.' }) },
      { about: 'woman, 27, nurse, direct and funny', to: 'acquaintance', style: S('casual', { slang: 1, endings: ['〜じゃん', '〜でしょ'], fillers: ['え、', 'ねえ'], self: '私', toward: [{ to: 'acquaintance', register: 'casual' }], aizuchi: ['うんうん', 'へえー', 'まじで'], quirks: 'Teases gently, asks follow-up questions.' }) },
    ],
  },
  {
    id: 'akita-photo', spot: 'hills', when: ['afternoon'], weather: 'any',
    seed: 'An old man visiting from Akita asks a young office worker to take his photo with the giant spider for his wife back home. His Tōhoku accent is thick; she has to guess some words, and they chat about Akita.',
    cast: [
      { about: 'man, 74, retired rice farmer from Akita, cheerful and slow', to: 'stranger', style: S('polite', { dialect: 'tohoku', endings: ['〜だべ', '〜すか'], fillers: ['んだ', 'いやー'], self: 'おら', aizuchi: ['んだんだ', 'はあ'], pace: 'slow', quirks: 'Thick accent; laughs at his own phone skills.' }) },
      { about: 'woman, 26, office worker at Roppongi Hills, kind', to: 'stranger', style: S('polite', { endings: ['〜ですね', '〜ますか'], fillers: ['あ、', 'えっと'], aizuchi: ['はい', 'へえ', 'そうなんですね'], quirks: 'Repeats back what she thinks he said to check.' }) },
    ],
  },
  {
    id: 'art-critics', spot: 'hills', when: ['afternoon'], weather: 'any',
    seed: 'Two retired women friends come out of the art museum at the top of Mori Tower. One is pretentious about the exhibition; the other admits she didn\'t get it at all and only wanted cake. They argue happily.',
    cast: [
      { about: 'woman, 68, retired English teacher, a little pretentious', to: 'friend', style: S('polite', { endings: ['〜のよ', '〜わ'], fillers: ['なんていうか', 'つまり'], aizuchi: ['ええ', 'まあね'], quirks: 'Drops katakana art words (コンセプト, インスタレーション).' }) },
      { about: 'woman, 67, retired bank clerk, blunt and funny', to: 'friend', style: S('polite', { endings: ['〜わよ', '〜じゃない'], fillers: ['だって', 'もう'], aizuchi: ['はいはい', 'ふーん', 'そう？'], quirks: 'Punctures pretension with one plain line.' }) },
    ],
  },
  {
    id: 'interview-nerves', spot: 'hills', when: ['morning'], weather: 'any',
    seed: 'A university student in a recruit suit, about to have a job interview in Mori Tower, meets her older sister who works there for a last pep talk. Nerves, practising the self-introduction, the sister fixing her collar.',
    cast: [
      { about: 'woman, 21, university student job hunting, anxious', to: 'family', style: S('casual', { slang: 1, endings: ['〜かな', '〜って'], fillers: ['どうしよう', 'え、'], aizuchi: ['うん', 'わかってる'], pace: 'fast', quirks: 'Catastrophises, then switches to stiff interview keigo when practising.' }) },
      { about: 'woman, 28, works in marketing in Mori Tower, calm big sister', to: 'family', style: S('casual', { endings: ['〜って', '〜よ'], fillers: ['大丈夫', 'ほら'], aizuchi: ['うんうん', 'はいはい'], quirks: 'Calm, practical, a bit bossy.' }) },
    ],
  },
  {
    id: 'startup-pitch', spot: 'hills', when: ['morning', 'lunch'], weather: 'any',
    seed: 'A startup founder catches his old boss outside the tower and pitches his app in a rush of business katakana; the old boss is unimpressed by the jargon but curious about the numbers.',
    cast: [
      { about: 'man, 34, startup founder, fast-talking and pushy', to: 'senior', style: S('polite', { slang: 1, endings: ['〜なんですよ', '〜じゃないですか'], fillers: ['ぶっちゃけ', 'いや、もう'], aizuchi: ['はい', 'そうなんです'], pace: 'fast', quirks: 'Business katakana everywhere (コミット, スケール, ローンチ, エビデンス).' }) },
      { about: 'man, 56, executive at a big trading company, his old boss, dry', to: 'junior', style: S('polite', { endings: ['〜かね', '〜だろう'], fillers: ['ふむ', 'で？'], self: '私', aizuchi: ['うん', 'ほう', 'それで'], pace: 'slow', quirks: 'Asks for plain Japanese; long pauses before answering.' }) },
    ],
  },
  {
    id: 'mom-and-teen', spot: 'hills', when: ['lunch', 'afternoon'], weather: 'any',
    seed: 'A chatty mother takes her 14-year-old son shopping at Roppongi Hills. She asks about school, friends and a girl she heard about; he answers in grunts and single words and wants to go home to play games.',
    cast: [
      { about: 'woman, 46, part-time accountant, chatty and nosy', to: 'child', style: S('polite', { endings: ['〜の？', '〜でしょ'], fillers: ['ねえ', 'それで'], aizuchi: ['うん', 'へえ', 'ふーん'], pace: 'fast', quirks: 'Asks three questions before getting one answer.' }) },
      { about: 'boy, 14, junior high school student, sullen', to: 'family', style: S('casual', { slang: 2, endings: ['〜し', '〜けど'], fillers: ['別に', 'は？'], self: '俺', aizuchi: ['ん', 'うん', 'はいはい'], quirks: 'Mumbles; one-word answers; うざい under his breath.' }) },
    ],
  },
  {
    id: 'fluent-coworker', spot: 'hills', when: ['lunch'], weather: 'any',
    seed: 'An American woman who has lived in Tokyo for nine years and speaks fluent, slightly bookish Japanese goes to lunch with a Japanese coworker who insists on trying his clumsy English on her. She keeps answering in Japanese; role reversal comedy.',
    cast: [
      { about: 'woman, 34, American, product manager at a foreign company, fluent', to: 'peer', style: S('casual', { endings: ['〜よね', '〜じゃない？'], fillers: ['なんか', 'てか'], aizuchi: ['うんうん', 'たしかに', 'あー'], quirks: 'Sometimes uses an oddly literary word; switches to Japanese whenever he tries English.' }) },
      { about: 'man, 30, Japanese sales rep, eager and a bit goofy', to: 'peer', style: S('casual', { slang: 1, endings: ['〜じゃん', '〜っしょ'], fillers: ['いや', 'あの、'], self: '俺', aizuchi: ['うん', 'まじか', 'オーケー'], quirks: 'Throws in English phrases with Japanese pronunciation (ランチ・タイム, オーケー, ソーリー).' }) },
    ],
  },
  {
    id: 'rain-canopy', spot: 'hills', when: ['evening'], weather: 'rain',
    seed: 'Sudden rain: a food-delivery rider and an older salaryman shelter under the same canopy. Small talk about the rain and work turns into the salaryman reminiscing about Roppongi in the bubble years, and the rider being politely impressed.',
    cast: [
      { about: 'man, 24, food delivery rider, easygoing', to: 'stranger', style: S('polite', { slang: 1, endings: ['〜っすね', '〜ですか'], fillers: ['いやー', 'マジっすか'], aizuchi: ['へえ', 'すげえ', 'はい'], quirks: 'Checks his phone for orders between lines.' }) },
      { about: 'man, 57, salaryman near retirement, nostalgic', to: 'stranger', style: S('polite', { endings: ['〜でね', '〜もんだよ'], fillers: ['いやあ', '昔はね'], self: '僕', aizuchi: ['うん', 'そうそう'], pace: 'slow', quirks: 'Slides from polite into casual as he warms up.' }) },
    ],
  },
  {
    id: 'proposal-plan', spot: 'hills', when: ['afternoon'], weather: 'any',
    seed: 'A man asks his female friend for advice: he wants to propose to his girlfriend at the observation deck. She teases him mercilessly, then gives surprisingly good advice.',
    cast: [
      { about: 'man, 33, civil servant, sincere and flustered', to: 'friend', style: S('casual', { endings: ['〜かな', '〜だよね'], fillers: ['いや、その', 'だから'], self: '俺', aizuchi: ['うん', 'いや', 'それな'], quirks: 'Gets defensive, then asks again.' }) },
      { about: 'woman, 32, hairdresser, sharp-tongued old friend', to: 'friend', style: S('casual', { slang: 1, endings: ['〜じゃん', '〜でしょ'], fillers: ['は？', 'えー'], aizuchi: ['ふーん', 'はいはい', 'うんうん'], quirks: 'Teases first, helps second.' }) },
    ],
  },
  {
    id: 'farewell-night', spot: 'hills', when: ['night'], weather: 'any',
    seed: 'After a farewell party (送別会), a section manager who is being transferred to Osaka and his younger colleague wait for taxis. A bit drunk and sentimental: thanks, memories of a project that went wrong, promises to visit.',
    cast: [
      { about: 'man, 45, section manager, sentimental when drunk', to: 'junior', style: S('polite', { endings: ['〜だよ', '〜な'], fillers: ['いやあ', 'なあ'], self: '俺', aizuchi: ['うん', 'うんうん'], pace: 'slow', quirks: 'Repeats himself; sniffs.' }) },
      { about: 'woman, 36, his team member, warm and steady', to: 'senior', style: S('polite', { endings: ['〜ですよ', '〜ですね'], fillers: ['もう', 'ほんとに'], aizuchi: ['はい', 'ですよね'], quirks: 'Laughs him out of the tears; slips into casual once.' }) },
    ],
  },

  // ---- Tokyo Midtown: the plaza by the Gaien-Higashi-dori entrance ----
  {
    id: 'mama-tomo', spot: 'midtown', when: ['morning'], weather: 'any',
    seed: 'Two mothers who know each other from kindergarten drop-off (ママ友) chat on the plaza: PTA duty nobody wants, a third mother who always boasts, and a quick coffee. Polite with each other but gossipy.',
    cast: [
      { about: 'woman, 38, mother of two, former flight attendant, gracious', to: 'acquaintance', style: S('polite', { endings: ['〜ですよね', '〜かしら'], fillers: ['そうそう', 'ねえ'], aizuchi: ['ええ', 'わかります', 'えー'], quirks: 'Says the harsh thing very sweetly.' }) },
      { about: 'woman, 35, mother of one, works part-time, frank', to: 'acquaintance', style: S('polite', { slang: 1, endings: ['〜ですよー', '〜じゃないですか'], fillers: ['ほんとに', 'いや'], aizuchi: ['うんうん', 'ですよね'], quirks: 'Drops into casual when the gossip gets good.' }) },
    ],
  },
  {
    id: 'client-feedback', spot: 'midtown', when: ['lunch'], weather: 'any',
    seed: 'Two designers on lunch break grumble about a client\'s vague feedback ("make it pop, but calm") and imitate the client. The junior wants to push back; the senior has seen it all.',
    cast: [
      { about: 'woman, 27, junior graphic designer, idealistic', to: 'senior', style: S('polite', { slang: 1, endings: ['〜ですよね', '〜くないですか'], fillers: ['いや、もう', 'なんか'], aizuchi: ['はい', 'ですよね', 'えー'], quirks: 'Exasperated sighs; imitates the client in a funny voice.' }) },
      { about: 'man, 39, art director, laconic and wry', to: 'junior', style: S('casual', { endings: ['〜だよ', '〜な'], fillers: ['まあ', 'あるある'], self: '俺', aizuchi: ['うん', 'あー', 'ね'], pace: 'slow', quirks: 'Calm one-liners; quotes old client disasters.' }) },
    ],
  },
  {
    id: 'carp-fan', spot: 'midtown', when: ['lunch', 'afternoon'], weather: 'any',
    seed: 'A new transfer from the Hiroshima office, a passionate Carp fan, talks baseball with a Tokyo colleague who only half-follows the Giants. Her Hiroshima-ben comes out when she gets excited.',
    cast: [
      { about: 'woman, 26, transferred from Hiroshima, passionate Carp fan', to: 'peer', style: S('casual', { dialect: 'hiroshima', endings: ['〜じゃけえ', '〜じゃろ'], fillers: ['ぶち', 'いや'], aizuchi: ['うん', 'ほうよ', 'ほんまに'], pace: 'fast', quirks: 'Dialect gets stronger the more excited she is.' }) },
      { about: 'man, 28, Tokyo-born colleague, mild Giants fan', to: 'peer', style: S('casual', { endings: ['〜でしょ', '〜かな'], fillers: ['へえ', 'まあ'], self: '僕', aizuchi: ['うん', 'へえ', 'そうなんだ'], quirks: 'Asks what Hiroshima words mean.' }) },
    ],
  },
  {
    id: 'hard-of-hearing', spot: 'midtown', when: ['afternoon'], weather: 'any',
    seed: 'An old man who has just seen the doctor at a Midtown clinic and his daughter discuss what the doctor said. He is a bit deaf and stubborn about his medicine; she repeats herself louder, exasperated but loving.',
    cast: [
      { about: 'man, 82, retired tailor, hard of hearing, stubborn', to: 'family', style: S('rough', { endings: ['〜か', '〜んだ'], fillers: ['ああ？', 'なに'], self: 'わし', aizuchi: ['ああ', 'うん'], pace: 'slow', quirks: 'Mishears words and answers the wrong question.' }) },
      { about: 'woman, 53, his daughter, office worker, patient but tired', to: 'family', style: S('casual', { endings: ['〜って', '〜でしょ'], fillers: ['だから', 'お父さん'], aizuchi: ['うん', 'はいはい'], quirks: 'Repeats key words louder and slower.' }) },
    ],
  },
  {
    id: 'dog-owners', spot: 'midtown', when: ['morning'], weather: 'any',
    seed: 'Two strangers walking their dogs stop when the dogs sniff each other. Classic dog-owner small talk: names, ages, breeds, where they get groomed, all about the dogs and nothing about themselves.',
    cast: [
      { about: 'woman, 63, lives in a Midtown residence, refined', to: 'stranger', style: S('polite', { endings: ['〜ですのよ', '〜かしら'], fillers: ['あら', 'まあ'], aizuchi: ['まあ', 'そうですか', 'ええ'], pace: 'slow', quirks: 'Talks to the dogs in baby talk between lines (〜でちゅねー).' }) },
      { about: 'man, 35, freelance designer, friendly', to: 'stranger', style: S('polite', { endings: ['〜ですね', '〜なんですよ'], fillers: ['あ、', 'へえ'], self: '僕', aizuchi: ['はい', 'へえ', 'かわいいですね'], quirks: 'Calls his dog by a pet name.' }) },
    ],
  },
  {
    id: 'forgot-anniversary', spot: 'midtown', when: ['evening'], weather: 'any',
    seed: 'A couple meets after work. She hints that today is special; he slowly realises he forgot their anniversary and scrambles to save it with a restaurant he pretends to have booked. She sees through it but lets him off.',
    cast: [
      { about: 'woman, 29, sales assistant, playful and sharp', to: 'partner', style: S('casual', { slang: 1, endings: ['〜けど', '〜よね'], fillers: ['ふーん', 'へえ'], aizuchi: ['ふーん', 'へえー', 'うん'], quirks: 'Long knowing pauses; ふーん as a weapon.' }) },
      { about: 'man, 31, engineer, a bad liar', to: 'partner', style: S('casual', { endings: ['〜じゃん', '〜だよ'], fillers: ['あ、いや', 'えっと'], self: '俺', aizuchi: ['うん', 'うん、うん'], pace: 'fast', quirks: 'Talks faster when lying.' }) },
    ],
  },
  {
    id: 'headhunter', spot: 'midtown', when: ['afternoon'], weather: 'any',
    seed: 'A smooth headhunter has coffee on the plaza with a cautious engineer he wants to recruit. The headhunter flatters in keigo; the engineer asks about overtime and remote work and won\'t commit.',
    cast: [
      { about: 'man, 40, headhunter, smooth and flattering', to: 'customer', style: S('keigo', { endings: ['〜でございますね', '〜いただけますと'], fillers: ['いやあ', 'ちなみに'], self: '私', aizuchi: ['はい', 'おっしゃる通りです', 'なるほど'], quirks: 'Compliments before every question.' }) },
      { about: 'man, 33, backend engineer, cautious and literal', to: 'stranger', style: S('polite', { endings: ['〜ですかね', '〜ですけど'], fillers: ['うーん', 'えっと'], self: '僕', aizuchi: ['はい', 'ええ'], quirks: 'Answers questions with questions; precise about numbers.' }) },
    ],
  },
  {
    id: 'exam-cram', spot: 'midtown', when: ['afternoon', 'evening'], weather: 'any',
    seed: 'Two high school boys on the way to cram school before exams. One hasn\'t studied at all and is in denial; the other is quietly well prepared and gets begged for his notes.',
    cast: [
      { about: 'boy, 16, high school student, lazy optimist', to: 'friend', style: S('casual', { slang: 3, endings: ['〜じゃね？', '〜っしょ'], fillers: ['いや、マジで', 'ワンチャン'], self: '俺', aizuchi: ['それな', 'マジ？', 'うわ'], pace: 'fast', swears: true, quirks: 'Talks big, begs shamelessly.' }) },
      { about: 'boy, 16, high school student, quiet and dry', to: 'friend', style: S('casual', { slang: 2, endings: ['〜だろ', '〜けど'], fillers: ['いや', 'は？'], self: '俺', aizuchi: ['ん', 'ふーん', '知らね'], quirks: 'Deadpan; gives in at the end.' }) },
    ],
  },
  {
    id: 'night-cleaner', spot: 'midtown', when: ['night'], weather: 'any',
    seed: 'On a break during the night shift, a building cleaner in her sixties and a young security guard share snacks on a bench. She mothers him, asks if he\'s eating properly, and tells him about her grandson.',
    cast: [
      { about: 'woman, 64, night-shift building cleaner, warm and bossy', to: 'junior', style: S('casual', { endings: ['〜なさいよ', '〜だよ'], fillers: ['ほら', 'あんた'], self: 'あたし', aizuchi: ['うんうん', 'そうかい', 'まあ'], quirks: 'Feeds people; calls him あんた fondly.' }) },
      { about: 'man, 23, security guard, shy and polite', to: 'senior', style: S('polite', { slang: 1, endings: ['〜っす', '〜です'], fillers: ['あ、', 'いや'], self: '僕', aizuchi: ['はい', 'そうっすね'], quirks: 'Can\'t say no to food.' }) },
    ],
  },
  {
    id: 'umbrella-mixup', spot: 'midtown', when: ['evening'], weather: 'rain',
    seed: 'Two office workers who don\'t know each other realise they have each other\'s identical clear plastic umbrella. Apologies, the ritual of checking which is whose (a sticker? a scratch?), and laughing about it.',
    cast: [
      { about: 'woman, 31, accountant, apologetic', to: 'stranger', style: S('polite', { endings: ['〜ですよね', '〜ません'], fillers: ['あ、すみません', 'え、'], aizuchi: ['はい', 'あ、はい'], quirks: 'Apologises at the start of every line.' }) },
      { about: 'man, 44, sales manager, jovial', to: 'stranger', style: S('polite', { endings: ['〜ですよね', '〜ですねえ'], fillers: ['いやいや', 'ははは'], self: '私', aizuchi: ['ええ', 'いやいや'], quirks: 'Laughs things off; makes a dad joke.' }) },
    ],
  },

  // ---- The 7-Eleven just north of the crossing ----
  {
    id: 'clerk-regular', spot: 'konbini', when: ['morning'], weather: 'any',
    seed: 'A Vietnamese clerk taking a smoke break outside chats with a regular, a construction worker who buys the same coffee every morning. He teases her, she teases back in careful but natural Japanese; they talk about her studies and his back pain.',
    cast: [
      { about: 'woman, 24, Vietnamese konbini clerk and language-school student, quick and cheerful', to: 'regular', style: S('polite', { endings: ['〜ですよ', '〜ですか？'], fillers: ['えー', 'ほんとに？'], aizuchi: ['はい', 'へえ', 'そうですか'], quirks: 'Careful grammar, natural rhythm; teases back with a straight face.' }) },
      { about: 'man, 52, construction worker, gruff but kind regular', to: 'regular', style: S('rough', { endings: ['〜だろ', '〜よ'], fillers: ['おう', 'まあな'], self: '俺', aizuchi: ['おう', 'へえ', 'そうか'], quirks: 'Calls her by a nickname; grumbles about his back.' }) },
    ],
  },
  {
    id: 'hangover', spot: 'konbini', when: ['morning'], weather: 'any',
    seed: 'Two young men who stayed out all night buy sports drinks and onigiri, barely speaking. Groans, half-sentences, trying to remember what happened and who paid.',
    cast: [
      { about: 'man, 25, office worker, hungover and regretful', to: 'friend', style: S('casual', { slang: 2, endings: ['〜わ', '〜って'], fillers: ['うー', 'やば'], self: '俺', aizuchi: ['うん', 'あー'], pace: 'slow', swears: true, quirks: 'Mumbles; trails off mid-sentence.' }) },
      { about: 'man, 25, his friend, less hungover and amused', to: 'friend', style: S('casual', { slang: 2, endings: ['〜じゃん', '〜だろ'], fillers: ['お前さ', 'いや'], self: '俺', aizuchi: ['うん', 'ははっ', 'まあな'], quirks: 'Reminds him of embarrassing things he did.' }) },
    ],
  },
  {
    id: 'konbini-lunch', spot: 'konbini', when: ['lunch'], weather: 'any',
    seed: 'Two office workers deciding on konbini lunch: one is "on a diet" and talks herself from salad chicken into fried chicken; the other just wants the new limited dessert.',
    cast: [
      { about: 'woman, 30, HR staff, talks herself into things', to: 'peer', style: S('casual', { slang: 1, endings: ['〜かな', '〜よね'], fillers: ['いや、でも', 'うーん'], aizuchi: ['うん', 'わかる'], quirks: 'Argues with herself out loud.' }) },
      { about: 'woman, 31, accountant, cheerfully indulgent', to: 'peer', style: S('casual', { slang: 1, endings: ['〜じゃん', '〜って'], fillers: ['いいじゃん', 'ねえ'], aizuchi: ['うんうん', 'いいね'], quirks: 'Enabler; reads new product names aloud.' }) },
    ],
  },
  {
    id: 'taxi-drivers', spot: 'konbini', when: ['afternoon', 'night'], weather: 'any',
    seed: 'Two taxi drivers on a coffee break by their cabs: the veteran grumbles about the old days and app dispatch; the younger one likes the apps and tourists. Shop talk with real driver words (実車, 空車, ロング).',
    cast: [
      { about: 'man, 61, veteran taxi driver, grumbling', to: 'junior', style: S('rough', { endings: ['〜だよ', '〜ねえ'], fillers: ['ったく', '昔はよ'], self: '俺', aizuchi: ['おう', 'へっ'], pace: 'slow', quirks: 'Downtown Tokyo speech (〜ねえ for ない).' }) },
      { about: 'man, 34, younger taxi driver, upbeat', to: 'senior', style: S('polite', { slang: 1, endings: ['〜っすよ', '〜ですって'], fillers: ['いやいや', 'でも'], aizuchi: ['はい', 'ですよね', 'まあ'], quirks: 'Respectful but argues his point.' }) },
    ],
  },
  {
    id: 'courier-address', spot: 'konbini', when: ['afternoon'], weather: 'any',
    seed: 'A courier who can\'t find an address asks an old lady who has lived in Roppongi all her life. She knows exactly who lives there, their family history, and gives directions by landmarks that no longer exist.',
    cast: [
      { about: 'man, 30, parcel courier, in a hurry but polite', to: 'stranger', style: S('polite', { endings: ['〜ですか', '〜ですね'], fillers: ['すみません', 'あ、'], self: '自分', aizuchi: ['はい', 'はい、はい'], pace: 'fast', quirks: 'Keeps glancing at the time.' }) },
      { about: 'woman, 79, lifelong Roppongi resident, chatty', to: 'stranger', style: S('polite', { endings: ['〜のよ', '〜でしょう'], fillers: ['あのね', 'ほら'], aizuchi: ['ええ', 'そうそう'], pace: 'slow', quirks: 'Old Tokyo speech; goes off on tangents about the neighbourhood.' }) },
    ],
  },
  {
    id: 'osaka-tokyo', spot: 'konbini', when: ['evening'], weather: 'any',
    seed: 'A university student from Osaka and his Tokyo friend argue happily about Tokyo versus Osaka: which side to stand on escalators, okonomiyaki, people who don\'t do tsukkomi. Classic boke and tsukkomi rhythm.',
    cast: [
      { about: 'man, 19, university student from Osaka, quick-witted', to: 'friend', style: S('casual', { dialect: 'kansai', slang: 2, endings: ['〜やん', '〜ねん'], fillers: ['なんでやねん', 'ほんま'], self: '俺', aizuchi: ['せやな', 'ほんで？'], pace: 'fast', quirks: 'Demands a tsukkomi when he jokes.' }) },
      { about: 'man, 19, Tokyo-born university student, laid-back', to: 'friend', style: S('casual', { slang: 2, endings: ['〜じゃん', '〜でしょ'], fillers: ['いや', 'てか'], self: '俺', aizuchi: ['うん', 'はいはい', 'それな'], quirks: 'Refuses to do tsukkomi on purpose.' }) },
    ],
  },
  {
    id: 'after-karaoke', spot: 'konbini', when: ['night'], weather: 'any',
    seed: 'Two friends coming out of karaoke buy ice cream. Their voices are hoarse, one keeps humming the last song, and they realise they have missed the last train: manga café or taxi?',
    cast: [
      { about: 'woman, 22, university student, giddy', to: 'friend', style: S('casual', { slang: 3, endings: ['〜すぎ', '〜じゃん'], fillers: ['やばい', 'え、待って'], aizuchi: ['それな', 'わかる'], pace: 'fast', quirks: 'Hums and sings fragments; laughs a lot.' }) },
      { about: 'woman, 23, part-time café worker, practical', to: 'friend', style: S('casual', { slang: 2, endings: ['〜って', '〜よ'], fillers: ['ちょっと', 'てか'], aizuchi: ['うん', 'はいはい'], quirks: 'Checks train apps, does the maths.' }) },
    ],
  },
  {
    id: 'one-more-bar', spot: 'konbini', when: ['night'], weather: 'any',
    seed: 'A drunk section chief insists his young subordinate come to "just one more" bar (もう一軒). The subordinate declines with every polite excuse in the book until one finally works.',
    cast: [
      { about: 'man, 51, section chief, drunk and insistent', to: 'junior', style: S('polite', { endings: ['〜だろ', '〜って'], fillers: ['いいから', 'なあ'], self: '俺', aizuchi: ['うん', 'おう'], quirks: 'Repeats もう一軒 and pats shoulders.' }) },
      { about: 'man, 26, his subordinate, polite and desperate to go home', to: 'senior', style: S('polite', { endings: ['〜ですけど', '〜まして'], fillers: ['あ、いや', 'ちょっと'], self: '僕', aizuchi: ['はい', 'いや、もう'], quirks: 'Excuses that trail off (明日ちょっと…).' }) },
    ],
  },
  {
    id: 'one-umbrella', spot: 'konbini', when: ['evening'], weather: 'rain',
    seed: 'A mother and her 15-year-old son caught in the rain argue over buying one plastic umbrella or two. He refuses to share an umbrella with his mother in public.',
    cast: [
      { about: 'woman, 42, nurse, practical and teasing', to: 'child', style: S('casual', { endings: ['〜でしょ', '〜の'], fillers: ['もう', 'ほら'], aizuchi: ['はいはい', 'へえ'], quirks: 'Teases him about being embarrassed.' }) },
      { about: 'boy, 15, high school freshman, embarrassed', to: 'family', style: S('casual', { slang: 2, endings: ['〜し', '〜って'], fillers: ['いや', 'は？'], self: '俺', aizuchi: ['ん', 'いいって'], quirks: 'Whispers so nobody hears.' }) },
    ],
  },
  {
    id: 'forgot-wallet', spot: 'konbini', when: ['lunch', 'afternoon'], weather: 'any',
    seed: 'A man at the register realises he left his wallet and phone at the office; his friend pays and will never let him forget it. They talk about PayPay and paying back.',
    cast: [
      { about: 'man, 35, salesman, scatterbrained', to: 'friend', style: S('casual', { endings: ['〜わ', '〜って'], fillers: ['うわ', 'まじか'], self: '俺', aizuchi: ['うん', 'わかったって'], quirks: 'Pats every pocket twice.' }) },
      { about: 'man, 36, his friend, smug', to: 'friend', style: S('casual', { endings: ['〜な', '〜ぞ'], fillers: ['はい出た', 'お前'], self: '俺', aizuchi: ['うん', 'はいはい'], quirks: 'Counts the debts out loud.' }) },
    ],
  },
  {
    id: 'morning-walkers', spot: 'konbini', when: ['morning'], weather: 'any',
    seed: 'Two retired men on their morning walk buy a newspaper and talk about their health checkups, their wives, and the baseball. Slow, comfortable, lots of silences.',
    cast: [
      { about: 'man, 73, retired civil engineer, steady', to: 'friend', style: S('casual', { endings: ['〜だな', '〜かね'], fillers: ['まあ', 'うーん'], self: '僕', aizuchi: ['うん', 'そうだな'], pace: 'slow', quirks: 'Long pauses; quotes his doctor.' }) },
      { about: 'man, 76, retired shopkeeper, joker', to: 'friend', style: S('rough', { endings: ['〜よ', '〜だろ'], fillers: ['なあに', 'おいおい'], self: 'わし', aizuchi: ['おう', 'ははは'], pace: 'slow', quirks: 'Turns everything into a joke about his wife.' }) },
    ],
  },

  // ---- Hinokicho Park (檜町公園), behind Midtown ----
  {
    id: 'radio-taiso', spot: 'park', when: ['morning'], weather: 'any',
    seed: 'After morning radio exercises (ラジオ体操), two women in their seventies chat: aches, a grandchild\'s entrance exam, a recipe, and who didn\'t show up today.',
    cast: [
      { about: 'woman, 76, retired, lively and nosy', to: 'friend', style: S('polite', { endings: ['〜のよ', '〜わよ'], fillers: ['あらやだ', 'ちょっと'], aizuchi: ['そうそう', 'あらま', 'ええ'], pace: 'normal', quirks: 'Knows everyone\'s business.' }) },
      { about: 'woman, 72, retired, gentle and a worrier', to: 'friend', style: S('polite', { endings: ['〜かしら', '〜わね'], fillers: ['まあ', 'でもねえ'], aizuchi: ['ええ', 'まあ', 'そうねえ'], pace: 'slow', quirks: 'Worries about everyone.' }) },
    ],
  },
  {
    id: 'new-dad', spot: 'park', when: ['morning', 'afternoon'], weather: 'any',
    seed: 'A new father on paternity leave, pushing a stroller and exhausted, gets advice from an experienced mother at the playground. Sleep, crying at night, and how his own parents think men shouldn\'t take leave.',
    cast: [
      { about: 'man, 33, IT company employee on paternity leave, exhausted', to: 'stranger', style: S('polite', { endings: ['〜んですよ', '〜ですかね'], fillers: ['いやー', 'もう'], self: '僕', aizuchi: ['はい', 'あー', 'なるほど'], pace: 'slow', quirks: 'Yawns; laughs tiredly.' }) },
      { about: 'woman, 41, mother of three, brisk and kind', to: 'stranger', style: S('polite', { endings: ['〜ですよー', '〜ですからね'], fillers: ['大丈夫', 'あるある'], aizuchi: ['うんうん', 'わかります'], quirks: 'Slips into casual as she relaxes.' }) },
    ],
  },
  {
    id: 'quitting', spot: 'park', when: ['lunch'], weather: 'any',
    seed: 'Two colleagues eating bento on a park bench. One quietly admits she\'s thinking of quitting to go back to her hometown; the other is shocked, then supportive, then sad.',
    cast: [
      { about: 'woman, 28, office worker, thoughtful and hesitant', to: 'peer', style: S('casual', { endings: ['〜かなって', '〜けど'], fillers: ['実はさ', 'うーん'], aizuchi: ['うん', 'そう'], pace: 'slow', quirks: 'Starts sentences she doesn\'t finish.' }) },
      { about: 'woman, 29, her colleague, expressive', to: 'peer', style: S('casual', { slang: 1, endings: ['〜じゃん', '〜の？'], fillers: ['え、', 'うそ'], aizuchi: ['うんうん', 'え、まじで'], quirks: 'Reacts loudly, then softens.' }) },
    ],
  },
  {
    id: 'runners', spot: 'park', when: ['morning'], weather: 'any',
    seed: 'Two runners from the same running club stretch after a lap of the park and compare marathon times, competitive while pretending not to be.',
    cast: [
      { about: 'man, 42, lawyer, competitive and boastful', to: 'peer', style: S('casual', { endings: ['〜だよ', '〜けどね'], fillers: ['いやー', 'まあね'], self: '俺', aizuchi: ['うん', 'へえ'], quirks: 'Humblebrags.' }) },
      { about: 'woman, 39, nurse, faster than him and sly', to: 'peer', style: S('casual', { endings: ['〜でしょ', '〜よ'], fillers: ['へえ', 'ふーん'], aizuchi: ['ふーん', 'すごーい'], quirks: 'Mock-impressed すごーい.' }) },
    ],
  },
  {
    id: 'sketching', spot: 'park', when: ['afternoon'], weather: 'any',
    seed: 'An art student sketching the pond is interrupted by a gruff old man who peers at her drawing and criticises it, then turns out to have been a painter himself and gives her real advice.',
    cast: [
      { about: 'woman, 20, art university student, shy but stubborn', to: 'stranger', style: S('polite', { endings: ['〜ですけど', '〜ですか'], fillers: ['あ、', 'えっと'], aizuchi: ['はい', 'あ、はい'], quirks: 'Defends her choices quietly.' }) },
      { about: 'man, 77, retired sign painter, gruff', to: 'stranger', style: S('rough', { endings: ['〜だな', '〜だろ'], fillers: ['ふん', 'ほう'], self: 'わし', aizuchi: ['うん', 'ふむ'], pace: 'slow', quirks: 'Blunt, then unexpectedly kind.' }) },
    ],
  },
  {
    id: 'shogi-bench', spot: 'park', when: ['afternoon'], weather: 'any',
    seed: 'Two retirees play shogi on a bench. The older one is sharp and smug; the younger one keeps losing and asking to take back a move (待った).',
    cast: [
      { about: 'man, 84, retired school principal, sharp and smug', to: 'junior', style: S('rough', { endings: ['〜だな', '〜ぞ'], fillers: ['ほれ', 'ふふ'], self: 'わし', aizuchi: ['うむ', 'ほう'], pace: 'slow', quirks: 'Hums while thinking.' }) },
      { about: 'man, 67, recently retired salaryman, a sore loser', to: 'senior', style: S('polite', { endings: ['〜ですよ', '〜ますって'], fillers: ['あっ', 'ちょっと'], self: '僕', aizuchi: ['はい', 'うーん'], quirks: 'Begs 待った; respectful but whiny.' }) },
    ],
  },
  {
    id: 'confession-practice', spot: 'park', when: ['evening'], weather: 'any',
    seed: 'A high school boy rehearses confessing his feelings to a girl, using his best friend as a stand-in. The friend plays the girl badly on purpose and gives terrible advice.',
    cast: [
      { about: 'boy, 17, high school student, nervous romantic', to: 'friend', style: S('casual', { slang: 2, endings: ['〜けど', '〜じゃん'], fillers: ['いや、その', 'あー'], self: '俺', aizuchi: ['うん', 'うるせえ'], pace: 'fast', quirks: 'Stammers; restarts the speech.' }) },
      { about: 'boy, 17, his best friend, a clown', to: 'friend', style: S('casual', { slang: 3, endings: ['〜っしょ', '〜じゃね？'], fillers: ['はい、カット', 'いや'], self: '俺', aizuchi: ['ははっ', 'それな'], quirks: 'Plays the girl in a falsetto; laughs at his own jokes.' }) },
    ],
  },
  {
    id: 'rent-talk', spot: 'park', when: ['evening'], weather: 'any',
    seed: 'A couple in their thirties walking home talk about the rent renewal (更新料) and whether to leave Roppongi for somewhere cheaper with more room. She wants space; he loves the neighbourhood.',
    cast: [
      { about: 'woman, 34, product designer, practical planner', to: 'partner', style: S('casual', { endings: ['〜でしょ', '〜よね'], fillers: ['だってさ', 'うーん'], aizuchi: ['うん', 'まあね'], quirks: 'Does the numbers out loud.' }) },
      { about: 'man, 36, bar manager, romantic about Roppongi', to: 'partner', style: S('casual', { endings: ['〜じゃん', '〜けどさ'], fillers: ['いや、でも', 'なんか'], self: '俺', aizuchi: ['うん', 'たしかに'], quirks: 'Changes the subject when losing.' }) },
    ],
  },
  {
    id: 'insomnia', spot: 'park', when: ['night'], weather: 'any',
    seed: 'Late at night, a woman who can\'t sleep meets a neighbour walking his dog. Quiet, hushed talk about work stress and the city at night; a small, kind moment between near-strangers.',
    cast: [
      { about: 'woman, 35, editor at a publishing house, can\'t sleep', to: 'acquaintance', style: S('polite', { endings: ['〜ですよね', '〜んです'], fillers: ['なんか', 'まあ'], aizuchi: ['はい', 'ええ'], pace: 'slow', quirks: 'Speaks softly; long pauses.' }) },
      { about: 'man, 48, chef who finishes late, calm', to: 'acquaintance', style: S('polite', { endings: ['〜ですね', '〜ですよ'], fillers: ['まあ', 'うん'], self: '僕', aizuchi: ['うん', 'そうですか'], pace: 'slow', quirks: 'Few words, gentle humour.' }) },
    ],
  },
  {
    id: 'grandma-akita', spot: 'park', when: ['afternoon'], weather: 'rain',
    seed: 'A grandmother visiting from Akita and her university-student granddaughter shelter from the rain under the park pavilion. The grandmother remembers the snow back home and her own youth in Tōhoku-ben; the granddaughter teases her and asks for stories.',
    cast: [
      { about: 'woman, 78, grandmother from Akita, warm storyteller', to: 'family', style: S('casual', { dialect: 'tohoku', endings: ['〜だべ', '〜べさ'], fillers: ['んだ', 'なんも'], self: 'おら', aizuchi: ['んだんだ', 'んだな'], pace: 'slow', quirks: 'Dialect thick; laughs softly.' }) },
      { about: 'woman, 20, university student in Tokyo, affectionate', to: 'family', style: S('casual', { slang: 1, endings: ['〜じゃん', '〜の？'], fillers: ['えー', 'ばあちゃん'], aizuchi: ['うん', 'へえ', 'それで？'], quirks: 'Copies a dialect word back to tease her.' }) },
    ],
  },
  {
    id: 'park-cat', spot: 'park', when: ['afternoon'], weather: 'any',
    seed: 'Two friends find the park\'s stray cat and try to get a photo. Baby-talk to the cat, an argument about whether it likes them, and one sneezing because she\'s allergic.',
    cast: [
      { about: 'woman, 26, nail artist, cat-obsessed', to: 'friend', style: S('casual', { slang: 2, endings: ['〜すぎ', '〜ねー'], fillers: ['やばい', 'ちょっと'], aizuchi: ['うんうん', 'わかる'], quirks: 'Switches to a high cat-voice (〜でちゅか) for the cat.' }) },
      { about: 'woman, 26, office worker, allergic, deadpan', to: 'friend', style: S('casual', { slang: 1, endings: ['〜けど', '〜って'], fillers: ['いや', 'てか'], aizuchi: ['うん', 'はいはい'], quirks: 'Sneezes mid-sentence; dry comments.' }) },
    ],
  },
]
