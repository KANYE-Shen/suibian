import { useLayoutEffect, useRef } from 'react'

// This is a display only. The task clock still owns key acceptance and advancement.
export function SweepTimer({duration,visible,until}:{duration:number;visible?:number;until?:number}){
  const dial=useRef<HTMLSpanElement>(null)
  useLayoutEffect(()=>{
    const node=dial.current!
    const start=performance.now()
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)')
    let handle=0
    function draw(){
      const ms=until===undefined?performance.now()-start:duration-(until-Date.now())
      const elapsed=Math.min(1,Math.max(0,ms/duration))
      const progress=reduced.matches?Math.floor(4*elapsed)/4:elapsed
      node.style.setProperty('--sweep',progress+'turn')
      if(elapsed<1)handle=requestAnimationFrame(draw)
    }
    draw()
    return ()=>cancelAnimationFrame(handle)
  },[duration,until])
  return <span ref={dial} className="sweep-timer" aria-hidden="true">
    {visible!==undefined && <i style={{transform:'rotate('+visible/duration+'turn)'}}/>}
  </span>
}
