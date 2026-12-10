import { usePhone } from '../../state/phone'
import type { Arc, ArcState } from './types'

// Linh (リン), 22, from Hanoi: night-shift clerk at the 7-Eleven on the
// north side of Roppongi Crossing, studying for the JLPT N3. Henry picked
// her arc first (storylines design doc, "First arc: Linh"). Beats 1 and 2
// are written; the arc waits at beat 3 (the drunk customer) for now.

export const LINH_ID = 'story:linh'

const H = 3600_000
/** Midnight Tokyo time on the day of `now` (ms). */
const tokyoMidnight = (now: number) => Math.floor((now + 9 * H) / (24 * H)) * 24 * H - 9 * H

/** Is the study date open (a plan set, and inside its days)? */
function planOpen(s: ArcState, now: number) {
  const p = s.plan ? usePhone.getState().plans[s.plan] : undefined
  return !!p && p.status === 'set' && p.from <= now && p.to > now
}

export const LINH_ARC: Arc = {
  id: 'linh',
  person: LINH_ID,
  first: 'break',
  beats: {
    break: {
      id: 'break',
      title: 'Break time',
      at: { place: 'seven-eleven-crossing-north' },
      // Evening shift break, 18:00–23:00, not on Wednesdays (her day off).
      when: ({ minute, weekday }) => weekday !== 3 && minute >= 18 * 60 && minute < 23 * 60,
      start: (c) => (c.flags.has('met') ? 'again' : 'start'),
      live: {
        goal: (c) =>
          `You're Linh, on your 15-minute break outside the 7-Eleven where you work, in your striped uniform, drinking a canned coffee. ${c.flags.has('met') ? 'You met the player here before and recognize them.' : 'You have never met the player.'} You find out they're learning Japanese like you, you trade stories about learning, and if they're friendly you invite them to study together. The player ${c.phone ? 'has a Japanese phone, so you can swap numbers (LINE).' : 'has no Japanese phone yet, so you can’t swap numbers: tell them to give you their number once they get one (there’s a phone shop across the crossing).'}`,
        points: [
          'You’re on a short break and can only talk for a few minutes',
          'You’re from Hanoi and learning Japanese too, at a language school in Azabu',
          'Ask which Japanese word they hated learning; yours is させていただきます (way too long)',
          'Invite them to study together at the Starbucks in Tokyo Midtown: you’re there 2 to 5 PM on any of the next three days',
        ],
        endings: {
          'date-contact': 'they agreed to study together and you swapped numbers (only possible if they have a phone)',
          date: 'they agreed to study together, without swapping numbers',
          busy: 'they turned down studying together, or were cold or rude to you, and you go back to work',
          brief: 'they said goodbye before you got to invite them',
        },
      },
      nodes: {
        again: {
          say: { ja: 'あ、また会ったね！今日も休憩中。笑', en: 'Oh, it’s you again! On my break again. Ha.' },
          choices: [
            { ja: 'お疲れさま！', en: 'Good work today!', to: 'word', tone: 1 },
            { ja: 'この前はごめんね。', en: 'Sorry about last time.', to: 'word', tone: 1 },
            { ja: 'じゃ、また。', en: 'See you, then.', to: 'brief' },
          ],
        },
        start: {
          say: { ja: 'あ、いらっしゃ…あ、ごめん、今休憩中です。笑', en: 'Oh, welc— oh, sorry, I’m on my break. Ha.' },
          choices: [
            { ja: 'お疲れさまです。', en: 'Thanks for your hard work.', to: 'learn', tone: 1 },
            { ja: '日本語を勉強しています。', en: 'I’m studying Japanese.', to: 'learn', tone: 1 },
            { ja: 'Sorry, do you speak English?', en: '(in English)', to: 'english' },
            { ja: 'じゃ、また。', en: 'See you, then.', to: 'brief' },
          ],
        },
        english: {
          say: { ja: 'Yes, a little! でも…日本語で話しましょうか？ゆっくり話しますね。', en: 'Yes, a little! But… shall we talk in Japanese? I’ll speak slowly.' },
          choices: [
            { ja: 'はい、お願いします！', en: 'Yes, please!', to: 'learn', tone: 1 },
            { ja: 'English, please…', en: '(in English)', to: 'learn' },
          ],
        },
        learn: {
          say: { ja: '私も日本語を勉強してるんです。ベトナムから来ました。リンです。', en: 'I’m studying Japanese too. I’m from Vietnam. I’m Linh.' },
          choices: [
            { ja: 'リンさん、よろしくお願いします！', en: 'Nice to meet you, Linh!', to: 'word', tone: 2 },
            { ja: 'どうして日本に来たんですか？', en: 'Why did you come to Japan?', to: 'why', tone: 1 },
            { ja: 'へえ。', en: 'Huh.', to: 'word', tone: -1 },
          ],
        },
        why: {
          say: { ja: '仕事のためです。…本当はアニメも。笑', en: 'For work. …Honestly, anime too. Ha.' },
          choices: [
            { ja: '私もアニメで日本語を始めました！', en: 'I started Japanese with anime too!', to: 'word', tone: 2 },
            { ja: 'いいですね。', en: 'That’s nice.', to: 'word' },
          ],
        },
        word: {
          say: { ja: 'ねえ、覚えるのが一番嫌だった言葉、何？私は「させていただきます」。長すぎ！', en: 'Hey, what word did you hate learning most? Mine’s させていただきます. Way too long!' },
          choices: [
            { ja: '「よろしくお願いします」！', en: 'よろしくお願いします!', to: 'study', tone: 2 },
            { ja: 'カタカナの言葉です。', en: 'Katakana words.', to: 'study', tone: 1 },
            { ja: '全部です…。', en: 'All of them…', to: 'study', tone: 1 },
          ],
        },
        study: {
          say: { ja: 'わかる〜！あ、休憩終わっちゃう。ねえ、今度一緒に勉強しない？ミッドタウンのスタバ、よく行くの。', en: 'I get it! Oh, my break’s nearly over. Hey, want to study together sometime? I often go to the Starbucks in Midtown.' },
          choices: [
            { ja: 'いいね！番号交換しよう。', en: 'Sure! Let’s swap numbers.', to: 'date-contact', tone: 1, if: (c) => c.phone },
            { ja: 'いいですね！いつですか？', en: 'Sounds good! When?', to: 'when', tone: 1 },
            { ja: 'ちょっと忙しいので…。', en: 'I’m a bit busy…', to: 'busy', tone: -1 },
          ],
        },
        when: {
          say: { ja: '明日から三日間、二時から五時ぐらいまでいるよ。あ、携帯ある？…ないの？じゃあ、買ったら番号教えてね！', en: 'For three days from tomorrow, I’m there from about 2 to 5. Oh, got a phone? …No? Then tell me your number once you get one!' },
          choices: [{ ja: 'わかりました。行きます！', en: 'Got it. I’ll be there!', to: 'date', tone: 1 }],
        },
      },
      outcomes: {
        'date-contact': {
          say: { ja: 'やった！じゃあ、スタバでね。バイバイ！', en: 'Yay! See you at Starbucks, then. Bye!' },
          next: 'study',
          flags: ['met'],
          contact: true,
          fact: 'Is learning Japanese too; agreed to study with Linh at Starbucks Midtown',
          plan: (now) => studyPlan(now),
          texts: [
            { ja: 'リンです！さっきはありがとう😊', en: 'It’s Linh! Thanks for earlier 😊' },
            { ja: 'スタバ、明日から三日間なら二時〜五時にいるよ。待ってるね📚', en: 'Starbucks: for three days from tomorrow I’m there 2–5. See you there 📚' },
          ],
        },
        date: {
          say: { ja: 'じゃあ、スタバで！またね！', en: 'See you at Starbucks! Bye!' },
          next: 'study',
          flags: ['met'],
          fact: 'Is learning Japanese too; agreed to study with Linh at Starbucks Midtown',
          plan: (now) => studyPlan(now),
        },
        busy: { say: { ja: 'そっか。じゃ、また。', en: 'Oh, OK. See you.' }, flags: ['met'], warmth: -1 },
        brief: { say: { ja: 'はーい、またね。', en: 'OK, bye!' } },
      },
    },
    study: {
      id: 'study',
      title: 'Study date',
      at: { place: 'starbucks-midtown', inside: 'starbucks' },
      // At her table 14:00–17:00 on the days of the plan.
      when: ({ minute, now }, s) => planOpen(s, now) && minute >= 14 * 60 && minute < 17 * 60,
      start: 'start',
      live: {
        goal: () =>
          'You’re Linh, at your usual table in the Starbucks in Tokyo Midtown, for the study date you set up with the player on your break. You’re a bit tired from last night’s shift but happy they came. You teach them konbini Japanese and ask them to check your English.',
        points: [
          'Quiz them on konbini phrases: 温めますか (heat it up?), 袋いりますか (need a bag?), ポイントカードはお持ちですか (got a point card? answer ないです)',
          'Ask them to check an English sentence of yours: "I am nervous for the exam." (it should be "about the exam")',
          'Admit your JLPT N3 is in three weeks and you’re nervous',
          'Tell them about eating Kit Kats before exams in Japan, because キットカット sounds like きっと勝つ',
        ],
        endings: {
          good: 'you’ve studied together and talked about your exam, and you say goodbye warmly',
          cold: 'they were cold or rude to you, or left early, so you cut the study date short',
        },
      },
      missed: {
        text: { ja: 'あれ、スタバ来なかったね…。忙しかった？明日からまた三日間、二時〜五時にいるよ。', en: 'Huh, you didn’t make it to Starbucks… Busy? I’m there again 2–5 for three days from tomorrow.' },
        plan: (now) => studyPlan(now),
      },
      nodes: {
        start: {
          say: { ja: 'あ、来た来た！座って座って。今日はコンビニの日本語、教えてあげる。', en: 'Oh, you came! Sit, sit. Today I’ll teach you konbini Japanese.' },
          choices: [
            { ja: 'お願いします、先生！', en: 'Please, teacher!', to: 'q1', tone: 1 },
            { ja: '疲れてない？', en: 'Aren’t you tired?', to: 'tired', tone: 2 },
          ],
        },
        tired: {
          say: { ja: 'ちょっとね。昨日も夜勤だったから。でも大丈夫！じゃ、始めよう。', en: 'A bit. I had the night shift again yesterday. But I’m fine! Let’s start.' },
          choices: [{ ja: '頑張ろう！', en: 'Let’s do it!', to: 'q1' }],
        },
        q1: {
          say: { ja: '店員さんが「温めますか？」って聞いたら、どういう意味？', en: 'If the clerk asks 温めますか？, what does it mean?' },
          choices: [
            { ja: '「Do you want it heated?」', en: 'Do you want it heated?', to: 'q1-ok', tone: 1 },
            { ja: '「Do you want a bag?」', en: 'Do you want a bag?', to: 'q1-no' },
          ],
        },
        'q1-ok': {
          say: { ja: '正解！お弁当を買ったら絶対聞かれるよ。「はい、お願いします」か「大丈夫です」で答えてね。', en: 'Right! You’ll always get asked when you buy a bento. Answer はい、お願いします or 大丈夫です.' },
          choices: [{ ja: 'はい、お願いします。', en: 'Yes, please.', to: 'q2' }],
        },
        'q1-no': {
          say: { ja: 'ブー！それは「袋いりますか？」。「温めますか」は、あっためるか聞いてるの。', en: 'Nope! That’s 袋いりますか？. 温めますか is asking if they should heat it up.' },
          choices: [{ ja: 'あ、なるほど。', en: 'Oh, I see.', to: 'q2' }],
        },
        q2: {
          say: { ja: 'じゃあ、「ポイントカードはお持ちですか？」は？', en: 'Then what about ポイントカードはお持ちですか？' },
          choices: [
            { ja: '「Do you have a point card?」', en: 'Do you have a point card?', to: 'q2-ok', tone: 1 },
            { ja: '「Can I have your points?」', en: 'Can I have your points?', to: 'q2-no' },
          ],
        },
        'q2-ok': {
          say: { ja: 'すごい！持ってなかったら「ないです」でOK。私も最初わからなかった。', en: 'Nice! If you don’t have one, ないです is fine. I didn’t get it at first either.' },
          choices: [{ ja: 'ないです！', en: 'I don’t have one!', to: 'q3', tone: 1 }],
        },
        'q2-no': {
          say: { ja: '惜しい！ポイントカードを持ってるか聞いてるの。「ないです」って答えればOK。', en: 'Close! They’re asking if you have a point card. Just answer ないです.' },
          choices: [{ ja: 'なるほど。', en: 'Got it.', to: 'q3' }],
        },
        q3: {
          say: { ja: '今度は私の番。英語チェックして！「I am nervous for the exam.」合ってる？', en: 'My turn. Check my English! “I am nervous for the exam.” Is that right?' },
          choices: [
            { ja: '「nervous about the exam」だよ。', en: 'It’s “nervous about the exam”.', to: 'exam', tone: 2 },
            { ja: 'Perfect!', en: '(it isn’t quite)', to: 'exam-oops' },
          ],
        },
        exam: {
          say: { ja: 'about か！ありがとう。…実はね、JLPTのN3が三週間後なの。緊張してる。', en: 'About! Thanks. …Actually, my JLPT N3 is in three weeks. I’m nervous.' },
          choices: [
            { ja: 'リンさんなら大丈夫だよ！', en: 'You’ll be fine, Linh!', to: 'good', tone: 2 },
            { ja: 'N3って難しいの？', en: 'Is N3 hard?', to: 'n3', tone: 1 },
          ],
        },
        'exam-oops': {
          say: { ja: 'やった！…でも先生には「about」って言われた気がする。笑 実はね、JLPTのN3が三週間後なの。', en: 'Yay! …Though I think my teacher said “about”. Ha. Actually, my JLPT N3 is in three weeks.' },
          choices: [
            { ja: 'リンさんなら大丈夫だよ！', en: 'You’ll be fine, Linh!', to: 'good', tone: 1 },
            { ja: 'N3って難しいの？', en: 'Is N3 hard?', to: 'n3' },
          ],
        },
        n3: {
          say: { ja: 'うん、漢字がね…。日本では試験の前にキットカットを食べるんだよ。「きっと勝つ」だから。', en: 'Yeah, the kanji… In Japan people eat Kit Kats before exams. Because キットカット sounds like きっと勝つ, “you’ll surely win”.' },
          choices: [{ ja: 'へえ！知らなかった。', en: 'Huh! I didn’t know that.', to: 'good', tone: 1 }],
        },
      },
      outcomes: {
        cold: { say: { ja: 'あ、ごめん、もう帰らなきゃ。じゃあね。', en: 'Oh, sorry, I have to head home. Bye.' }, next: 'drunk', flags: ['study-cold'], warmth: -2 },
        good: {
          say: { ja: '今日はありがとう！また連絡するね。', en: 'Thanks for today! I’ll be in touch.' },
          next: 'drunk',
          flags: ['study1'],
          warmth: 1,
          fact: 'Studied konbini Japanese with Linh at Starbucks Midtown and checked her English',
          texts: [
            { ja: '今日はありがとう！楽しかった📚', en: 'Thanks for today! That was fun 📚' },
            { ja: '試験前にキットカット食べたいな〜（チラッ）ドンキで売ってるよ。笑', en: 'I’d love a Kit Kat before the exam~ (hint hint) Don Quijote sells them. Ha.' },
          ],
        },
      },
    },
  },
}

/** Study at Starbucks Midtown, 14:00–17:00 Tokyo, any of the next three days. */
function studyPlan(now: number) {
  const day = tokyoMidnight(now) + 24 * H
  return { place: 'starbucks-midtown', placeJa: 'スターバックス 東京ミッドタウン', placeEn: 'Starbucks, Tokyo Midtown', from: day + 14 * H, to: day + 2 * 24 * H + 17 * H, what: 'Study date with Linh (any day, 2–5 PM)' }
}
