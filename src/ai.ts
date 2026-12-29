import {ids,texts,type Task} from './bank.ts'
import {condition} from './analysisInput.ts'
import {average,correct,deviation,graded,median} from './scoring.ts'
import {interrupted,type Session} from './study.ts'
import format from './portrait-format.json' with {type:'json'}
import people from './personas.json' with {type:'json'}

export const personById=(id?:string)=>people.find(p=>p.id===id)
export type PortraitText=Record<Exclude<keyof typeof format.schema.properties,'style'>,string>

export const axisLabels=['持续专注','节奏稳定','反应抑制','干扰过滤','信息更新','灵活切换']
export const conditions={
  go:'该按',stop:'该停',same:'一致',conflict:'冲突',sparse:'稀疏',dense:'密集',match:'相同',different:'不同',
  repeat:'沿用',shift:'切换',read:'阅读',watch:'只看',start:'参照',
}
export type Row={
  task:Task; n:number; condition:keyof typeof conditions
  expected:string|null; answer:string|null; correct:boolean|null; ms:number|null
}
export type AiReport={
  style:string; brief:string; scores:number[]; evidence?:string[]; portrait?:PortraitText
}
export type ReportInput={
  rows:Row[]; focus:{formal:number;other:number;legacy:boolean}
}&({schema:'focus-trials/1'}|{schema:'focus-trials/2';extra:{simulationId:string}|null})
const ms=(n?:number)=>n&&Number.isFinite(n)&&n>0?Math.round(n*100)/100:null

// Only an allowlisted fictional ID may accompany observations. No names, free text or timestamps.
export function reportInput(s:Session):ReportInput|null{
  const rows:Row[]=[]
  for(const task of ids){
    const attempt=s.results[task]
    if(!attempt)return null
    const {sequence,data}=attempt
    if(task==='reading'&&!Array.isArray(data)){
      const questions=texts(s.form).questions
      questions.forEach((q,i)=>rows.push({task,n:i+1,condition:'read',expected:q.answer,answer:data.answers[i],
        correct:q.answer===data.answers[i],ms:ms(data.answerMs?.[i])}))
    }else if(task!=='reading'&&Array.isArray(data)&&sequence?.length===data.length){
      sequence.forEach((t,i)=>{
        const r=data[i]
        const group=graded(t)?condition(task,t):t.answer===null?'watch':'start'
        rows.push({task,n:i+1,condition:group,expected:t.answer,answer:r?.key??null,
          correct:graded(t)?correct(t,r):null,ms:ms(r?.ms)})
      })
    }else return null
  }
  const formal=s.focusLosses?.filter(e=>e.phase==='formal').length??s.issues.filter(i=>i.reason===interrupted).length
  const person=!s.ticket&&personById(s.simulationId)
  return {schema:'focus-trials/2',rows,focus:{formal,other:s.focusLosses?s.focusLosses.length-formal:0,legacy:!s.focusLosses},
    extra:person?{simulationId:person.id}:null}
}
export function summarize({rows,focus}:ReportInput){
  const gradedRows=rows.filter(r=>r.correct!==null)
  const hits=gradedRows.filter(r=>r.correct).length
  const times=(list:Row[])=>list.flatMap(r=>r.ms===null?[]:[r.ms])
  const keyMs=median(times(gradedRows.filter(r=>r.task!=='reading')))
  const readingMs=median(times(gradedRows.filter(r=>r.task==='reading')))
  const anchors:string[]=[]
  const groups=Object.entries(conditions).flatMap(([key,label])=>{
    const group=gradedRows.filter(r=>r.condition===key)
    if(!group.length)return []
    const right=group.filter(r=>r.correct)
    // As in the detail charts, search speed uses only correct target-present trials.
    const measured=times(right.filter(r=>r.task!=='search'||r.expected==='right'))
    const midpoint=Math.ceil(group.length/2)
    anchors.push(label+'答对'+right.length+'/'+group.length)
    return [{key,label,total:group.length,correct:right.length,
      firstHalf:{total:midpoint,correct:group.slice(0,midpoint).filter(r=>r.correct).length},
      secondHalf:{total:group.length-midpoint,correct:group.slice(midpoint).filter(r=>r.correct).length},
      timeouts:group.filter(r=>!r.answer&&!r.correct).length,
      timedCorrect:measured.length,correctMedianMs:median(measured),
      cvPercent:measured.length>=4?Math.round(1000*deviation(measured)!/average(measured)!)/10:null}]
  })
  if(keyMs!==null)anchors.push('按键中位数'+Math.round(keyMs)+'毫秒')
  if(readingMs!==null)anchors.push('阅读答题中位数'+(readingMs/1000).toFixed(1)+'秒')
  return {total:gradedRows.length,hits,accuracy:hits/gradedRows.length,keyMs,readingMs,
    focusLosses:focus.formal+focus.other,groups,anchors}
}
export function validPortrait(value:unknown):value is PortraitText{
  if(!value||typeof value!=='object'||Array.isArray(value))return false
  const fields=Object.entries(format.schema.properties).filter(([k])=>k!=='style')
  const lines=Object.values(value)
  return lines.length===fields.length&&new Set(lines).size===fields.length&&fields.every(([key,{pattern}])=>{
    const line=(value as Record<string,unknown>)[key]
    return typeof line==='string'&&line.trim()===line&&new RegExp(pattern,'u').test(line)
      &&line.split('“').length===line.split('”').length
      &&!/(你总是|你肯定|这说明你|智力低下|人格|天生|焦虑症|沸点|网购|水循环)/.test(line)
  })
}
export function validReport(value:unknown,anchors:string[]):value is AiReport{
  if(!value||typeof value!=='object')return false
  const {scores,style,brief,evidence,portrait}=value as AiReport
  return Array.isArray(scores)&&scores.length===6&&scores.every(n=>Number.isInteger(n)&&n>=0&&n<=100)
    &&typeof style==='string'&&/^[\p{Script=Han}]{2,8}型$/u.test(style)
    &&typeof brief==='string'&&[...brief].length>=20&&[...brief].length<=30
    &&anchors.some(a=>brief.includes(a))&&!/[\r\n\p{Number}]/u.test(anchors.reduce((s,a)=>s.replaceAll(a,''),brief))
    &&(portrait===undefined?
      Array.isArray(evidence)&&evidence.length===6&&evidence.every(v=>typeof v==='string'&&v.trim().length>0&&[...v].length<=45):
      evidence===undefined&&validPortrait(portrait))
    &&!/\u8111\u9f84|\u524d\u989d\u53f6|\u8bca\u65ad|\u6cbb\u7597|\u8111\u635f\u4f24|\u591a\u52a8\u75c7|\u75be\u75c5|\u75c5\u75c7|\u7597\u6548|\u0061\u0064\u0068\u0064|障碍|智商|抑郁|人格缺陷/i.test([style,brief,...(evidence??Object.values(portrait!))].join(''))
}
