import { ongoing, updateSession, type Session, type Study } from './study.ts'

export const reward=80, redeemCost=300, price='¥1.99', passSize=10, passDays=30
export type Method='cash'|'points'|'pass'
export type Person='owner'|'guest'
export type Recipient={person:Person; name:string}
export type Ticket=Recipient & {method:Method;at:number}
type Entry={kind:Method|'bundle';at:number}
export interface Account {
  days:string[]
  orders:Entry[]
  ticket?:Ticket
}
export function accountOf(study:Study):Account{
  return study.account??{days:[],orders:[]}
}
export function dateKey(at:number){
  const d=new Date(at)
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
export function week(at:number){
  const now=new Date(at)
  const monday=now.getDate()-(now.getDay()+6)%7
  return Array.from({length:7},(_,i)=>dateKey(new Date(now.getFullYear(),now.getMonth(),monday+i,12).getTime()))
}
export function points(a:Account){
  return a.days.length*reward-a.orders.filter(o=>o.kind==='points').length*redeemCost
}
export function pass(a:Account,at=Date.now()){
  const last=a.orders.map(o=>o.kind).lastIndexOf('bundle')
  if(last<0)return {remaining:0,expires:0}
  const expires=a.orders[last].at+passDays*86400000
  const used=a.orders.slice(last+1).filter(o=>o.kind==='pass').length
  return {expires,remaining:at<expires?Math.max(0,passSize-used):0}
}
export function signIn(study:Study,at=Date.now()):Study{
  const a=accountOf(study), day=dateKey(at)
  if(a.days.includes(day))return study
  return {...study,account:{...a,days:[...a.days,day]}}
}
// A checkout reserves exactly one assessment, not one attempt per task.
export function purchase(study:Study,kind:Entry['kind'],recipient:Recipient,at=Date.now()):Study{
  const a=accountOf(study)
  if(ongoing(study)||a.ticket)return study
  if(kind==='points'&&points(a)<redeemCost)return study
  if(kind==='pass'&&!pass(a,at).remaining)return study
  if(kind==='bundle'&&pass(a,at).remaining)return study
  const ticket=kind==='bundle'?undefined:{person:recipient.person,name:recipient.name.trim().slice(0,20),method:kind,at}
  return {...study,account:{...a,ticket,orders:[...a.orders,{kind,at}]}}
}
export function beginAssessment(study:Study,session:Session):Study{
  const account=study.account
  if(!account?.ticket)return updateSession(study,session)
  return updateSession({...study,account:{...account,ticket:undefined}},{...session,ticket:account.ticket})
}
export function participant(ticket?:Recipient) {
  return ticket?.person==='guest'?(ticket.name?'访客 · '+ticket.name:'访客'):ticket?.name||'本人'
}
export function canTrain(study:Study){
  return !!study.account?.orders.length||study.series.some(s=>s.completed)
}
