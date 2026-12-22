import test from 'node:test'
import assert from 'node:assert/strict'
import { createAccount, finishTraining, mergeGuest, signIn } from '../src/commerce.ts'
import { groups } from '../src/v3Tasks.ts'
import { articles, videos } from '../src/enduranceCorpus.ts'
import {
  clampVideoSeek, evaluateRecall, pickDailyMiniGames, reviewWeek, trainingWeek,
} from '../src/v3Training.ts'

test('每天只给四张不同的卡，优先薄弱项，跨月、跨年也至少换两张', () => {
  const valid = new Set(['urgent', 'lanes', 'bell', 'last', 'grid', 'breath', 'stop', 'notice', 'proof', 'stars'])
  for (const weak of [[], ...groups.map(g => [g.name]), ...groups.flatMap(a => groups.map(b => [a.name, b.name]))]) {
    const pick = (n: number) => pickDailyMiniGames('2026-12-22', weak, n)
    assert.deepEqual(pick(10), pickDailyMiniGames('2027-01-01', weak, 0))
    for (let n = 0; n < 90; n++) {
      const cards = pick(n)
      assert.deepEqual(cards, pick(n))
      assert.equal(cards.length, 4)
      assert.equal(new Set(cards.map(c => c.id)).size, 4)
      assert.ok(cards.every(c => valid.has(c.id) && !('total' in c) && !('pool' in c)))
      for (const group of weak) assert.ok(cards.some(c => c.groups.includes(group)))
      assert.ok(pick(n + 1).filter(c => !cards.some(x => x.id === c.id)).length >= 2)
    }
  }
})

test('只允许在看过的时间内定位，前拉不能抬高已看上限', () => {
  assert.equal(clampVideoSeek(-2, 12.25), 0)
  assert.equal(clampVideoSeek(4.35, 12.25), 4.35)
  assert.equal(clampVideoSeek(12.25, 12.25), 12.25)
  assert.equal(clampVideoSeek(18, 12.25), 12.25)
  assert.equal(clampVideoSeek(90, 0), 0)
})

test('三档文章有实质内容，动画字幕连续且准确收尾', () => {
  for (const topic of ['sleep', 'food', 'mind']) {
    for (const [level, min, max] of [[0, 300, 360], [1, 850, 1100], [2, 1800, 2200]]) {
      const item = articles.find(a => a.topic === topic && a.level === level)!
      const size = item.paragraphs.join('').length
      assert.ok(size >= min && size <= max, item.title + '：' + size)
      assert.ok(item.coreClaim && [1, 2].includes(item.keyConditions.length))
      const film = videos.find(a => a.topic === topic && a.level === level)!
      assert.equal(film.durationSec, [90, 180, 420][level])
      const scenes = film.scenes!
      assert.ok(scenes.length >= 8 && scenes.every((s, i) =>
        s.caption && s.start === (scenes[i - 1]?.end ?? 0) && s.end > s.start && s.end - s.start <= 14))
      assert.ok(new Set(scenes.map(s => s.drawing)).size >= 2)
      assert.equal(scenes.at(-1)!.end, film.durationSec)
    }
  }
})

test('同义复述能抓住结论，漏掉例外时指出短暂停留的段落', () => {
  const item = articles.find(a => a.id === 'recall')!
  const data = { ...item, answer: '先合上书自己回忆，再翻开核对答案。', paragraphMs: [17000, 2100, 23000], rewindCount: 0, blurCount: 0 }
  const partial = evaluateRecall(data)
  assert.match(partial.caught_well, /抓住/)
  assert.match(partial.missed_condition, /第 2 段.*2\.1 秒/)
  assert.equal(partial.conditionScore, 0)
  const full = evaluateRecall({ ...data, answer: data.answer + '刚学完五分钟重读可能更好，隔两天再测回想才更占优势。', rewindCount: 1 })
  assert.equal(full.conditionScore, 100)
  assert.match(full.missed_condition, /回看/)
  assert.doesNotMatch(evaluateRecall({ ...data, answer: '这段是在说今天吃饭的时间。' }).caught_well, /抓住/)
  for (const lesson of articles) {
    const result = evaluateRecall({ ...data, ...lesson, answer: [lesson.coreClaim, ...lesson.keyConditions].join('。') })
    assert.equal(result.conditionScore, 100, lesson.title)
    assert.match(result.caught_well, /抓住/)
  }
})

test('结算按记录去重，合并后周图分开输入方式、缺测与零分，能发现深夜练习', () => {
  const at = +new Date(2026, 11, 22, 23, 30)
  const guest = signIn(createAccount('guest_trial'), at)
  const row = { id: 'r1', at, kind: 'article' as const, seconds: 103, itemId: 'recall', conditionScore: 0 }
  const first = finishTraining(guest, 'article', at, row)
  assert.equal(first.beans - guest.beans, 45)
  assert.equal(finishTraining(first, 'article', at, row), first)
  const saved = finishTraining(first, 'game', at, {
    id: 'g1', at, kind: 'game', itemId: 'urgent', seconds: 122, hits: 5, total: 6,
    reactions: { touch: [550, 650], keyboard: [300] },
  })
  const week = trainingWeek(mergeGuest(createAccount('user'), saved), at)
  assert.equal(week.length, 7)
  assert.equal(week[5].condition, null)
  assert.equal(week[6].condition, 0)
  assert.equal(week[6].touch, 600)
  assert.equal(week[6].keyboard, 300)
  assert.equal(week[6].accuracy, 83)
  assert.equal(week[6].seconds, 103)
  assert.equal(week[6].streak, 1)
  assert.match(reviewWeek(week).next_tweak, /23:30/)
})
