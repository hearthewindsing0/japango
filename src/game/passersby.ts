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
import { ageOf, dayPart, KINDS, type CrowdKind, type DayPart } from './crowd-mix'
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

/** Staff at the other places you can walk into, and on the trains. */
export const BARISTA: Bank = {
  greet: [
    L('こんにちは！ご注文はお決まりですか？', 'Hello! Have you decided what to order?'),
    L('いらっしゃいませ。店内でお召し上がりですか？', 'Welcome. Will you be having it here?'),
    L('こんにちは。今日はどうされますか？', 'Hi. What can I get you today?'),
  ],
  recommend: [
    L('今の季節限定のラテ、人気ですよ。', 'The seasonal latte is popular right now.'),
    L('甘いのがお好きなら、キャラメルマキアートがおすすめです。', 'If you like sweet drinks, I’d recommend the caramel macchiato.'),
    L('ドリップコーヒーなら、すぐお出しできますよ。', 'A drip coffee I can give you right away.'),
  ],
  directions: [
    L('お手洗いは店の奥にございます。', 'The restroom is at the back of the store.'),
    L('お受け取りは、あちらのランプの下でお待ちください。', 'Please wait for your drink under the lamp over there.'),
    L('ミッドタウンのお庭なら、テラスから出てすぐです。', 'Midtown’s garden is right outside, out past the terrace.'),
  ],
  topic: [
    L('おかげさまで、お昼はすごく混むんです。', 'Thanks for asking. It gets really busy at lunch.'),
    L('元気です！今日はテラス席も気持ちいいですよ。', 'I’m good! The terrace seats are nice today too.'),
  ],
  bye: [
    L('ありがとうございました。いってらっしゃいませ。', 'Thank you. Have a nice day.'),
    L('またお待ちしております！', 'We look forward to seeing you again!'),
  ],
}

export const CLERK: Bank = {
  greet: [
    L('いらっしゃいませー！何かお探しですか？', 'Welcome! Looking for something?'),
    L('いらっしゃいませ。免税もできますよ。', 'Welcome. We can do tax-free too.'),
    L('はい、いらっしゃいませ！', 'Yes, welcome!'),
  ],
  recommend: [
    L('お土産なら、入り口のお菓子コーナーが人気です。', 'For souvenirs, the sweets corner by the entrance is popular.'),
    L('日本のお菓子のまとめ買い、お得ですよ。', 'Buying Japanese snacks in bulk is a good deal.'),
    L('化粧品は奥の方にございます。', 'Cosmetics are toward the back.'),
  ],
  directions: [
    L('レジは奥の左側です。', 'The registers are at the back on the left.'),
    L('上の階へは、奥のエスカレーターをご利用ください。', 'For upstairs, please use the escalator at the back.'),
    L('すみません、それは二階の売り場になります。', 'Sorry, that’s on the second floor.'),
  ],
  topic: [
    L('夜はもっと混みますよ。二十四時間営業なので。', 'It gets busier at night. We’re open 24 hours.'),
    L('元気です！品出しでちょっとバタバタしてます。', 'I’m good! A bit hectic stocking shelves.'),
  ],
  bye: [
    L('ありがとうございました！またお越しくださいませ。', 'Thank you! Please come again.'),
    L('ごゆっくりどうぞー。', 'Take your time.'),
  ],
}

