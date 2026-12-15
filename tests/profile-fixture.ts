import {ids,texts,trials} from '../src/bank.ts'
import {measure,type Response} from '../src/scoring.ts'
import {record,startSession} from '../src/study.ts'

// Synthetic, deterministic counts used in the Word example and UI regression checks.
export function sample(){
  let s=startSession('A',1,['有时','有时','有时'],'一般',false)
  s.ticket={person:'guest',name:'不应出现在分析中的备注',method:'cash',at:s.start}
  s.focusLosses=Array.from({length:3},(_,i)=>({at:s.start+100*i,id:'sart',phase:i===2?'break':'formal'}))
  for(const id of ids){
    if(id==='reading'){
      const answers=texts('A').questions.map((q,i)=>i===0?(q.answer==='A'?'B':'A'):q.answer)
      s=record(s,id,measure('A',id,{answers,answerMs:[2200,3700,4300,5100,5700,7200],
        probes:['在想与文章无关的事','在读文章'],paragraphMs:[12000,14000,11000]}))
      continue
    }
    const seq=trials('A',id)
    const counts:Record<string,number>={}
    const seen=(key:string)=>counts[key]=(counts[key]??0)+1
    const data:Response[]=seq.map(t=>{
      if(t.answer===null)return null
      if(t.answer==='press')return seen('go')>22?null:{key:'press',ms:400}
      if(t.answer==='hold')return seen('stop')>8?{key:'press',ms:280}:null
      let ms=400,wrong=false
      if('condition' in t&&t.condition==='opposite'){ms=600;wrong=seen('conflict')>8}
      if('size' in t){
        ms=t.size===8?500:750
        wrong=t.size===16&&seen(t.answer)>3
      }
      if(id==='two_back')wrong=seen(t.answer)>(t.answer==='right'?4:8)
      if('transition' in t){
        ms=t.transition==='switch'?600:400
        wrong=seen(t.transition)>(t.transition==='repeat'?10:7)
      }
      return {key:(t.answer==='right')!==wrong?'right':'left',ms}
    })
    s=record(s,id,measure('A',id,data,seq))
  }
  return s
}
