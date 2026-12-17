import {useLayoutEffect, useRef, useState} from 'react'
import {SweepTimer} from './SweepTimer.tsx'

const circle=Math.PI*2
const side=420
const rays=24
// Fit whole breaths to the chosen round. Ease into each change of direction.
export function breathAt(ms:number,seconds:number){
  const period=seconds*1000/Math.max(1,Math.round(seconds/10))
  const at=ms%period/period
  const inhale=at<.4
  const phase=inhale?at/.4:(1-at)/.6
  return {inhale,open:(1-Math.cos(phase*Math.PI))/2}
}

function draw(ctx:CanvasRenderingContext2D,ms:number,seconds:number,reduced:boolean){
  const {open,inhale}=breathAt(ms,seconds)
  const t=reduced?0:ms/1000
  const amount=reduced ? .5 : open
  const radius=70+60*amount+1.4*Math.sin(t*13)
  ctx.clearRect(-side/2,-side/2,side,side)

  // Fine ripples share the dominant pulse but have different phases.
  function ripple(base:number,phase:number,amplitude:number){
    ctx.beginPath()
    for(let i=0;i<=160;i++){
      const a=circle*i/160
      const wave=Math.sin(a*6+t*1.35+phase)+.38*Math.sin(a*11-t*3.7+phase)+.24*Math.sin(a*19+t*8)
      const r=base+amplitude*wave
      ctx.lineTo(r*Math.cos(a),r*Math.sin(a))
    }
    ctx.closePath()
  }
  const body=ctx.createRadialGradient(-radius*.18,-radius*.26,0,0,0,radius*1.12)
  body.addColorStop(0,'#effffa')
  body.addColorStop(.48,'#b5eee6')
  body.addColorStop(.82,'#62d2ca')
  body.addColorStop(1,'#409dc2')
  ctx.save()
  ctx.shadowColor='#1379774d'
  ctx.shadowBlur=26
  ctx.shadowOffsetY=6
  ripple(radius,0,2)
  ctx.fillStyle=body
  ctx.fill()
  ctx.restore()
  for(let i=0;i<14;i++){
    ripple(radius*(.8+i*.027),i*.28,2+i*.54)
    ctx.lineWidth=i%4===0?1.8:1
    ctx.strokeStyle=i<7?'#f2fffd85':i%2?'#21969759':'#517cc459'
    ctx.stroke()
  }
  if(reduced)return
  // Each ray keeps its angle through the turn; reverse the flow, not the field.
  const speed=inhale?4:6
  const travel=amount*speed
  for(let i=0;i<rays*2;i++){
    const a=i*circle/rays+Math.floor(i/rays)*Math.PI/rays
    const d=(1-travel%1+i*.381966)%1
    const r=radius*.9+(199-radius*.9)*d
    const weight=Math.sin(d*Math.PI)
    ctx.save()
    ctx.rotate(a+.04*Math.sin(t*.85+i))
    ctx.globalAlpha=weight*.9
    ctx.lineCap='round'
    ctx.lineWidth=1.5
    ctx.strokeStyle=i%3?'#159e9855':'#527ad466'
    ctx.beginPath()
    ctx.moveTo(r,0)
    ctx.lineTo(r+(inhale?1:-1)*weight*13,0)
    ctx.stroke()
    ctx.fillStyle=i%3?'#148f8b':'#5274bf'
    ctx.beginPath()
    ctx.arc(r,0,1.6+weight*(i%4===0?1.8:.85),0,circle)
    ctx.fill()
    ctx.restore()
  }
}

export function Breath({seconds}:{seconds:number}){
  const canvas=useRef<HTMLCanvasElement>(null)
  const [phase,show]=useState(true)
  const [left,tick]=useState(seconds)
  useLayoutEffect(()=>{
    const el=canvas.current!
    const ratio=Math.min(2,window.devicePixelRatio)
    el.width=el.height=side*ratio
    const ctx=el.getContext('2d')!
    ctx.scale(ratio,ratio)
    ctx.translate(side/2,side/2)
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)')
    const start=performance.now()
    let handle=0,wasReduced=false,previous=true,remaining=seconds
    function paint(){
      const ms=performance.now()-start
      if(ms>=seconds*1000)return
      const {inhale}=breathAt(ms,seconds)
      const next=seconds-Math.floor(ms/1000)
      if(inhale!==previous){previous=inhale;show(inhale)}
      if(next!==remaining){remaining=next;tick(next)}
      if(!reduced.matches || !wasReduced)draw(ctx,ms,seconds,reduced.matches)
      wasReduced=reduced.matches
      handle=requestAnimationFrame(paint)
    }
    paint()
    return ()=>cancelAnimationFrame(handle)
  },[seconds])
  return <>
    <div className="breath">
      <canvas ref={canvas} aria-hidden/>
      <strong role="status">{phase?'吸气':'呼气'}</strong>
    </div>
    <div className="breath-clock"><SweepTimer duration={seconds*1000}/>本轮剩余 {left} 秒</div>
  </>
}