export const MUSEUM_STAFF: Bank = {
  greet: [
    L('こんにちは。ご案内いたしましょうか？', 'Hello. May I help you find something?'),
    L('いらっしゃいませ。チケットはこちらでございます。', 'Welcome. Tickets are here.'),
  ],
  recommend: [
    L('今の企画展、とても好評でございます。', 'The current special exhibition is very well received.'),
    L('三階のブラッスリーからの眺め、おすすめです。', 'I recommend the view from the brasserie on the third floor.'),
    L('このアトリウムは、写真を撮っていただいて大丈夫ですよ。', 'You’re welcome to take photos in this atrium.'),
  ],
  directions: [
    L('展示室へは、あちらのエスカレーターからどうぞ。', 'For the galleries, please take that escalator.'),
    L('コインロッカーは奥にございます。', 'The coin lockers are at the back.'),
    L('六本木駅へは、正面の出口から歩いて五分ほどです。', 'Roppongi Station is about five minutes’ walk from the main entrance.'),
  ],
  topic: [
    L('おかげさまで。週末は大変混み合います。', 'Fine, thank you. Weekends are very crowded.'),
    L('元気です。今日は光がきれいですね。', 'I’m well. The light is beautiful today.'),
  ],
  bye: [
    L('どうぞごゆっくりご覧ください。', 'Please take your time and enjoy.'),
    L('ありがとうございました。お気をつけて。', 'Thank you. Take care.'),
  ],
}

export const GUARD: Bank = {
  greet: [
    L('こんにちは。', 'Hello.'),
    L('はい、どうされましたか？', 'Yes, can I help you?'),
  ],
  recommend: [L('案内カウンターで聞いていただくと、詳しくわかりますよ。', 'The information counter can tell you more.')],
  directions: [
    L('出口はこちらの正面でございます。', 'The exit is right here at the front.'),
    L('お手洗いは、エスカレーターの横です。', 'The restrooms are beside the escalator.'),
  ],
  topic: [L('はい、おかげさまで。', 'Yes, fine, thank you.')],
  bye: [L('お気をつけて。', 'Take care.')],
}

export const STATION_STAFF: Bank = {
  greet: [
    L('はい、どうされましたか？', 'Yes, what can I do for you?'),
    L('こんにちは。お困りですか？', 'Hello. Is something wrong?'),
  ],
  recommend: [
    L('ICカードなら、改札をそのまま通れますよ。', 'With an IC card you can go straight through the gates.'),
    L('混雑する時間は、ホームの端の方が空いてますよ。', 'At rush hour, the ends of the platform are emptier.'),
  ],
  directions: [
    L('どちら方面ですか？ のりばは、上の案内をご覧ください。', 'Which direction are you going? Check the signs above for the platform.'),
    L('お出口は、階段を上がって右手でございます。', 'The exit is up the stairs on your right.'),
    L('乗り換えは、案内表示に沿ってお進みください。', 'For transfers, please follow the signs.'),
    L('次の電車は、まもなく参ります。', 'The next train will be here shortly.'),
  ],
  topic: [
    L('おかげさまで。今日は電車も時間通りです。', 'Fine, thank you. The trains are on time today.'),
    L('はい、朝は本当に混みますね。', 'Yes, mornings are really crowded.'),
  ],
  bye: [
    L('お気をつけていってらっしゃいませ。', 'Have a safe trip.'),
    L('黄色い線の内側でお待ちください。', 'Please wait behind the yellow line.'),
  ],
}

