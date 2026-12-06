// Everyone on the street is someone you can talk to. The people with whole
// days written for them (life.ts) have their own approach lines; the rest of
// the passers-by (Crowd.tsx) and the pairs at the talking spots (Talkers.tsx)
// get a seeded identity here (same person every visit) and stock lines that
// fit their age and manner, until the everyday tier of people is written.
// Each has a speech style (speech-style.ts) and the bank of lines that
// fits it: polite, keigo, casual, youth slang, Kansai-ben, gruff, the
// 〜っす of a young worker, an older lady's 〜わね. All scripted, so talking
// to them is free.
import type { Look } from './character'
import { FAMILY, GIVEN_F, GIVEN_M, JOBS } from './everyday'
import type { Approach, ApproachLine, LifePerson } from './life'
import { styleOf, type SpeechStyle } from './speech-style'
import type { Voice } from './voices'

type Bank = Approach['lines']
const L = (ja: string, en: string): ApproachLine => ({ ja, en })

/** Polite: most adults talking to a stranger. */
export const POLITE: Bank = {
  greet: [
    L('はい、こんにちは。どうしましたか？', 'Yes, hello. What is it?'),
    L('あ、こんにちは。何かお困りですか？', 'Oh, hello. Do you need help with something?'),
    L('こんにちは。日本語、上手ですね。', 'Hello. Your Japanese is good.'),
    L('はい？ あ、こんにちは。', 'Yes? Oh, hello.'),
  ],
  recommend: [
    L('ミッドタウンの公園は、散歩にいいですよ。', 'The park at Midtown is nice for a walk.'),
    L('六本木ヒルズの展望台、景色がきれいですよ。', 'The observation deck at Roppongi Hills has a beautiful view.'),
    L('この近くのラーメン屋さん、おいしいですよ。', 'There’s a good ramen shop near here.'),
    L('国立新美術館は、建物だけでも見る価値がありますよ。', 'The National Art Center is worth seeing just for the building.'),
  ],
  directions: [
    L('駅ならあっちです。交差点を渡ってすぐですよ。', 'The station is that way. Right after you cross the intersection.'),
    L('この道をまっすぐ行って、信号を右です。', 'Go straight along this road and turn right at the lights.'),
    L('すみません、私もこのへんはあまり詳しくなくて…', 'Sorry, I don’t really know this area well either…'),
    L('地図を見ると早いですよ。Mキーで開けます。', 'Looking at a map is quickest. (Press M for the map.)'),
  ],
  topic: [
    L('まあまあです。仕事がちょっと忙しいですね。', 'So-so. Work’s a bit busy.'),
    L('元気ですよ。今日はいい天気ですね。', 'I’m well. Nice weather today, isn’t it.'),
    L('最近、寒くなってきましたね。', 'It’s been getting cold lately, hasn’t it.'),
    L('おかげさまで。週末が楽しみです。', 'Fine, thanks. I’m looking forward to the weekend.'),
  ],
  bye: [
    L('いいえ。じゃあ、気をつけて。', 'Not at all. Take care, then.'),
    L('どういたしまして。楽しんでくださいね。', 'You’re welcome. Enjoy yourself.'),
    L('はい、またどこかで。', 'Sure, see you around.'),
  ],
}

/** Casual: younger people, friendly. */
export const CASUAL: Bank = {
  greet: [
    L('あ、こんにちは！どうしたの？', 'Oh, hi! What’s up?'),
    L('え、日本語話せるの？すごい！', 'Wait, you speak Japanese? Amazing!'),
    L('こんにちは〜。観光？', 'Hi~. Sightseeing?'),
  ],
  recommend: [
    L('ドンキ、おもしろいよ！なんでも売ってる。', 'Don Quijote is fun! They sell everything.'),
    L('夜の六本木、けっこう楽しいよ。', 'Roppongi at night is pretty fun.'),
    L('ヒルズのけやき坂、冬はイルミネーションがきれいだよ。', 'Keyakizaka at Roppongi Hills has pretty lights in winter.'),
    L('このへんのカフェなら、スタバが一番わかりやすいかな。', 'For a café around here, Starbucks is the easiest to find.'),
  ],
  directions: [
    L('駅？あっちだよ。すぐそこ。', 'The station? That way. Right over there.'),
    L('うーん、ごめん、わかんないや。', 'Hmm, sorry, no idea.'),
    L('まっすぐ行って、コンビニの角を曲がって。', 'Go straight and turn at the convenience store corner.'),
  ],
  topic: [
    L('元気だよ！今から友だちとごはん。', 'I’m good! Off to eat with friends now.'),
    L('バイトが忙しくて、ちょっと疲れた〜。', 'My part-time job’s been busy, I’m a bit tired.'),
    L('いい感じ！最近、カメラにはまってるんだ。', 'Pretty good! I’m into photography lately.'),
  ],
  bye: [
    L('うん、じゃあね！', 'Yeah, bye!'),
    L('どういたしまして〜。楽しんでね！', 'No problem~. Have fun!'),
    L('またね！', 'See you!'),
  ],
}

