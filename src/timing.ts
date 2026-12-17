import type { Timed } from './bank.ts'
import type { Press } from './scoring.ts'

export type Verdict = 'correct' | 'wrong'
export type Choice = Press | 'next'

export function keyFor(id:Timed,code:string,watch=false):Choice|undefined {
  const enter=code==='Enter'||code==='NumpadEnter'
  if(watch)return enter?'next':undefined
  if(id==='sart')return code==='Space'?'press':enter?'hold':undefined
  if(code==='ArrowLeft')return 'left'
  if(code==='ArrowRight')return 'right'
}

// Elapsed time is a measurement only. No deadline or frame loop drives a question.
export function activeClock(now=()=>performance.now()){
  let since:number|undefined,excluded=0
  return {
    now:()=> (since??now())-excluded,
    paused:()=>since!==undefined,
    pause(){since??=now()},
    resume(){
      if(since!==undefined)excluded+=now()-since
      since=undefined
    },
  }
}
export type ActiveClock=ReturnType<typeof activeClock>

// Include discarded taps in the quiet interval: a rapid burst must not bleed into the next trial.
export function inputGuard(){
  let last=-Infinity
  return (at:number,onset:number)=>{
    const quiet=at-last>=140
    last=Math.max(at,last)
    return quiet && at-onset>=100
  }
}