/** Customers keep their own manner, but talk about the place they're in. */
const GUEST_RECOMMEND: Record<'bar' | 'cafe' | 'shop' | 'museum' | 'train', { polite: ApproachLine[]; casual: ApproachLine[] }> = {
  bar: {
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
  },
  cafe: {
    polite: [
      L('ここ、テラス席が気持ちいいですよ。', 'The terrace seats here are lovely.'),
      L('私はいつも抹茶ラテなんです。', 'I always get the matcha latte.'),
    ],
    casual: [
      L('ここのフラペチーノ、季節限定のやつがおすすめ！', 'Get the seasonal Frappuccino here!'),
      L('ミッドタウンの芝生でコーヒー飲むの、最高だよ。', 'Having coffee on the Midtown lawn is the best.'),
    ],
  },
  shop: {
    polite: [
      L('お土産なら、ここが一番安いと思いますよ。', 'For souvenirs, I think this is the cheapest place.'),
      L('キットカットの日本限定の味、おすすめです。', 'I recommend the Japan-only KitKat flavors.'),
    ],
    casual: [
      L('ドンキ、なんでもあるよね。迷子になりそう。', 'Donki has everything. I could get lost.'),
      L('あの黄色い値札、手書きなんだよ。面白いよね。', 'Those yellow price cards are handwritten. Fun, right?'),
    ],
  },
  museum: {
    polite: [
      L('この建物、黒川紀章の設計なんですよ。', 'Kisho Kurokawa designed this building.'),
      L('円すいの上のカフェ、一度行ってみてください。', 'Try the café on top of the cone some time.'),
    ],
    casual: [
      L('ここ、写真映えするよね。ガラスの壁がきれい。', 'This place is so photogenic. The glass wall is beautiful.'),
      L('展示も見たけど、建物だけでも来る価値あるよ。', 'I saw the exhibition, but the building alone is worth it.'),
    ],
  },
  train: {
    polite: [
      L('この時間は、前の方の車両が空いてますよ。', 'At this time, the front cars are emptier.'),
      L('大江戸線は深いので、ホームまで結構歩きますよ。', 'The Oedo Line is deep, so it’s quite a walk to the platform.'),
    ],
    casual: [
      L('日比谷線なら、銀座まですぐだよ。', 'On the Hibiya Line, Ginza is close.'),
      L('終電、けっこう早いから気をつけてね。', 'The last train is pretty early, so be careful.'),
    ],
  },
}

/** What someone out on the street says about what they're doing, by the
 *  kind of person they are (crowd-mix.ts) and the part of the day: polite
 *  to a stranger, or casual. Only the parts of the day they're out in. */