/** Busy: in a hurry, short answers. */
export const BUSY: Bank = {
  greet: [
    L('あ、すみません、ちょっと急いでて…', 'Oh, sorry, I’m in a bit of a hurry…'),
    L('はい、なんでしょう？手短にお願いします。', 'Yes, what is it? Please make it quick.'),
  ],
  recommend: [L('うーん、ヒルズかミッドタウンですかね。', 'Hmm, Roppongi Hills or Midtown, I suppose.')],
  directions: [L('駅はあっちです。じゃあ。', 'The station’s that way. Bye.')],
  topic: [L('いや、今日はバタバタで…すみません。', 'Ah, today’s been hectic… sorry.')],
  bye: [L('いえいえ。失礼します。', 'Not at all. Excuse me.')],
}

/** Keigo: hotel and shop staff, people who are formal with everyone. */
export const KEIGO: Bank = {
  greet: [
    L('はい、いかがなさいましたか？', 'Yes, how may I help you?'),
    L('こんにちは。何かお探しでいらっしゃいますか？', 'Good afternoon. Are you looking for something?'),
    L('失礼いたします。どうかなさいましたか？', 'Excuse me. Is something the matter?'),
  ],
  recommend: [
    L('ミッドタウンのお庭は、ゆっくりお散歩いただけますよ。', 'You can take a leisurely stroll in the gardens at Midtown.'),
    L('六本木ヒルズの展望台は、ぜひ一度ご覧になってください。', 'Please do see the observation deck at Roppongi Hills at least once.'),
    L('国立新美術館は、建物も大変すばらしいですよ。', 'The National Art Center has a truly wonderful building, too.'),
  ],
  directions: [
    L('駅でございましたら、あちらの交差点の角にございます。', 'If it is the station, it is on the corner of that intersection.'),
    L('この道をまっすぐお進みいただいて、信号を右でございます。', 'Please go straight along this road, and it is right at the lights.'),
    L('申し訳ございません、私もこの辺りは詳しくなくて…', 'I am terribly sorry, I am not familiar with this area either…'),
  ],
  topic: [
    L('おかげさまで、元気にしております。', 'I am well, thank you for asking.'),
    L('本日はよいお天気でございますね。', 'It is lovely weather today, is it not.'),
    L('ただいま仕事に戻るところでございます。', 'I am just on my way back to work.'),
  ],
  bye: [
    L('お気をつけていってらっしゃいませ。', 'Please take care on your way.'),
    L('どうぞお楽しみくださいませ。', 'Please do enjoy yourself.'),
    L('失礼いたします。', 'If you will excuse me.'),
  ],
}

/** Youth slang: students and the young, chatty with anyone their age. */
export const SLANG: Bank = {
  greet: [
    L('え、待って、日本語しゃべれんの？やば！', 'Wait, you can speak Japanese? No way!'),
    L('どしたの？迷子系？', 'What’s up? Lost or something?'),
    L('こんちゃー。なんか用？', 'Heyo. Need something?'),
  ],
  recommend: [
    L('ヒルズの夜景、ガチでエモいよ。', 'The night view from the Hills is seriously aesthetic.'),
    L('ドンキ行こ、ドンキ。マジなんでもあるから。', 'Go to Donki. They literally have everything.'),
    L('このへんのタピオカ、まだ普通にうまいよ。', 'The bubble tea around here is still legit good.'),
  ],
  directions: [
    L('駅？そこの角曲がったらすぐ。ワンチャン迷わない。', 'The station? Right after that corner. You probably won’t get lost.'),
    L('うわ、ごめん、方向音痴だからわかんない。', 'Ugh, sorry, I’ve got zero sense of direction.'),
    L('マップ見たほうが早くない？', 'Wouldn’t the map be quicker?'),
  ],
  topic: [
    L('今からカラオケ。テンション上がるわ〜。', 'Off to karaoke now. So hyped.'),
    L('バイト終わりで、もう眠すぎる。', 'Just finished my part-time job, I’m way too sleepy.'),
    L('それな〜。六本木、人多すぎ。', 'Right?? Way too many people in Roppongi.'),
  ],
  bye: [
    L('じゃね〜！', 'Later!'),
    L('おけ、がんばって〜！', 'Okay, good luck!'),
    L('ばいばーい。', 'Byeee.'),
  ],
}

