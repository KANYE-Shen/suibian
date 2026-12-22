import { dayMs, localDay, streak, type Account, type Activity } from './commerce.ts'
import { groups } from './v3Tasks.ts'
import type { RecallKey } from './enduranceCorpus.ts'

export type InputMode = 'touch' | 'keyboard'
export type Rewind = { fromSec: number; toSec: number }
export type StudyRow = {
  id: string
  at: number
  itemId: string
  kind: Activity
  seconds: number
  conditionScore?: number
  paragraphMs?: number[]
  rewinds?: Rewind[]
  blurCount?: number
  hits?: number
  total?: number
  reactions?: Record<InputMode, number[]>
  details?: Record<string, number>
}

export function clampVideoSeek(targetSec: number, maxWatchedSec: number) {
  return Math.max(0, Math.min(targetSec, maxWatchedSec))
}

export type RecallInput = RecallKey & {
  id: string
  answer: string
  paragraphMs: number[]
  rewindCount: number
  blurCount: number
}
export type RecallFeedback = {
  caught_well: string
  missed_condition: string
  next_cue: string
  conditionScore: number
}

// 每个要点由几组意思组成。组内允许换个说法，组间都得说到，避免只提了主题就算答对。
function matches(answer: string, source: string, terms: string[]) {
  const clean = (s: string) => s.replace(/[\s，。、“”！：；,.]/g, '').toLowerCase()
  const text = clean(answer)
  return text.includes(clean(source)) || terms.every(group =>
    group.split('|').some(word => text.includes(clean(word))))
}

export function evaluateRecall(input: RecallInput): RecallFeedback {
  const { answer, coreClaim, keyConditions, keywords, paragraphMs, rewindCount, blurCount } = input
  const main = matches(answer, coreClaim, keywords[0])
  const missing = keyConditions.filter((line, i) => !matches(answer, line, keywords[i + 1]))
  const dwell = paragraphMs.filter(value => value > 0)
  const shortest = Math.min(...dwell)
  const quick = dwell.length > 0 && shortest < 5000
    ? `第 ${paragraphMs.indexOf(shortest) + 1} 段只停了 ${(shortest / 1000).toFixed(1)} 秒，下次可以在这里多停一会儿。` : ''
  const observation = rewindCount
    ? `刚才回看了 ${rewindCount} 次，${missing.length ? '下次可以专门听听转折后面那句。' : '这一步很管用。'}`
    : quick || (blurCount ? `中途切出暂停了 ${blurCount} 次，回来先接上前一句就好。` : '')
  return {
    caught_well: main ? '你抓住了主线：' + coreClaim : '可以把主线再说清楚一点：' + coreClaim,
    missed_condition: (missing.length ? '还差这个条件：' + missing.join('还有，') : '条件也说到了：' + keyConditions.join('')) + observation,
    next_cue: missing.length
      ? '下次碰到“但”“前提是”“几点后”或“除外”，停一下，把后半句也带上。'
      : '下次也这样，先用一句话说结论，再说它在什么时候才成立。',
    conditionScore: Math.round(100 * (1 - missing.length / keyConditions.length)),
  }
}

function game<T extends string>(id: T, name: string, hint: string, ...indices: number[]) {
  return { id, name, hint, groups: indices.map(i => groups[i].name) }
}

export const games = [
  game('urgent', '插队急件', '回完消息，接着做哪一步？', 4),
  game('lanes', '双线来回切', '窗口一换，判断规则也跟着换。', 4, 1),
  game('bell', '手里忙着还记着事', '给词语分类，别忘了刚才的约定。', 4, 3),
  game('last', '只记最后两个', '消息一条条来，只留住最后两条。', 3, 4),
  game('grid', '重排方格找数', '数字换了位置，照样挨个找。', 2),
  game('breath', '数呼吸 1 到 9', '发现走神了，就从一再来。', 0),
  game('stop', '看提示该停就停', '改看形状还是填充？见到停就忍住。', 0, 1),
  game('notice', '45 秒短通知盖住问答', '记下截止时间，再试试特殊情况。', 5),
  game('proof', '密集错字排雷', '逐行对照，揪出差了一笔的字。', 2, 1, 5),
  game('stars', '星星找搭子', '只找紧挨在星星右边的圆点。', 0, 2),
]
export type GameCard = typeof games[number]
export type GameId = GameCard['id']

