import { ids, trials, type Form, type Source, type Task, type Timed, type Trial } from './bank.ts'
import type { Attempt, Reading, Response } from './scoring.ts'
import type { Account, Ticket } from './account.ts'
import type { AiReport } from './ai.ts'

export const storageKey = 'suibian.focus-zh-1.0'
export const adminStorageKey = storageKey+'.admin'
export const interrupted = '切出页面'
export const abandoned = '中途退出'
export const misunderstood = '规则没理解'
export type Draft = {id:'reading';data:Reading} | {id:Timed;sequence:Trial[];data:Response[]}
export function newDraft(id:Task,form:Source):Draft {
  return id==='reading'?{id,data:{answers:[],answerMs:[],paragraphMs:[],probes:[]}}:
    {id,sequence:trials(form,id),data:[]}
}
export type Issue = { id: Task; reason: string; at: number; attempt?: Attempt }
export interface Session {
  simulationId?: string
  aiReport?: AiReport
  // Consent belongs to one run, and only to its local service or the original invitation.
  reportConsent?: 'local'|number
  reportAttempt?: string
  ticket?: Ticket
  focusLosses?: {at:number; id:Task; phase:string}[]
  form: Form
  goal: number
  week: string[]
  energy: string
  changed: boolean
  start: number
  completed?: number
  results: Partial<Record<Task, Attempt>>
  selected?: Task
  active?: Task
  draft?: Draft
  pending?: {id: Task; attempt: Attempt}
  summary?: Task
  resting?: boolean
  breakTaken?: boolean
  issues: Issue[]
  post: string[]
}
export type PracticeLog = {goal: number; at: number; seconds: number; result: string; note?: string}
export type Plan = {goal: number; since: number; finished?: number}
export type Study = {
  simulation?: Session
  series: Session[]
  guests?: Session[]
  account?: Account
  plan?: Plan
  logs: PracticeLog[]
}
export function emptyStudy(): Study { return {series: [], logs: []} }
export function latest(study: Study) { return study.series.at(-1) }
export function ongoing(study: Study) {
  const guest=study.guests?.at(-1)
  if(guest&&!guest.completed)return guest
  const last = latest(study)
  return last && !last.completed ? last : undefined
}
export function complete(study: Study) { return study.series.filter(s => s.completed) }
export function startSession(form: Form, goal: number, week: string[], energy: string, changed: boolean, start=Date.now()): Session {
  return {form, goal, week, energy, changed, start, results: {}, issues: [], post: [], focusLosses:[]}
}
export function remaining(s:Session) { return ids.filter(id=>!s.results[id]) }
export function nextTask(s: Session) {
  const selected=s.pending?.id ?? s.active ?? s.selected
  return selected && !s.results[selected] ? selected : remaining(s)[0]
}
export function updateSession(study: Study, session: Session): Study {
  const field=session.ticket?.person==='guest'?'guests':'series'
  const history=study[field]??[]
  const last=history.at(-1)
  const replace=last?.start===session.start && last.form===session.form
  return {...study,[field]:[...(replace?history.slice(0,-1):history),session]}
}
export function record(s: Session, id: Task, attempt: Attempt): Session {
  const results={...s.results,[id]:attempt}
  const completed=ids.every(t=>results[t])?attempt.at:undefined
  return {...s,selected:undefined,active:undefined,draft:undefined,pending:undefined,results,completed,summary:completed?undefined:id}
}
export function breakDue(s:Session) {
  return !s.breakTaken && Object.keys(s.results).length===3
}
export function continueAfterSummary(s:Session):Session {
  if(breakDue(s))return {...s,summary:undefined,breakTaken:true,resting:true}
  return {...s,summary:undefined}
}
export function invalidate(s: Session, id: Task, reason: string) {
  const results = {...s.results}
  const attempt = results[id] ?? (s.pending?.id === id ? s.pending.attempt : undefined)
  delete results[id]
  return {...s, selected:id, active: undefined, draft:undefined, pending: undefined, summary:undefined, results, issues: [...s.issues, {id, reason, at: Date.now(), attempt}]}
}
export function readStudy(key=storageKey): Study {
  const raw = localStorage.getItem(key)
  if (!raw) return emptyStudy()
  const study: Study = JSON.parse(raw)
  if (!Array.isArray(study.series) || !Array.isArray(study.logs)) throw Error('记录格式不符')
  if(study.guests&&!Array.isArray(study.guests))throw Error('访客记录格式不符')
  if(study.account&&(!Array.isArray(study.account.days)||!Array.isArray(study.account.orders)))throw Error('积分记录格式不符')
  const current = ongoing(study)
  // Older versions could leave all six results waiting for the closing questionnaire.
  if(current && !nextTask(current)){
    const completed=Math.max(current.start,...ids.map(id=>current.results[id]!.at))
    const updated=updateSession(study,{...current,completed,summary:undefined})
    localStorage.setItem(key,JSON.stringify(updated))
    return updated
  }
  // Older, timed attempts did not store a per-question checkpoint.
  if (current?.active && current.draft?.id!==current.active) {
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