/** Kansai-ben: visitors from Osaka. */
export const KANSAI: Bank = {
  greet: [
    L('はいはい、どないしたん？', 'Yes, yes, what’s the matter?'),
    L('え、日本語しゃべれるん？めっちゃすごいやん！', 'Oh, you speak Japanese? That’s amazing!'),
    L('こんにちは〜。うちらも観光やねん。', 'Hi~. We’re sightseeing too.'),
  ],
  recommend: [
    L('ヒルズの展望台、ほんまにきれいやったで。', 'The deck at the Hills was really beautiful.'),
    L('たこ焼きやったら、大阪のほうがうまいけどな。', 'If it’s takoyaki, Osaka’s is better, mind you.'),
    L('ドンキ、おもろいで。なんでも売ってるわ。', 'Donki’s fun. They sell everything.'),
  ],
  directions: [
    L('ごめんやで、うちらも東京よう知らんねん。', 'Sorry, we don’t really know Tokyo either.'),
    L('駅やったら、あっちちゃうかな。', 'If it’s the station, I think it’s over there.'),
    L('まっすぐ行ったらええと思うわ。', 'I reckon you just go straight.'),
  ],
  topic: [
    L('東京は人多すぎてしんどいわ〜。', 'Tokyo’s so crowded, it’s exhausting.'),
    L('今日は買い物しに来てん。めっちゃ楽しいで。', 'We came to shop today. It’s great fun.'),
    L('ほんま寒なってきたなあ。', 'It’s really got cold, hasn’t it.'),
  ],
  bye: [
    L('ほな、またな〜！', 'Right then, see you!'),
    L('おおきに。気いつけてな。', 'Thanks. Take care now.'),
    L('ほな、楽しんでや！', 'Well, enjoy yourself!'),
  ],
}

/** Gruff: older men and some workers who talk down to strangers. */
export const ROUGH: Bank = {
  greet: [
    L('おう、なんだ？', 'Yeah, what?'),
    L('ん？なんか用か？', 'Hm? You want something?'),
    L('おっ、日本語できんのか。で、どうした？', 'Oh, you can speak Japanese. So, what is it?'),
  ],
  recommend: [
    L('うまいもん食いたきゃ、裏の定食屋に行け。', 'If you want good food, go to the set-meal place round the back.'),
    L('ヒルズ？あんなとこ高いだけだぞ。', 'The Hills? That place is just expensive.'),
  ],
  directions: [
    L('駅ならあっちだ。すぐわかる。', 'Station’s that way. You can’t miss it.'),
    L('知らねえな。交番で聞きな。', 'Dunno. Ask at the police box.'),
  ],
  topic: [
    L('まあ、ぼちぼちだな。', 'Eh, getting by.'),
    L('仕事だよ、仕事。休みなんかねえよ。', 'Work, work. No days off for me.'),
  ],
  bye: [
    L('おう、じゃあな。', 'Yeah, see ya.'),
    L('気ぃつけて行けよ。', 'Watch yourself out there.'),
  ],
}

/** 〜っす: young workers, sporty types, polite-ish to a stranger. */
export const SUSU: Bank = {
  greet: [
    L('ちわっす！どうしたんすか？', 'Hey there! What’s up?'),
    L('あ、はい、なんすか？', 'Oh, yeah, what is it?'),
  ],
  recommend: [
    L('ラーメンなら、この先の店がマジうまいっす。', 'For ramen, the shop up ahead is seriously good.'),
    L('ジムっすか？ヒルズの近くにあるっすよ。', 'A gym? There’s one near the Hills.'),
  ],
  directions: [
    L('駅っすか？あっちっす。すぐっすよ。', 'The station? It’s that way. Real close.'),
    L('すんません、自分、このへん詳しくないっす。', 'Sorry, I don’t know this area well.'),
  ],
  topic: [
    L('現場終わりで、腹ペコっす。', 'Just finished at the site, I’m starving.'),
    L('いや〜、今日も暑かったっすね。', 'Man, it was hot again today, huh.'),
  ],
  bye: [
    L('うっす、お疲れっす！', 'Right, take it easy!'),
    L('じゃ、失礼しまっす！', 'Okay, I’m off!'),
  ],
}

