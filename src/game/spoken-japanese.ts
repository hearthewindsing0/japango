// How Japanese is really spoken, for everyone who writes lines for the game:
// the scene writer and its critic (scripts/fetch-conversations.mjs), and a
// short form for the live replies (npc-prompt.ts).
//
// Models write textbook Japanese unless shown otherwise: full sentences with
// every particle, the subject named, plans announced in complete sentences,
// places explained to people who are standing in them. Real talk is built
// from fragments, fillers, backchannels (aizuchi), contractions, dropped
// particles, self-corrections, things left unsaid and people finishing each
// other's sentences. Examples teach this far better than rules, so the
// writer gets both: the rules below, and short scenes written for this game
// (our own, not from any corpus) that show them at work.

/** What makes spoken Japanese sound real, for a writer. */
export const SPOKEN_RULES = `How real spoken Japanese differs from textbook Japanese (write the spoken kind):
- Fragments, not full sentences. Subjects and objects are left out when both people know them (not 私は六本木駅から来ました but 駅から来たんだけど). Topics are named once and then dropped.
- Particles drop in casual speech: ご飯食べた？, それ取って, 駅どっち？ Polite speech keeps more of them.
- Contractions everywhere in casual speech: 〜てる, 〜ちゃう/〜じゃう, 〜とく, 〜なきゃ, 〜じゃん, 〜って (for と/という/は), 〜んだ/〜んです, これ→こっち, ところ→とこ, やっぱり→やっぱ, すごく→すごい/すっごい, 何て→なんて.
- Fillers and hesitations: えーと, あの, その, なんか, まあ, うーん, ほら, いや, ちょっと (as a softener). Speakers restart and correct themselves: 鍋…は重いか.
- Aizuchi: the listener keeps signalling they are listening: うん, うんうん, へえ, そうそう, ああ, なるほど, まじで, うそ, はい, ええ (polite). Some lines are only an aizuchi or a one-word reaction.
- Sentences trail off and leave the rest implied: ちょっと今日は…, お財布が…, 〜けど…, 〜し…. The other person picks up the meaning.
- People cut in or finish the other's sentence, answer a question with a question, repeat words for emphasis (行こ行こ, いいよいいよ, 寒い寒い), and laugh things off.
- Sentence-final particles carry the feeling: よ, ね, よね, な, さ, かな, っけ, の (question or explanation), わ, ぞ, ぜ. Vary them.
- Nobody explains what both already know: friends don't name the crossing they're standing at, or say where a restaurant is when both know it (あそこ, いつものとこ). Plans come out in pieces, not as an announcement.
- Time and numbers are said the way people say them (三時くらい, 五分ぐらい, 千二百円), and katakana loanwords as Japanese say them.
- Each person sounds like themself: their pet words, what they call themselves, how fast they get to the point. Two people in one scene never sound the same.
- Avoid: 私は at the start of sentences, あなた to someone you know (use their name or nothing), 〜ましょう in casual talk, stiff written forms (〜である, 〜のだ in speech, しかしながら), explaining culture inside the dialogue, and English-shaped sentences translated word for word.`

