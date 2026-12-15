import {Crosshair, Keyboard, BookOpen, PanelsTopLeft} from 'lucide-react'
import {profile} from './profile.ts'
import type {Session} from './study.ts'

const percent=(rate:number)=>Math.round(rate*100)+'%'
function point(i:number,d:number){
  const angle=i*Math.PI/3
  return [190+d*Math.sin(angle),146-d*Math.cos(angle)]
}
export function Portrait({session}:{session:Session}){
  const {axes,hits,total,accuracy,keyMs,readingMs,losses,tags,practice}=profile(session)
  const radius=94
  const polygon=(size?:number)=>axes.map((axis,i)=>point(i,radius*(size??axis.rate)).join(',')).join(' ')
  return <section className="portrait" aria-label="六维专注画像">
    <svg className="radar" viewBox="0 0 380 292" role="img"
      aria-label={axes.map(a=>a.label+'正确率 '+percent(a.rate)).join('，')}>
      {[1,.8,.6,.4,.2].map(k=><polygon key={k} points={polygon(k)} className="radar-ring"/>)}
      {axes.map((a,i)=>{
        const [x,y]=point(i,radius)
        return <line key={a.id} x1="190" y1="146" x2={x} y2={y}/>
      })}
      <polygon points={polygon()} className="radar-data"/>
      {axes.map((a,i)=>{
        const [x,y]=point(i,radius*a.rate)
        const side=i%3!==0
        const [tx,ty]=point(i,side?155:120)
        return <g key={a.id}>
          <circle cx={x} cy={y} r={4.5}/>
          <text x={tx} y={ty-3}>{a.label}</text>
          <text x={tx} y={ty+15} className="rate">{percent(a.rate)}</text>
        </g>
      })}
    </svg>
    <div className="portrait-stats">
      <div className="titleline"><h2>本次专注画像</h2>
        {tags.map(tag=><span className="tag" key={tag}>{tag}</span>)}
      </div>
      <dl>
        <div><dt><Crosshair/>正确率</dt><dd>{percent(accuracy)} <small>{hits} / {total}</small></dd></div>
        <div><dt><Keyboard/>按键反应中位数</dt><dd>{keyMs===null?'—':Math.round(keyMs)+' 毫秒'}</dd></div>
        <div><dt><BookOpen/>阅读答题中位数</dt><dd>{readingMs===null?'—':(readingMs/1000).toFixed(1)+' 秒'}</dd></div>
        <div><dt><PanelsTopLeft/>{session.focusLosses?'页面失焦':'切出中断'}</dt><dd>{losses} 次</dd></div>
      </dl>
      {practice&&<p>{practice.label}答对了 {practice.hits} / {practice.total} 题，下次可以重点练习。</p>}
    </div>
  </section>
}