type Topics = { polite: ApproachLine[]; casual: ApproachLine[] }
export const KIND_TOPICS: Record<CrowdKind, Partial<Record<DayPart, Topics>>> = {
  office: {
    morning: {
      polite: [L('これから会社です。今日は朝から会議で…', 'On my way to the office. Meetings from first thing today…'), L('朝はいつもこの道を通るんです。', 'I always come this way in the morning.')],
      casual: [L('今から出社。眠い〜。', 'Heading in to work. So sleepy.')],
    },
    day: {
      polite: [L('お昼休みなんです。どこも混んでますね。', 'It’s my lunch break. Everywhere is packed.'), L('ちょっと取引先に行くところです。', 'I’m just on my way to see a client.')],
      casual: [L('昼休み！ランチどこ行こうかな。', 'Lunch break! Where should I eat?')],
    },
    evening: {
      polite: [L('やっと仕事が終わりました。', 'Work’s finally over.'), L('これから会社の飲み会なんです。', 'I’m off to a drinking party with work.')],
      casual: [L('やっと終わった〜。一杯飲んで帰ろうかな。', 'Finally done. Maybe one drink before I head home.')],
    },
    late: {
      polite: [L('終電に間に合うかな…。', 'I wonder if I’ll make the last train…'), L('二次会の帰りなんです。', 'I’m on my way back from the after-party.')],
      casual: [L('やば、終電ギリギリ！', 'Crap, I’m cutting it close for the last train!')],
    },
  },
  pupil: {
    morning: {
      polite: [L('今から学校です。', 'I’m on my way to school.')],
      casual: [L('やばい、遅刻しそう！', 'Oh no, I’m going to be late!')],
    },
    day: {
      polite: [L('学校の帰りです。', 'I’m on my way home from school.')],
      casual: [L('部活終わった〜。おなかすいた。', 'Club practice is over. I’m starving.')],
    },
    evening: {
      polite: [L('塾の帰りなんです。', 'I’m on my way back from cram school.')],
      casual: [L('今から塾。だるい〜。', 'Cram school now. Ugh.')],
    },
  },
  young: {
    day: {
      polite: [L('友だちと待ち合わせなんです。', 'I’m meeting a friend.')],
      casual: [L('今日、授業休みなんだ。', 'No classes today.'), L('友だち待ってるとこ。', 'Just waiting for a friend.')],
    },
    evening: {
      polite: [L('これからアルバイトなんです。', 'I’ve got my part-time job now.')],
      casual: [L('今からバイト。めんどくさ〜。', 'Off to my part-time job. What a drag.')],
    },
    late: {
      polite: [L('みんなでカラオケに行くところです。', 'We’re all heading to karaoke.')],
      casual: [L('みんなでカラオケ行くとこ！', 'We’re all off to karaoke!')],
    },
  },
  visitor: {
    day: {
      polite: [L('ヒルズの展望台に行ってきたんです。', 'I’ve just been up the observation deck at the Hills.'), L('美術館を見に来ました。', 'I came to see the art museum.')],
      casual: [L('今日デートなんだ。ミッドタウン行くの。', 'I’m on a date today. We’re going to Midtown.')],
    },
    evening: {
      polite: [L('夜景を見てから帰ります。', 'I’ll see the night view, then head home.')],
      casual: [L('夜景見てから帰る！', 'Seeing the night view before I go home!')],
    },
  },
  nightlife: {
    evening: {
      polite: [L('今夜はクラブに行くんです。', 'I’m going to a club tonight.')],
      casual: [L('これから友だちと飲みに行くんだ。', 'I’m going drinking with friends.')],
    },
    late: {
      polite: [L('ちょっと飲みすぎました…。', 'I drank a little too much…')],
      casual: [L('終電逃しちゃった。もう朝まで飲むしかない！', 'Missed the last train. Guess we’re drinking till morning!'), L('次どこ行く？もう一軒行こうよ！', 'Where next? Let’s hit one more place!')],
    },
    morning: {
      polite: [L('始発で帰ります。さすがに疲れました。', 'I’m taking the first train home. I’m worn out.')],
      casual: [L('始発待ち…。眠すぎる。', 'Waiting for the first train… so sleepy.')],
    },
  },
  nightWorker: {
    evening: {
      polite: [L('これから出勤です。', 'I’m just heading in to work.')],
      casual: [L('今から仕事。今夜も長いよ〜。', 'Off to work. Another long night.')],
    },
    late: {
      polite: [L('お店、よかったら寄っていってください。', 'Do drop by our place if you like.')],
      casual: [L('今、休憩中なんだ。', 'I’m on my break right now.')],
    },
    morning: {
      polite: [L('やっと仕事が終わりました。帰って寝ます。', 'Work’s finally over. Going home to sleep.')],
      casual: [L('やっと上がり。帰って寝る〜。', 'Finally off. Home to sleep.')],
    },
  },
  earlyBird: {
    morning: {
      polite: [L('毎朝この辺を走ってるんです。', 'I run around here every morning.'), L('朝の散歩は気持ちいいですね。', 'Morning walks feel good, don’t they.')],
      casual: [L('朝ランしてるんだ。気持ちいいよ。', 'I’m on a morning run. It feels great.')],
    },
  },
  worker: {
    morning: {
      polite: [L('これから現場です。', 'I’m heading to the work site.')],
      casual: [L('朝から配達。今日も忙しいよ。', 'Deliveries since the morning. Busy again today.')],
    },
    day: {
      polite: [L('配達の途中なんです。すみません。', 'I’m in the middle of a delivery. Sorry.')],
      casual: [L('配達中なんだ。ごめんね。', 'I’m on a delivery. Sorry.')],
    },
    evening: {
      polite: [L('夜勤なんです。これからです。', 'I’m on the night shift. Just starting.')],
      casual: [L('夜の配達、けっこう稼げるんだよ。', 'Night deliveries pay pretty well.')],
    },
    late: {
      polite: [L('夜勤なんです。まだまだですよ。', 'I’m on the night shift. Long way to go.')],
      casual: [L('夜の配達、けっこう稼げるんだよ。', 'Night deliveries pay pretty well.')],
    },
  },
  resident: {
    day: {
      polite: [L('買い物の帰りなんです。', 'I’m on my way back from shopping.'), L('この辺に住んでるんですよ。', 'I live around here.')],
      casual: [L('近所に住んでるんだ。スーパー行くとこ。', 'I live nearby. Off to the supermarket.')],
    },
    evening: {
      polite: [L('子どもを迎えに行くところです。', 'I’m on my way to pick up my kid.')],
      casual: [L('今から夕飯の買い物。', 'Off to buy things for dinner.')],
    },
  },
}

