import { feedbackMs, tasks, type Trial, type Timed } from './bank.ts'
import { correct, type Response, type Press } from './scoring.ts'

export const prepareMs = 1100
export const beginMs = 650
export const maxGap = 250
export type Verdict = 'correct' | 'wrong'
export interface Frame {
  phase: '准备' | '开始' | '题目' | '遮罩' | '反馈' | '重新开始记'
  index: number
  verdict?: Verdict
  press?: Press
}

export function keyFor(id: Timed, code: string) : Press | undefined {
  if (id === 'sart') return code === 'Space' ? 'press' : undefined
  if (code === 'ArrowLeft') return 'left'
  if (code === 'ArrowRight') return 'right'
}

// Include discarded taps in the quiet interval: a rapid burst must not bleed into the next trial.
export function inputGuard(){
  let last=-Infinity
  return (at:number,onset:number)=>{
    const quiet=at-last>=140
    last=Math.max(at,last)
    return quiet && at-onset>=100
  }
}

export function runClock(id: Timed, list: Trial[], paint: (frame: Frame) => void,
    finish: (data: Response[]) => void, lag: () => void, onFinal: () => void) {
  const data:Response[]=[]
  const accepts=inputGuard()
  const visible=id==='sart'?tasks.sart.digit_ms:id==='two_back'?tasks.two_back.letter_ms:undefined
  const windowMs=tasks[id].window_ms
  let phase:Frame['phase']='准备'
  let index=-1,onset=0,until=0,handle=0,stopped=false
  let last:number|undefined

  function show(next:Frame['phase'],ms:number){
    phase=next
    paint({phase,index})
    const now=performance.now()
    if(next==='题目')onset=now
    until=next==='遮罩'?onset+windowMs:now+ms
  }
  function advance(){
    index++
    if(index===list.length){dispose();finish(data);return}
    const item=list[index]
    if(index>0 && 'position' in item && item.position===1){
      show('重新开始记',tasks.two_back.between_blocks_ms)
    }else show('题目',visible??windowMs)
  }
  function settle(response:Response){
    data.push(response)
    if(data.length===list.length)onFinal()
    if(list[index].answer===null){advance();return}
    phase='反馈'
    paint({phase,index,verdict:correct(list[index],response)?'correct':'wrong',press:response?.key})
    until=performance.now()+feedbackMs
  }
  function onKey(e:KeyboardEvent){
    if(e.altKey||e.ctrlKey||e.metaKey||e.isComposing||e.shiftKey)return
    const key=keyFor(id,e.code)
    if(!key)return
    e.preventDefault()
    if(stopped||e.repeat||!accepts(e.timeStamp,onset))return
    if(phase!=='题目'&&phase!=='遮罩'||list[index].answer===null)return
    const ms=e.timeStamp-onset
    if(ms<windowMs)settle({key,ms})
  }
  function dispose(){
    stopped=true
    cancelAnimationFrame(handle)
    document.removeEventListener('keydown',onKey)
  }
  function tick(){
    if(stopped)return
    const now=performance.now()
    if(last!==undefined&&now-last>maxGap&&data.length<list.length){dispose();lag();return}
    if(last===undefined)show('准备',prepareMs)
    last=now
    if(now>=until){
      switch(phase){
        case '准备':show('开始',beginMs);break
        case '开始':case '反馈':advance();break
        case '重新开始记':show('题目',visible??windowMs);break
        case '题目':
          if(visible!==undefined){show('遮罩',windowMs-visible);break}
          settle(null);break
        case '遮罩':settle(null);break
      }
    }
    if(!stopped)handle=requestAnimationFrame(tick)
  }
  handle=requestAnimationFrame(tick)
  document.addEventListener('keydown',onKey)
  return dispose
}
