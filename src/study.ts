import { forms, ids, meta, totalMs, type Form, type Task } from './bank.ts'
import type { Attempt } from './scoring.ts'

export const storageKey = 'suibian.focus-zh-1.0'
export const adminStorageKey = storageKey+'.admin'
export const interrupted = '切出页面'
export const abandoned = '中途退出'
export const stutter = '设备有卡顿'
export const misunderstood = '规则没理解'
export type Issue = { id: Task; reason: string; at: number; attempt?: Attempt }
export interface Session {
  form: Form
  goal: number
  week: string[]
  energy: string
  changed: boolean
  start: number
  deadline?: number
  completed?: number
  results: Partial<Record<Task, Attempt>>
  selected?: Task
  active?: Task
  pending?: {id: Task; attempt: Attempt}
  summary?: Task
  restUntil?: number
  breakTaken?: boolean
  issues: Issue[]
  post: string[]
}
export type PracticeLog = {goal: number; at: number; seconds: number; result: string; note?: string}
export type Plan = {goal: number; since: number; finished?: number}
export type Study = {
  series: Session[]
  plan?: Plan
  logs: PracticeLog[]
}
export function emptyStudy(): Study { return {series: [], logs: []} }
export function latest(study: Study) { return study.series.at(-1) }
export function ongoing(study: Study) {
  const last = latest(study)
  return last && !last.completed ? last : undefined
}
export function complete(study: Study) { return study.series.filter(s => s.completed) }
export function nextForm(study: Study): Form | undefined {
  return forms[complete(study).length]
}
export function startSession(form: Form, goal: number, week: string[], energy: string, changed: boolean, start=Date.now()): Session {
  return {form, goal, week, energy, changed, start, deadline:start+totalMs, results: {}, issues: [], post: []}
}
export function remaining(s:Session) { return ids.filter(id=>!s.results[id]) }
export function nextTask(s: Session) {
  const selected=s.pending?.id ?? s.active ?? s.selected
  return selected && !s.results[selected] ? selected : remaining(s)[0]
}
export function updateSession(study: Study, session: Session): Study {
  const last=latest(study)
  const prev=last?.start===session.start && last.form===session.form ? study.series.slice(0,-1) : study.series
  return {...study, series: [...prev, session]}
}
export function record(s: Session, id: Task, attempt: Attempt): Session {
  return { ...s, selected:undefined, active: undefined, pending: undefined, summary:id, results: {...s.results,[id]: attempt} }
}
export function breakDue(s:Session) {
  return !s.breakTaken && Object.keys(s.results).length===3
}
export function continueAfterSummary(s:Session):Session {
  if(breakDue(s))return {...s,summary:undefined,breakTaken:true,restUntil:Date.now()+meta.break_seconds*1000}
  return {...s,summary:undefined}
}
export function invalidate(s: Session, id: Task, reason: string) {
  const results = {...s.results}
  const attempt = results[id] ?? (s.pending?.id === id ? s.pending.attempt : undefined)
  delete results[id]
  return {...s, selected:id, active: undefined, pending: undefined, summary:undefined, results, issues: [...s.issues, {id, reason, at: Date.now(), attempt}]}
}
export function finish(s: Session, reasons: Partial<Record<Task, string>>): Session {
  if (nextTask(s)) throw Error('还有未完成的项目')
  const affected = ids.filter(id => reasons[id])
  if (affected.length === 0) return {...s, completed: Date.now(), post: [...s.post,meta.state_post[0]]}
  const after = affected.reduce((state, id) => invalidate(state,id,reasons[id]!),s)
  return {...after, post: [...s.post,...new Set(affected.map(id => reasons[id]!))]}
}
export function readStudy(key=storageKey): Study {
  const raw = localStorage.getItem(key)
  if (!raw) return emptyStudy()
  const study: Study = JSON.parse(raw)
  if (!Array.isArray(study.series) || !Array.isArray(study.logs)) throw Error('记录格式不符')
  const current = ongoing(study)
  if (current?.active) {
    const updated = updateSession(study, invalidate(current, current.active, abandoned))
    localStorage.setItem(key, JSON.stringify(updated))
    return updated
  }
  return study
}
export function dateText(ms: number, withTime = false) {
  return new Date(ms).toLocaleDateString('zh-CN', {month:'short',day:'numeric',
    ...(withTime ? {hour:'2-digit', minute:'2-digit', hour12:false} : {})})
}
function day(ms: number) {
  const d = new Date(ms)
  return Date.UTC(d.getFullYear(),d.getMonth(),d.getDate()) / 86400000
}
export function sameDay(ms: number) { return day(Date.now()) === day(ms) }
export function dateRange(ms: number) {
  const at = (offset: number) => {
    const d = new Date(ms)
    d.setDate(d.getDate() + offset)
    return dateText(+d)
  }
  return at(1) + ' 至 ' + at(3)
}
export function available(study: Study): boolean {
  if (ongoing(study)) return true
  const next = nextForm(study)
  if (next === 'A') return true
  if (!next) return false
  if (next === 'C') return Boolean(study.plan?.finished)
  return day(Date.now()) > day(latest(study)!.completed!)
}