/** Who someone in a place is: their job there, or what they're there for. */
export type Role = 'bartender' | 'barista' | 'clerk' | 'museumStaff' | 'guard' | 'stationStaff' | 'barGuest' | 'cafeGuest' | 'shopper' | 'visitor' | 'rider'

const STAFF: Partial<Record<Role, { job: string; bank: Bank; topics: string[]; knows: string[] }>> = {
  bartender: { job: "bartender at Ant 'n Bee (a basement craft beer bar)", bank: BAR_STAFF, topics: ['Japanese craft beer', 'what’s on tap today'], knows: ['the beer list', 'where the restroom is', 'the way to the station'] },
  barista: { job: 'barista at the Starbucks in Tokyo Midtown', bank: BARISTA, topics: ['coffee', 'the seasonal drinks'], knows: ['the menu', 'where to pick up drinks', 'Midtown'] },
  clerk: { job: 'clerk at Don Quijote Roppongi (a discount store open 24 hours)', bank: CLERK, topics: ['what sells well', 'souvenirs'], knows: ['where things are in the store', 'tax-free shopping'] },
  museumStaff: { job: 'staff at the National Art Center, Tokyo (ticket and information counters)', bank: MUSEUM_STAFF, topics: ['the exhibitions', 'the building'], knows: ['tickets', 'the galleries', 'the lockers', 'the cafés'] },
  guard: { job: 'security guard at the National Art Center, Tokyo', bank: GUARD, topics: [], knows: ['the exits', 'the restrooms'] },
  stationStaff: { job: 'station attendant (駅員) at Roppongi Station', bank: STATION_STAFF, topics: ['the trains', 'the station'], knows: ['the platforms', 'the exits', 'transfers', 'IC cards and tickets'] },
}
const GUEST: Partial<Record<Role, { where: string; about: keyof typeof GUEST_RECOMMEND }>> = {
  barGuest: { where: "a regular at Ant 'n Bee", about: 'bar' },
  cafeGuest: { where: 'having coffee at the Starbucks in Midtown', about: 'cafe' },
  shopper: { where: 'shopping at Don Quijote', about: 'shop' },
  visitor: { where: 'visiting the National Art Center', about: 'museum' },
  rider: { where: 'waiting for a train at Roppongi Station', about: 'train' },
}

/** Someone in a place you can walk into, or at the station: staff, who use
 *  shop keigo and know the place, or a customer, who keeps their own
 *  manner but talks about where they are. */
export function roomPerson(id: string, seed: number, look: Look, role: Role, female?: boolean, who?: { name: string; family?: string; nameEn: string; age: number; occupation: string }, job?: string): LifePerson {
  let p = passerby(id, seed, look, female)
  if (who) p = { ...p, name: who.name, family: who.family ?? '', nameEn: who.nameEn, age: who.age, occupation: who.occupation }
  const a = p.approach!
  const staff = STAFF[role]
  if (staff)
    return {
      ...p,
      age: 22 + (seed % 30),
      occupation: job ?? staff.job,
      style: { ...p.style!, register: 'keigo' },
      approach: { ...a, openness: 'polite-brief', register: 'keigo', topics: staff.topics, knows: staff.knows, lines: staff.bank },
    }
  const g = GUEST[role]!
  const recs = GUEST_RECOMMEND[g.about]
  return {
    ...p,
    occupation: `${p.occupation}, ${g.where}`,
    approach: { ...a, openness: a.openness === 'busy' && role !== 'rider' ? 'polite-brief' : a.openness, lines: { ...a.lines, recommend: a.register === 'casual' ? recs.casual : recs.polite } },
  }
}

