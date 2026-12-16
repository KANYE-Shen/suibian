import {ids,texts,trials} from '../src/bank.ts'
import {measure,type Response} from '../src/scoring.ts'
import {record,startSession} from '../src/study.ts'

export const oldScenes={
  style:'节奏探索型',
  life:{moment:'朋友们同时在群里聊时间和地点，消息一下就堆满了屏幕。',action:'先看看哪班车能赶上，再回一句你能到的时间。'},
  study:{moment:'你刚才在规则不变时答得很稳，读书时也可以借用这个节奏。',action:'每读完一节，试着给朋友讲讲刚学到的那个例子。'},
  work:{moment:'同伴们对一份海报各有想法，改来改去也难定稿。',action:'问一句“路过的人最该看见哪句话？”再决定哪行字要放大。'},
}

export const scenes={
  style:'节奏探索型',
  title:'保住眼前这一步',
  why:'周围的提示互相冲突时，你容易被无关的信息带偏，影响对目标的判断。',
  science:'专注一件事需要筛掉竞争信号。像读会议纪要时，旁边的群聊提示总抢先入眼。',
  how:'把目光带回关键线索，练习在干扰中保持判断，先求稳再加快节奏。',
  life:'想听清对方说的话时，把手机屏幕扣在桌上。',
  study:'听讲时只记下刚才改变的那条条件。',
  work:'几位同伴都在改海报，不妨先问“路过的人最该看到哪句话？”',
}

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

// Synthetic example: 13/14 with matching arrows, 10/14 with conflict (two timeouts).
export function interferenceSample(){
  const s=sample()
  delete s.ticket
  for(const id of ids){
    if(id==='reading'){
      const data=s.results.reading!.data
      if(Array.isArray(data))throw Error('reading')
      s.results.reading=measure('A',id,{...data,answerMs:[2200,3700,4200,5000,5700,7200]})
      continue
    }
    const seq=s.results[id]!.sequence!
    const counts:Record<string,number>={}
    const seen=(key:string)=>counts[key]=(counts[key]??0)+1
    const data:Response[]=seq.map((t,i)=>{
      if(t.answer===null)return null
      if(t.answer==='hold')return seen('stop')>10?{key:'press',ms:345}:null
      if(t.answer==='press')return seen('go')>23?null:{key:'press',ms:i%2?455:526}
      let ms=526,wrong=false
      if('condition' in t){
        const n=seen(t.condition)
        if(t.condition==='opposite'){
          if(n===5||n===12)return null
          ms=630
          wrong=n===4||n===13
        }else wrong=n===8
      }
      if('size' in t){wrong=seen(String(t.size))===4;ms=t.size===8?725:880}
      if(id==='two_back')wrong=seen(t.answer)===3
      if('transition' in t)wrong=t.transition==='switch'&&seen('shift')===6
      return {key:(t.answer==='right')!==wrong?'right':'left',ms}
    })
    s.results[id]=measure('A',id,data,seq)
  }
  return s
}

// High overall accuracy with most slips on switches. The times and sequence are synthetic.
export function switchSample(){
  const s=sample()
  delete s.ticket
  s.focusLosses=s.focusLosses!.map(e=>({...e,phase:'intro'}))
  for(const id of ids){
    if(id==='reading'){
      const data=s.results.reading!.data
      if(Array.isArray(data))throw Error('reading')
      s.results.reading=measure('A',id,{...data,answers:texts('A').questions.map(q=>q.answer),
        answerMs:[3100,3800,4100,4300,4900,5200]})
      continue
    }
    let stops=0,shifts=0
    const seq=s.results[id]!.sequence!
    const data:Response[]=seq.map((t,i)=>{
      if(t.answer===null)return null
      if(t.answer==='hold')return ++stops===2?{key:'press',ms:340}:null
      if(t.answer==='press')return {key:'press',ms:517}
      const shift='transition' in t&&t.transition==='switch'
      const error=shift&&[3,7].includes(++shifts)
      return {key:(t.answer==='right')!==error?'right':'left',ms:shift?612:id==='search'?900:517+(i%3-1)*12}
    })
    s.results[id]=measure('A',id,data,seq)
  }
  return s
}