/** An older lady: gentle, old-fashioned 〜わね, 〜のよ. */
export const ELDER: Bank = {
  greet: [
    L('あら、こんにちは。どうなさったの？', 'Oh, hello. What’s the matter, dear?'),
    L('まあ、日本語がお上手ねえ。', 'My, your Japanese is good.'),
  ],
  recommend: [
    L('ミッドタウンのお庭、季節ごとにきれいなのよ。', 'The gardens at Midtown are lovely every season.'),
    L('この先の和菓子屋さん、おいしいわよ。', 'The Japanese sweet shop up ahead is delicious.'),
  ],
  directions: [
    L('駅なら、あの角を曲がったところよ。', 'The station is just around that corner.'),
    L('あらごめんなさい、私もよくわからないのよ。', 'Oh, I’m sorry, I’m not quite sure myself.'),
  ],
  topic: [
    L('孫に会いに来たのよ。楽しみだわ。', 'I came to see my grandchild. I’m looking forward to it.'),
    L('すっかり寒くなったわねえ。', 'It’s turned quite cold, hasn’t it.'),
  ],
  bye: [
    L('お気をつけてね。', 'Take care, now.'),
    L('楽しんでいらしてね。', 'Do enjoy yourself.'),
  ],
}

/** The bartender at Ant 'n Bee: friendly shop keigo, all about the beer. */
export const BAR_STAFF: Bank = {
  greet: [
    L('いらっしゃいませ！何になさいますか？', 'Welcome! What can I get you?'),
    L('こんばんは！今日はお一人ですか？', 'Good evening! Just you today?'),
    L('いらっしゃいませ。ゆっくりしていってくださいね。', 'Welcome. Take your time and relax.'),
  ],
  recommend: [
    L('今日はIPAがおすすめです。香りがすごくいいですよ。', 'I’d recommend the IPA today. It smells amazing.'),
    L('初めてなら、飲みやすいペールエールはいかがですか？', 'If it’s your first time, how about the easy-drinking pale ale?'),
    L('黒板のビールは全部日本のクラフトビールなんですよ。', 'All the beers on the blackboard are Japanese craft beers.'),
    L('迷ったら、ハーフサイズで何種類か飲み比べもできますよ。', 'If you can’t decide, you can try a few in half sizes.'),
  ],
  directions: [
    L('お手洗いは奥の右側です。', 'The restroom is at the back on the right.'),
    L('駅なら、階段を上がって左にまっすぐです。交差点まですぐですよ。', 'For the station, go up the stairs and straight on to the left. The crossing is close.'),
    L('テーブル席は奥にございます。お好きな席へどうぞ。', 'The tables are at the back. Sit wherever you like.'),
  ],
  topic: [
    L('おかげさまで、今日はけっこう忙しいです。', 'Thanks for asking, it’s pretty busy today.'),
    L('元気です！週末はもっと混むんですよ。', 'I’m good! It gets even busier on weekends.'),
    L('最近、新しいタップが入ったんです。楽しみにしててください。', 'We just got a new beer on tap. Look forward to it.'),
  ],
  bye: [
    L('ありがとうございました！またお越しください。', 'Thank you! Please come again.'),
    L('階段、急なので気をつけてくださいね。', 'The stairs are steep, so watch your step.'),
    L('ありがとうございます。いってらっしゃい！', 'Thank you. Have a good one!'),
  ],
}

/** Regulars at Ant 'n Bee keep their own manner, but recommend the beer. */
const BAR_GUEST_RECOMMEND = {
  polite: [
    L('ここのIPA、おいしいですよ。ぜひ飲んでみてください。', 'The IPA here is great. You should try it.'),
    L('黒板のビール、毎週ちょっとずつ変わるんですよ。', 'The beers on the blackboard change a little every week.'),
    L('ハーフサイズで飲み比べするのが好きなんです。', 'I like trying a few in half sizes.'),
  ],
  casual: [
    L('ここのIPA、マジでうまいよ。飲んでみて！', 'The IPA here is really good. Try it!'),
    L('迷ったら、バーテンさんにおすすめ聞くといいよ。', 'If you can’t decide, ask the bartender for a pick.'),
    L('黒ビールもいいよ。けっこう飲みやすい。', 'The dark beer’s good too. Pretty easy to drink.'),
  ],
}

