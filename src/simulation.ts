import {feedbackMs,forms,ids,meta,tasks,texts,trials,type Trial,type Timed} from './bank.ts'
import {measure,type Response} from './scoring.ts'
import {profile} from './profile.ts'
import {record,startSession,interrupted,type Session} from './study.ts'
import people from './personas.json' with {type:'json'}
import matching from './matching.json' with {type:'json'}
import {condition} from './analysisInput.ts'

const pick=<T,>(list:readonly T[])=>list[Math.floor(Math.random()*list.length)]
const between=(lo:number,hi:number)=>Math.round(lo+Math.random()*(hi-lo))
const variation=()=>Math.random()+Math.random()+Math.random()-1.5

// Generate actions, then use exactly the same scoring and result storage as a real run.
function draw(end:number,person:typeof people[number]):Session{
  const form=pick(forms)
  const sensitive=person.pattern
  const goal=matching.topics[sensitive as keyof typeof matching.topics].target??0
  const speed=between(320,580),scatter=between(55,185)
  const error=between(2,7)/100
  const losses=pick([0,0,1,1,2,3])
  let elapsed=0
  let s=startSession(form,goal,meta.self_report.items.map(()=>pick(meta.self_report.options)),pick(meta.state_pre),false,0)
  function input(id:Timed,t:Trial,i:number):Response{
    if(t.answer===null)return null
    const hard=('condition' in t&&t.condition==='opposite')||('size' in t&&t.size===16)
      ||('transition' in t&&t.transition==='switch')||t.answer==='hold'
    const extra=condition(id,t)===sensitive ? .32 : 0
    const p=error+extra+(hard ? .04 : 0)+(i>15 ? .02 : 0)
    const delay=id==='search'?550:id==='two_back'?170:id==='switch'?100:0
    const ms=Math.round(Math.max(125,Math.min(tasks[id].window_ms-10,
      speed+delay+(hard?105:0)+variation()*scatter+(i>15?extra*600:0))))
    if(t.answer==='hold')return Math.random()<p?{key:'press',ms:Math.max(130,ms-180)}:null
    if(t.answer==='press')return Math.random()<p*.65?null:{key:'press',ms}
    if(Math.random()<p*.12)return null
    const right=(t.answer==='right')!==(Math.random()<p)
    return {key:right?'right':'left',ms}
  }
  const lossEvents=Array.from({length:losses},()=>pick(ids))
  for(const id of ids){
    elapsed+=between(2800,5600)
    for(const lost of lossEvents){
      if(lost!==id)continue
      const phase=pick(['formal','intro','summary'])
      s.focusLosses!.push({at:elapsed,id,phase})
      if(phase==='formal')s.issues.push({at:elapsed,id,reason:interrupted})
      elapsed+=between(3000,11500)
    }
    if(id==='reading'){
      const paragraphMs=texts(form).paragraphs.map(()=>between(7200,15600))
      const answerMs=texts(form).questions.map(()=>between(1600,7800))
      const answers=texts(form).questions.map(q=>Math.random()<error+(sensitive==='read' ? .44 : .04)
        ?pick(Object.keys(q.options).filter(k=>k!==q.answer)):q.answer)
      const probes=[pick(tasks.reading.options),pick(tasks.reading.options)]
      elapsed+=[...paragraphMs,...answerMs].reduce((a,b)=>a+b,0)
      s=record(s,id,{...measure(form,id,{answers,answerMs,paragraphMs,probes}),at:elapsed})
    }else{
      const seq=trials(form,id)
      const data=seq.map((t,i)=>input(id,t,i))
      elapsed+=data.reduce((n,r)=>n+(r?.ms??tasks[id].window_ms)+feedbackMs,0)
      s=record(s,id,{...measure(form,id,data,seq),at:elapsed})
    }
  }
  const start=end-elapsed
  for(const item of [...Object.values(s.results),...s.focusLosses!,...s.issues])item.at+=start
  return {...s,simulationId:person.id,start,completed:end,deadline:undefined,breakTaken:true}
}
export function simulateSession(end=Date.now(),previous?:string){
  // Keep the same person on redraw. The tendency affects responses, never the score.
  const person=pick(people.filter(p=>p.id!==previous))??people[0]
  let s=draw(end,person)
  for(let attempt=0;attempt<12&&profile(s).style.id==='pending';attempt++)s=draw(end,person)
  return s
}
