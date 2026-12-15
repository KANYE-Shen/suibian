import { ongoing, updateSession, type Session, type Study } from './study.ts'

export const reward=80, redeemCost=300, priceCents=199, passSize=10, passDays=30
export const money=(cents:number)=>'¥'+(cents/100).toFixed(2)
export const price=money(priceCents)
export type Method='cash'|'wallet'|'points'|'pass'
export type Payment=Method|'bundle'
export type Destination='wallet'|'points'
export type Person='owner'|'guest'
export type Recipient={person:Person; name:string}
export type Ticket=Recipient & {method:Method;at:number}
export type Entry=
  | {kind:'credit';target:Destination;cents:number;at:number}
  | {kind:'wallet';cents:number;at:number}
  | {kind:'cash'|'points'|'pass'|'bundle';at:number}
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
  // In the admin simulator one cent buys one point. Old orders need no migration.
  return a.orders.reduce((n,o)=>o.kind==='credit'&&o.target==='points'?n+o.cents:
    o.kind==='points'?n-redeemCost:n,a.days.length*reward)
}
export function walletCents(a:Account){
  return a.orders.reduce((n,o)=>o.kind==='credit'&&o.target==='wallet'?n+o.cents:
    o.kind==='wallet'?n-o.cents:n,0)
}
export function credit(study:Study,target:Destination,cents:number,at=Date.now()):Study{
  if(!Number.isSafeInteger(cents)||cents<=0||cents>100000)return study
  const a=accountOf(study)
  return {...study,account:{...a,orders:[...a.orders,{kind:'credit',target,cents,at}]}}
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
export function purchase(study:Study,kind:Payment,recipient:Recipient,at=Date.now()):Study{
  const a=accountOf(study)
  if(ongoing(study)||a.ticket)return study
  if(kind==='wallet'&&walletCents(a)<priceCents)return study
  if(kind==='points'&&points(a)<redeemCost)return study
  if(kind==='pass'&&!pass(a,at).remaining)return study
  if(kind==='bundle'&&pass(a,at).remaining)return study
  const ticket=kind==='bundle'?undefined:{person:recipient.person,name:recipient.name.trim().slice(0,20),method:kind,at}
  const entry:Entry=kind==='wallet'?{kind,cents:priceCents,at}:{kind,at}
  return {...study,account:{...a,ticket,orders:[...a.orders,entry]}}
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
  return !!study.account?.orders.some(o=>o.kind!=='credit')||study.series.some(s=>s.completed)
}