/** Short scenes in the style we want, written for the game. */
export const EXEMPLARS = `Example scenes (written for this game; copy the feel, never the words). Notation: "…" a trailing or hesitant beat; "(pause: long)" a longer silence before the line; "(overlap)" cutting in before the other finishes; "[back: うん]" the listener's aizuchi during the line.

1) Two friends, women in their twenties, one arriving late outside a station.
B: ごめーん！待った？
A: 待った。…うそうそ、今来たとこ。
B: よかったー。てかさ、めっちゃ寒くない？
A: 寒い寒い。なんかあったかいの食べたい。
B: え、じゃあ鍋…は重いか。
A: (overlap) ラーメン？
B: それ！…あ、でも並んでるかな、あそこ。
A: まあ、並んでたら並んでたで。
B: だね。行こ行こ。
Why it works: teasing 待った, なんか, dropped particles (あったかいの食べたい), a self-correction (鍋…は重いか), A finishing B's thought, repeated words, あそこ for a place both know.

2) Junior (woman, 23) and her senpai (man, 34) at lunch time. She stays polite; he is casual.
後輩: 先輩、お昼どうされます？
先輩: んー、どうしよっかな。そばとか？
後輩: あ、いいですね、そば。駅の裏の、あの、立ち食いの… [back: おう]
先輩: あー、あそこな。でも雨だしなあ。
後輩: …ですよね。
先輩: じゃ、カレーにしとくか。近いし。
後輩: はい！あ、でも私、今日お財布…
先輩: (overlap) いいよいいよ、出すから。
後輩: え、いいんですか？すみません、ごちそうさまです！
Why it works: light honorific どうされます, polite but warm, the senpai's short plain answers, お財布… left unsaid and understood, ごちそうさまです said ahead as people do.

3) Café staff handing out flyers (shop keigo) and an office worker (polite-casual).
店員: 新しくオープンしたカフェでーす、よろしくお願いしまーす。
客: あ、どうも。…ランチってやってます？
店員: はい、ございます。本日はパスタとサラダのセットで、千二百円になります。
客: へえ。今って入れます？
店員: えーと、少々お待ちください… (pause: long) はい、今でしたらすぐご案内できます。
客: じゃあ、行ってみようかな。
店員: ありがとうございます！こちらです、どうぞー。
Why it works: the stretched sales voice (でーす), 〜になります and ございます, the customer's half-casual ってやってます？ and ひとりごと-like 行ってみようかな.

4) Mother from Osaka (58) and her daughter (30) who lives in Tokyo.
母: あんた、ちゃんとご飯食べてんの？
娘: 食べてるって。もう、会うたびそれやん。
母: せやかて、細なってるやん。ほんまに。
娘: なってへんよ。…え、なってる？
母: なってる。今日はお母さんが奢ったるから、ええもん食べ。
娘: やった。ほな、しゃぶしゃぶ。
母: (pause: long) …そこは遠慮するとこちゃうの。
Why it works: real Kansai-ben (せやかて, 細なってる, 〜へん, 奢ったる, ほな, ちゃうの), the daughter slipping back into it with her mother, a joke landing on a beat of silence.

5) A gruff old man (78) and a young police officer (26) at the kōban.
老人: おい、兄ちゃん。郵便局、どっちだ。
警官: はい、郵便局ですね。この先の信号を右に曲がって… [back: おう] 二つ目の角になります。
老人: 右な。遠いのか。
警官: いえ、歩いて五分ほどです。よろしければ、地図お書きしましょうか。
老人: いらんいらん。そこまでボケとらん。
警官: 失礼しました。お気をつけて。
老人: (pause: short) …ありがとよ。
Why it works: the old man's blunt short lines and dropped particles, the officer's patient polite form, the gruff thanks that comes late.

6) Two high school girls (17) waiting for a friend.
A: え、待って、ミサキまだ来ないんだけど。
B: いつものことじゃん。
A: それな。てか既読もつかないの、ガチで。
B: 寝てんじゃない？
A: 昼の三時に？
B: ミサキならありえる。
A: (overlap) ありえるわ。…カフェ入ってよ、寒すぎ。
B: 賛成。
Why it works: current slang used lightly (それな, ガチで, 既読), clipped questions, deadpan one-word answers.`

/** What the critic checks each line for. */
export const CRITIC_RUBRIC = `Score each line 1 to 5 on one question: would a real Tokyo resident of this age, in this relationship, in this moment, actually say exactly this?
5 = indistinguishable from real speech; 4 = natural, maybe one tiny thing; 3 = understandable but a native would notice it was written (too complete, too explanatory, textbook phrasing, wrong particle feel, register slips, odd word choice); 2 = clearly unnatural or translated from English; 1 = wrong or strange.
Look for: full textbook sentences where people would use fragments; particles or subjects people would drop; missing contractions in casual speech; everyone sounding the same; stiff 〜ましょう/あなた/私は; explaining what both already know (the place they're standing, where a famous restaurant is); a register that doesn't fit who is talking to whom; dialect that isn't how people from there talk; slang that is dated or forced; kanji or words people wouldn't use in speech; a scene with no fillers, aizuchi, hesitations or overlaps at all; lines that are too long to say in one breath.
Also check the performance marks: a pause, overlap or aizuchi that wouldn't happen there, or a place where one clearly would.
For every line below 4, say what is wrong in one short English sentence and give a better line in Japanese. Then score the whole scene (1-5) on: natural (sounds like real talk), distinct (each speaker sounds like themself), register (each speaks right for the relationship), story (it goes somewhere, ends naturally).`

/** The short form for live replies: one or two sentences a turn, so only
 *  the habits that show up there, kept small to keep each reply cheap. */
export const LIVE_SPOKEN =
  'Talk the way people really speak, not the way textbooks write: leave out what is obvious (subjects, 私は, あなた), drop particles and use contractions when speaking casually (〜てる, 〜ちゃう, 〜じゃん, とこ, やっぱ), start with a reaction or aizuchi when natural (へえ, あ、そうなんだ, うーん, えっ), use fillers now and then (えーと, なんか, まあ), let a sentence trail off when the rest is obvious (〜けど…), and vary the sentence-final particles. Never explain what you both can see.'
