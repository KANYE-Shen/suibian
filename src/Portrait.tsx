import {Crosshair, Keyboard, BookOpen, PanelsTopLeft, Compass, AudioLines, Focus, Shuffle, Hexagon, Layers, CircleHelp} from 'lucide-react'
import {profile} from './profile.ts'
import type {Session} from './study.ts'

const percent=(rate:number)=>Math.round(rate*100)+'%'
function point(i:number,d:number){
  const angle=i*Math.PI/3
  return [190+d*Math.sin(angle),146-d*Math.cos(angle)]
}
export function Portrait({session}:{session:Session}){
  const {axes,hits,total,accuracy,keyMs,readingMs,losses,style,practice,context}=profile(session)
  const Symbol={cruise:AudioLines,select:Focus,adapt:Shuffle,even:Hexagon,mixed:Layers,pending:CircleHelp}[style.id]
  const complete=axes.every(a=>a.score!==null)
  const radius=94
  const polygon=(size?:number)=>axes.map((axis,i)=>point(i,radius*(size??(axis.score??0)/100)).join(',')).join(' ')
  return <><section className="portrait" aria-label="六维专注画像">
    <svg className="radar" viewBox="0 0 380 292" role="img"
      aria-label={axes.map(a=>a.label+' '+(a.score??'暂无指数')).join('，')}>
      {[1,.8,.6,.4,.2].map(k=><polygon key={k} points={polygon(k)} className="radar-ring"/>)}
      {axes.map((a,i)=>{
        const [x,y]=point(i,radius)
        return <line key={a.label} x1="190" y1="146" x2={x} y2={y}/>
      })}
      {complete?<polygon points={polygon()} className="radar-data"/>:axes.map((axis,i)=>{
        const next=axes[(i+1)%6]
        if(axis.score===null||next.score===null)return null
        return <polyline key={axis.label} className="radar-part"
          points={[point(i,radius*axis.score/100),point(i+1,radius*next.score/100)].map(v=>v.join(',')).join(' ')}/>
      })}
      {axes.map((a,i)=>{
        const [x,y]=point(i,radius*(a.score??0)/100)
        const side=i%3!==0
        const [tx,ty]=point(i,side?155:120)
        return <g key={a.label}>
          {a.score!==null&&<circle cx={x} cy={y} r={4.5}/>}
          <text x={tx} y={ty-3}>{a.label}</text>
          <text x={tx} y={ty+15} className="rate">{a.score??'—'}</text>
        </g>
      })}
    </svg>
    <div className="portrait-stats">
      <div className="titleline"><h2>本次专注画像</h2>
        <span className="tag">六维指数 · 0–100</span>
      </div>
      <dl>
        <div><dt><Crosshair/>正确率</dt><dd>{percent(accuracy)} <small>{hits} / {total}</small></dd></div>
        <div><dt><Keyboard/>按键反应中位数</dt><dd>{keyMs===null?'—':Math.round(keyMs)+' 毫秒'}</dd></div>
        <div><dt><BookOpen/>阅读答题中位数</dt><dd>{readingMs===null?'—':(readingMs/1000).toFixed(1)+' 秒'}</dd></div>
        <div><dt><PanelsTopLeft/>{session.focusLosses?'页面失焦':'切出中断'}</dt><dd>{losses} 次</dd></div>
      </dl>
      <p className="context-line">{context}</p>
    </div>
  </section>
  <section className="style-card" aria-label="本次专注风格" data-style={style.id}>
    <div className="style-symbol"><Symbol aria-hidden/></div>
    <div>
      <div className="titleline"><h2>{style.name}</h2><span className="small">本次专注风格 · 试算</span></div>
      {style.trait&&<p className="trait">{style.trait}</p>}
      <p>{style.evidence}</p>
      {practice&&<p className="tip"><Compass aria-hidden/><span><b>练习建议 · {practice.label}</b>　{practice.tip}</span></p>}
    </div>
    <details key={session.start} className="axis-explainer">
      <summary>六维指数怎么算？</summary>
      <p className="small">指数来自本次答题和用时。权重仍在验证中，分数不代表人群排名。失焦只作情境提示。数据不足的维度显示为「—」。</p>
      <dl>{axes.map(a=><div key={a.label}>
        <dt>{a.label}　{a.score??'—'}</dt><dd>{a.detail}</dd>
      </div>)}</dl>
    </details>
  </section></>
}
