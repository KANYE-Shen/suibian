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
  strength:'刚才读完短文，你记住了不少细节。',
  why:'身边的提示越多，越值得分清哪些真正影响眼下的选择。',
  how:'先找到星星，再看右边紧挨着的是不是圆点。',
  life:'逛超市时，先想好这次要买的两样东西，再去看促销。',
  study:'学到水循环，合上书讲讲一滴水怎样从海面回到山上。',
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