/** Someone in Ant 'n Bee: the bartender, or one of the regulars. */
export function barPerson(id: string, seed: number, look: Look, staff: boolean, female?: boolean): LifePerson {
  const p = passerby(id, seed, look, female)
  const a = p.approach!
  if (staff)
    return {
      ...p,
      age: 24 + (seed % 14),
      occupation: "bartender at Ant 'n Bee (a basement craft beer bar)",
      style: { ...p.style!, register: 'keigo' },
      approach: { ...a, openness: 'chatty', register: 'keigo', topics: ['Japanese craft beer', 'what’s on tap today'], knows: ['the beer list', 'where the restroom is', 'the way to the station'], lines: BAR_STAFF },
    }
  const casual = a.register === 'casual'
  return {
    ...p,
    occupation: `${p.occupation}, a regular at Ant 'n Bee`,
    approach: { ...a, openness: a.openness === 'busy' ? 'polite-brief' : a.openness, topics: ['Japanese craft beer'], lines: { ...a.lines, recommend: casual ? BAR_GUEST_RECOMMEND.casual : BAR_GUEST_RECOMMEND.polite } },
  }
}

/** The stock banks, and which voices can say each (by voiceFor's rules:
 *  women's and men's voices, the older ones for older people), so the
 *  voicing scripts don't voice lines nobody can say in that voice. */
export const BANKS: { bank: Bank; voices: (v: Voice, name: string) => boolean }[] = [
  { bank: POLITE, voices: () => true },
  { bank: CASUAL, voices: (v, n) => !v.older && n !== '青山龍星' },
  { bank: BUSY, voices: () => true },
  { bank: KEIGO, voices: () => true },
  { bank: SLANG, voices: (v, n) => !v.older && n !== '青山龍星' },
  { bank: KANSAI, voices: () => true },
  { bank: ROUGH, voices: (v) => !v.female },
  { bank: SUSU, voices: (v, n) => !v.female && !v.older && n !== '青山龍星' },
  { bank: ELDER, voices: (v) => !!v.female && !!v.older },
  { bank: BAR_STAFF, voices: (v) => !v.older },
  { bank: { recommend: BAR_GUEST_RECOMMEND.polite } as Bank, voices: () => true },
  { bank: { recommend: BAR_GUEST_RECOMMEND.casual } as Bank, voices: (v, n) => !v.older && n !== '青山龍星' },
]

/** The stock lines that fit a speech style. */
export function bankFor(style: SpeechStyle, age: number, female: boolean, busy: boolean): Bank {
  if (busy && style.register !== 'rough') return BUSY
  if (style.dialect === 'kansai') return KANSAI
  if (style.endings.includes('〜っす')) return SUSU
  switch (style.register) {
    case 'rough':
      return female ? CASUAL : ROUGH
    case 'keigo':
      return KEIGO
    case 'casual':
      return style.slang >= 2 ? SLANG : CASUAL
    case 'polite':
      return female && age >= 60 ? ELDER : POLITE
  }
}

function seeded(seed: number) {
  let s = seed >>> 0 || 1
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296)
}

/** A passer-by: who they are and what they say if you walk up. */
export function passerby(id: string, seed: number, look: Look, female?: boolean, heardAs?: string, style?: SpeechStyle): LifePerson {
  const r = seeded(seed)
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)]
  const woman = female ?? (look.longHair ? r() < 0.85 : r() < 0.25)
  let [family, familyEn] = pick(FAMILY)
  let [name, nameEn] = pick(woman ? GIVEN_F : GIVEN_M)
  // Someone you overheard keeps the name you heard (no honorific).
  const heard = heardAs?.replace(/(さん|くん|ちゃん|様)$/, '').trim()
  if (heard) [family, familyEn, name, nameEn] = ['', '', heard, heard]
  const age = Math.round(18 + r() * r() * 55)
  const job = age < 23 ? pick(JOBS.other.slice(0, 2)) : age > 66 ? 'retiree' : pick(r() < 0.6 ? JOBS.office : r() < 0.7 ? JOBS.service : JOBS.other)
  const busy = r() < 0.15
  const gender = woman ? 'female' : 'male'
  const speaks = style ?? styleOf({ id, age, gender, occupation: job })
  const casual = !busy && (speaks.register === 'casual' || speaks.register === 'rough')
  return {
    id,
    name,
    family,
    nameEn: `${nameEn} ${familyEn}`,
    age,
    gender,
    occupation: job,
    personality: '',
    mood: '',
    look,
    voice: '',
    style: speaks,
    approach: {
      openness: busy ? 'busy' : casual ? 'chatty' : 'polite-brief',
      register: speaks.register === 'rough' ? 'casual' : speaks.register,
      topics: [],
      knows: [],
      avoids: '',
      lines: bankFor(speaks, age, woman, busy),
    },
  }
}

export function hashId(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}
