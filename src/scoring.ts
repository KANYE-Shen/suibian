import { texts, type Timed, type Task, type Trial, type Form } from './bank.ts'

// Version 2.7 saved explicit hold choices. New go/no-go trials record a non-press as null.
export type Press = 'press' | 'left' | 'right' | 'hold'
export type Response = { key: Press; ms: number } | null
export interface Reading {
  answers: string[]
  answerMs?: number[]
  paragraphMs: number[]
  probes: string[]
}
export type Observations = Response[] | Reading
export type Stats = Record<string, number | null>
export interface Attempt {
  at: number
  data: Observations
  metrics: Stats
  single?: boolean
  sequence?: Trial[]
  version?: '1.2' | '1.3'
}
export function average(values: number[]) {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null
}
export function median(values: number[]) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}
export function deviation(values: number[]) {
  const mean = average(values)
  if (mean === null || values.length < 2) return null
  return Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / (values.length - 1))
}
export function correct(t: Trial, r: Response) {
  return r ? t.answer===r.key : t.answer==='hold'||t.answer===null
}
export function graded(t:Trial) {
  return t.answer!==null && !('transition' in t && t.transition==='start')
}
export function tally(seq:Trial[],data:Response[]) {
  let right=0,wrong=0,missed=0
  data.forEach((r,i)=>{
    const item=seq[i]
    if(!graded(item))return
    if(correct(item,r))right++
    else { wrong++; if(!r)missed++ }
  })
  return {right,wrong,missed,done:data.length,unscored:data.length-right-wrong}
}
export function singleKey(id: Timed, data: Response[]) {
  return id !== 'sart' && new Set(data.flatMap(r => r ? [r.key] : [])).size === 1
}
type Row = { t: Trial; r: Response }
function group(rows: Row[]) {
  const times = rows.flatMap(({ t, r }) => r && correct(t, r) ? [r.ms] : [])
  return {
    times, count: times.length, n: rows.length, median: median(times),
    timeout: rows.filter(row => !row.r).length,
    wrong: rows.filter(({ t, r }) => r && !correct(t, r)).length,
  }
}
function contrast(a: ReturnType<typeof group>, b: ReturnType<typeof group>) {
  return {
    aHit: a.count, bHit: b.count, aTimeout: a.timeout, bTimeout: b.timeout,
    aMs: a.median, bMs: b.median,
    delta: a.count >= 2 && b.count >= 2 ? b.median! - a.median! : null,
  }
}

export function scoreTimed(id: Timed, seq: Trial[], data: Response[]): Stats {
  if (seq.length !== data.length) throw Error('题数与响应数不符')
  const rows = seq.map((t, i) => ({t, r: data[i]}))
  const where = (test: (t: Trial) => boolean) => group(rows.filter(({t}) => test(t)))
  switch (id) {
    case 'sart': {
      const go = where(t => t.answer === 'press')
      const stop = where(t => t.answer === 'hold')
      const mean = average(go.times), sd = deviation(go.times)
      return { omission: go.timeout, commission: stop.wrong, mean, sd,
        cv: mean && sd !== null ? sd / mean * 100 : null }
    }
    case 'flanker':
      return contrast(where(t => 'condition' in t && t.condition === 'same'),
        where(t => 'condition' in t && t.condition === 'opposite'))
    case 'search': {
      const at = (size: number, present: boolean) =>
        where(t => 'size' in t && t.size === size && t.answer === (present ? 'right' : 'left'))
      const a = at(8, true), b = at(16, true), noA = at(8, false), noB = at(16, false)
      return { ...contrast(a,b),
        aMiss: a.wrong, bMiss: b.wrong, aFalse: noA.wrong, bFalse: noB.wrong,
        aAllTimeout: a.timeout + noA.timeout, bAllTimeout: b.timeout + noB.timeout,
        aAbsentMs: noA.median, bAbsentMs: noB.median, aAbsentHit: noA.count, bAbsentHit: noB.count,
        aAbsentTimeout: noA.timeout, bAbsentTimeout: noB.timeout }
    }
    case 'two_back': {
      const same = where(t => t.answer === 'right'), diff = where(t => t.answer === 'left')
      return { match: same.count, different: diff.count, matchTimeout: same.timeout,
        diffTimeout: diff.timeout, balanced: 50 * (same.count / same.n + diff.count / diff.n) }
    }
    case 'switch':
      return contrast(where(t => 'transition' in t && t.transition === 'repeat'),
        where(t => 'transition' in t && t.transition === 'switch'))
  }
}

export function measure(form: Form, id: Task, data: Observations, sequence?:Trial[]): Attempt {
  if (id === 'reading' && !Array.isArray(data)) {
    const questions = texts(form).questions
    if (data.paragraphMs.length !== 3 || data.probes.length !== 2 || data.answers.length !== questions.length)
      throw Error('阅读记录不完整')
    return { at: Date.now(), version:'1.2', data, metrics: {
      correct: questions.filter((q, i) => data.answers[i] === q.answer).length,
      readMs: data.paragraphMs.reduce((s, v) => s + v, 0),
    } }
  }
  if (id !== 'reading' && Array.isArray(data) && sequence) {
    return { at: Date.now(), version:id==='sart'?'1.3':'1.2', data, sequence, metrics: scoreTimed(id, sequence, data), single: singleKey(id, data) }
  }
  throw Error('题型与响应不符')
}