/** Someone in Ant 'n Bee: the bartender, or one of the regulars. */
export function barPerson(id: string, seed: number, look: Look, staff: boolean, female?: boolean): LifePerson {
  const p = roomPerson(id, seed, look, staff ? 'bartender' : 'barGuest', female)
  return staff ? { ...p, approach: { ...p.approach!, openness: 'chatty' } } : p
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
  { bank: BARISTA, voices: (v) => !v.older },
  { bank: CLERK, voices: () => true },
  { bank: MUSEUM_STAFF, voices: () => true },
  { bank: GUARD, voices: () => true },
  { bank: STATION_STAFF, voices: () => true },
  ...Object.values(KIND_TOPICS).flatMap((parts) =>
    Object.values(parts).flatMap((t) => [
      { bank: { topic: t.polite } as Bank, voices: () => true },
      { bank: { topic: t.casual } as Bank, voices: (v: Voice, n: string) => !v.older && n !== '青山龍星' },
    ]),
  ),
  ...Object.values(GUEST_RECOMMEND).flatMap((r) => [
    { bank: { recommend: r.polite } as Bank, voices: () => true },
    { bank: { recommend: r.casual } as Bank, voices: (v: Voice, n: string) => !v.older && n !== '青山龍星' },
  ]),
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

/** A street walker's kind (crowd-mix.ts) and the Tokyo hour when you
 *  walk up to them, so what they are and say fits the time of day. */
export interface OnStreet {
  kind: CrowdKind
  hour: number
}

/** A passer-by: who they are and what they say if you walk up. */
export function passerby(id: string, seed: number, look: Look, female?: boolean, heardAs?: string, style?: SpeechStyle, street?: OnStreet): LifePerson {
  const r = seeded(seed)
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)]
  const woman = female ?? (look.longHair ? r() < 0.85 : r() < 0.25)
  let [family, familyEn] = pick(FAMILY)
  let [name, nameEn] = pick(woman ? GIVEN_F : GIVEN_M)
  // Someone you overheard keeps the name you heard (no honorific).
  const heard = heardAs?.replace(/(さん|くん|ちゃん|様)$/, '').trim()
  if (heard) [family, familyEn, name, nameEn] = ['', '', heard, heard]
  const kind = street && KINDS[street.kind]
  let age: number
  let job: string
  let busy: boolean
  if (kind) {
    age = ageOf(street.kind, r)
    job = pick(kind.jobs)
    if (job === 'retiree' && age < 60) age = 60 + Math.floor(r() * 20)
    busy = r() < kind.busy
  } else {
    age = Math.round(18 + r() * r() * 55)
    job = age < 23 ? pick(JOBS.other.slice(0, 2)) : age > 66 ? 'retiree' : pick(r() < 0.6 ? JOBS.office : r() < 0.7 ? JOBS.service : JOBS.other)
    busy = r() < 0.15
  }
  const gender = woman ? 'female' : 'male'
  const speaks = style ?? styleOf({ id, age, gender, occupation: job })
  const casual = !busy && (speaks.register === 'casual' || speaks.register === 'rough')
  let lines = bankFor(speaks, age, woman, busy)
  // What they're up to at this hour, in their own manner.
  const topics = street && KIND_TOPICS[street.kind][dayPart(street.hour)]
  if (topics && !busy) lines = { ...lines, topic: speaks.register === 'casual' || speaks.register === 'rough' ? topics.casual : topics.polite }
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
      lines,
    },
  }
}

export function hashId(s: string) {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}
