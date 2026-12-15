import {ids} from './bank.ts'
import {graded,median} from './scoring.ts'
import {resultBars,reading} from './report.ts'
import {interrupted,type Session} from './study.ts'

const labels=['持续反应','抗干扰','视觉搜索','工作记忆','规则切换','阅读理解']
export function profile(s:Session) {
  // Combine both press and hold conditions; the other five tasks each have one breakdown.
  const axes=ids.map((id,i)=>{
    const rows=i===0?[...resultBars(s,0),...resultBars(s,1)]:resultBars(s,i+1)
    const total=rows.reduce((n,r)=>n+r.total,0)
    const hits=rows.reduce((n,r)=>n+r.correct,0)
    return {id,label:labels[i],total,hits,rate:hits/total}
  })
  const total=axes.reduce((sum,a)=>sum+a.total,0)
  const hits=axes.reduce((sum,a)=>sum+a.hits,0)
  const times=ids.flatMap(id=>{
    const {sequence,data}=s.results[id]!
    if(!Array.isArray(data))return []
    return data.flatMap((r,i)=>r&&(!sequence||graded(sequence[i]))?[r.ms]:[])
  })
  const losses=s.focusLosses?.length??s.issues.filter(i=>i.reason===interrupted).length
  const best=[...axes].sort((a,b)=>b.rate-a.rate)
  const perfect=best.filter(a=>a.rate===1)
  const tags:string[]=[]
  if(!times.length)tags.push('未记录到有效按键')
  else if(perfect.length===6)tags.push('六项全对')
  else if(perfect.length)tags.push(...perfect.slice(0,2).map(a=>a.label+'全对'))
  else if(best[0].rate>best[1].rate)tags.push(best[0].label+'正确率最高')
  if(times.length&&s.focusLosses&&losses===0)tags.push('全程未切出')
  const lowest=best.at(-1)!
  return {axes,total,hits,accuracy:hits/total,losses,tags,
    keyMs:median(times),readingMs:median(reading(s).answerMs??[]),
    practice:times.length&&lowest.rate<1&&lowest.rate!==best[4].rate?lowest:undefined}
}