export function pickDailyMiniGames(
  dateKeyStr: string,
  weakestGroups: string[],
  dayOffset = 0,
  settings: Partial<Record<GameId, { enabled?: boolean; weight?: number }>> = {},
) {
  const parsed = Date.parse(dateKeyStr.slice(0, 10))
  const day = (Number.isFinite(parsed) ? Math.floor(parsed / dayMs) : 0) + dayOffset
  const available = games.filter(card => settings[card.id]?.enabled !== false)
  for (const card of games) {
    if (available.length >= 4) break
    if (!available.includes(card)) available.push(card)
  }
  const choose = (pool: GameCard[], start: number, count: number) => {
    if (!pool.length || count <= 0) return []
    const weighted = pool.flatMap(card => Array.from({
      length: Math.max(1, Math.min(5, settings[card.id]?.weight ?? 1)),
    }, () => card))
    const result: GameCard[] = []
    for (let step = 0; result.length < count && step < weighted.length * 8; step++) {
      const card = weighted[((start + step) % weighted.length + weighted.length) % weighted.length]
      if (!result.includes(card)) result.push(card)
    }
    for (const card of pool) {
      if (result.length >= count) break
      if (!result.includes(card)) result.push(card)
    }
    return result
  }
  const weak = [...new Set(weakestGroups)].filter(group => available.some(card => card.groups.includes(group))).slice(0, 2)
  if (!weak.length) return choose(available, day * 3, 4)
  const selected: GameCard[] = []
  for (const [index, group] of weak.entries()) {
    const candidates = available.filter(card => card.groups.includes(group) && !selected.includes(card))
    selected.push(...choose(candidates.length ? candidates : available, day + index * 7, 1))
  }
  const rest = available.filter(card => !weak.some(group => card.groups.includes(group)))
  selected.push(...choose(rest, day * 2, 4 - selected.length))
  if (selected.length < 4) selected.push(...choose(available.filter(card => !selected.includes(card)), day * 3, 4 - selected.length))
  return selected.slice(0, 4)
}

export function mean(values: number[]) {
  return values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null
}

export function formatTime(seconds: number) {
  const s = Math.floor(seconds)
  return s < 60 ? s + ' 秒' : Math.floor(s / 60) + ' 分' + (s % 60 ? s % 60 + ' 秒' : '')
}

export function trainingWeek(user: Account, now = Date.now()) {
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(now)
    date.setDate(date.getDate() + i - 6)
    const day = localDay(+date)
    const rows = (user.study ?? []).filter(r => localDay(r.at) === day)
    const reading = rows.filter(r => r.kind !== 'game')
    const accuracy = (entries: StudyRow[]) => {
      const total = entries.reduce((n, r) => n + (r.total ?? 0), 0)
      return total ? Math.round(100 * entries.reduce((n, r) => n + (r.hits ?? 0), 0) / total) : null
    }
    const speed = (mode: InputMode) => mean(rows.flatMap(r => r.reactions?.[mode] ?? []))
    return {
      day, streak: streak(user, +date), rounds: rows.length,
      seconds: reading.length ? Math.round(reading.reduce((n, r) => n + r.seconds, 0)) : null,
      condition: mean(reading.flatMap(r => r.conditionScore === undefined ? [] : [r.conditionScore])),
      accuracy: accuracy(rows.filter(r => r.kind === 'game')),
      interruption: accuracy(rows.filter(r => ['urgent', 'lanes', 'bell', 'last'].includes(r.itemId))),
      touch: speed('touch'), keyboard: speed('keyboard'),
      late: rows.some(r => {
        const at = new Date(r.at)
        return at.getHours() === 23 && at.getMinutes() >= 30
      }),
      rushed: rows.some(r => r.paragraphMs?.some(ms => ms > 0 && ms < 5000) || r.details?.early),
    }
  })
}
export type WeekDay = ReturnType<typeof trainingWeek>[number]
export type WeeklyReview = { highlight: string; next_tweak: string }

export function reviewWeek(days: WeekDay[]): WeeklyReview {
  const active = days.filter(d => d.rounds)
  if (!active.length) return {
    highlight: '这七天还没有完成的练习。',
    next_tweak: '先选一篇 90 秒短文，看完试着说出一个例外。',
  }
  const seconds = active.reduce((n, d) => n + (d.seconds ?? 0), 0)
  const condition = mean(active.flatMap(d => d.condition ?? []))
  const accuracy = mean(active.flatMap(d => d.accuracy ?? []))
  const highlight = `这周有 ${active.length} 天做了练习。` +
    (seconds ? `原速看了 ${formatTime(seconds)}。` : '') +
    (condition !== null ? `平均每天记住了 ${condition}% 的条件。` : '') +
    (accuracy !== null ? `小训练的日均准确率是 ${accuracy}%。` : '')
  const late = active.some(d => d.late)
  const rushed = active.some(d => d.rushed)
  const tweak = late ? '有练习在 23:30 或更晚结束，困了容易漏看细节，明天试着往前挪一小时。' : ''
  return {
    highlight,
    next_tweak: tweak + (rushed ? '有几下赶得有点急，下次先把条件念完再动手。'
      : late ? '' : '明天先用一句话说出要做的下一步，回完消息再接着做。'),
  }
}
