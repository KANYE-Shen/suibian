import {useState} from 'react'
import {ChartNoAxesCombined, Check, ChevronDown, Printer, Dices, History, UserRound} from 'lucide-react'
import {simulateSession} from './simulation.ts'
import type {AiReport} from './ai.ts'
import {goals, ids, meta, no, tasks} from './bank.ts'
import {complete, dateText, type Session, type Study} from './study.ts'
import {activities, dimensions, format, headline, num, practiceTips, reading, resultBars, unit, values} from './report.ts'
import {Artwork, Export, Heading, Next, type Navigate} from './ui.tsx'
import {MistakeList} from './Feedback.tsx'
import {participant} from './account.ts'
import {Portrait} from './Portrait.tsx'

function Breakdown({last,i}:{last:Session;i:number}){
  return <div className="breakdown" aria-label={dimensions[i].name}>
    {resultBars(last,i).map(({label,correct,wrong,timeout,errorLabel,total})=>{
      return <div className="result-row" key={label}>
        <div className="bar-label">
          <span>{label}</span><strong>{num(100*correct/total)}%</strong>
        </div>
        <div className="bar-track" aria-hidden>
          <span className="right-part" style={{flexGrow:correct}}/>
          <span className="wrong-part" style={{flexGrow:wrong}}/>
          <span className="late-part" style={{flexGrow:timeout}}/>
        </div>
        <div className="bar-counts">
          <span><i className="right-part"/>答对 {correct}</span>
          <span><i className="wrong-part"/>{errorLabel} {wrong}</span>
          {i>=2&&i<=5&&<span><i className="late-part"/>超时 {timeout}</span>}
        </div>
      </div>
    })}
  </div>
}
function Metric({last,i}:{last:Session;i:number}){
  const dim=dimensions[i]
  const [expanded,toggle]=useState(false)
  const metrics=values(last,dim.id)
  const oldDigits=dim.id==='sart' && last.results.sart!.version!=='1.3'
  return <section className="metric">
    <h3><span className="code">{no(i)}</span>{dim.name}<small>{oldDigits?'仅单独的 3 不按':tasks[dim.id].title}</small></h3>
    <Breakdown last={last} i={i}/>
    <div className="insight">
      <p>{headline(last,i)}</p>
      <button className="subtle" onClick={()=>toggle(!expanded)} aria-expanded={expanded} aria-controls={'detail-'+i}>
        {expanded?'收起明细':'数据明细'}<ChevronDown/></button>
    </div>
    <div id={'detail-'+i} className={expanded?'details':'details extra'}>
    <div className="tablebox">
      <table><thead><tr><th>指标</th><th>本次结果</th></tr></thead>
        <tbody>{dim.fields.map(field=>
          <tr key={field[0]}><th>{field[1]}</th><td>{format(metrics[field[0]],unit(last,dim.id,field))}</td></tr>)}</tbody>
      </table>
    </div>
    {dim.id==='reading' && <div className="probes">
      {reading(last).probes.map((v,j)=><span key={j}>第 {j+2} 段后：{v}</span>)}</div>}
    <p className="small">{dim.explain}</p>
    <MistakeList attempt={last.results[dim.id]!} form={last.form}
      filter={dim.id==='sart'?(dim.main==='omission'?'press':'hold'):undefined}/>
    </div>
  </section>
}
function SelfReport({session:s}:{session:Session}){
  return <section className="metric">
    <h2>当时的感受</h2>
    <details><summary>开始前　{dateText(s.start,true)}　{s.energy}</summary>
      <dl className="self">
        <div><dt>目标</dt><dd>{goals[s.goal]}</dd></div>
        {s.week.map((v,i)=><div key={i}><dt>{meta.self_report.items[i]}</dt><dd>{v}</dd></div>)}
        <div><dt>设备</dt><dd>{s.form==='A'?'初测':s.changed?'有变动':'与初测相同'}</dd></div>
        {s.post.length>0&&<div><dt>结束确认</dt><dd>{s.post.join('、')}</dd></div>}
        {s.issues.map((q,i)=><div key={i}><dt>{tasks[q.id].title} · {dateText(q.at,true)}</dt><dd>{q.reason}，已重测</dd></div>)}
      </dl>
    </details>
  </section>
}

type ReportProps={study:Study;save:(s:Study)=>void;go:Navigate;admin:boolean;guest:boolean;switchGuest:(guest:boolean)=>void;unlock?:React.ReactNode}
export function Report({study,save,go,admin,guest,switchGuest,unlock}:ReportProps){
  const guests=study.guests?.filter(x=>x.completed)??[]
  const history=guest?guests:complete(study)
  const [picked,select]=useState<number>()
  const index=picked??history.length-1
  const [mode,setMode]=useState<'real'|'saved'|'new'>('real')
  const [analyzing,setAnalyzing]=useState(false)
  const simulated=admin&&mode!=='real'&&!!study.simulation
  const last=simulated?study.simulation:history[index]
  const simulate=admin&&<button className="secondary simulate" disabled={analyzing}
    title={document.documentElement.dataset.ai==='available'?'模拟一次作答并调用 OpenAI，会使用 API 额度':'模拟一次完整作答'}
    onClick={()=>{
    save({...study,simulation:simulateSession()})
    setMode('new')
    window.scrollTo(0,0)
  }}><Dices/>随机生成</button>
  const restore=admin&&study.simulation&&<button className="subtle" onClick={()=>setMode(simulated?'real':'saved')}>
    {simulated?<><UserRound/>返回真实报告</>:<><History/>上次模拟</>}
  </button>
  const tabs=!simulated&&guests.length>0&&<div className="switcher report-switch" role="group" aria-label="报告归属">
    <button aria-pressed={!guest} onClick={()=>{select(undefined);switchGuest(false)}}>我的报告</button>
    <button aria-pressed={guest} onClick={()=>{select(undefined);switchGuest(true)}}>访客报告 · {guests.length}</button>
  </div>
  if (!last) return <main className="wrap centered empty">
    <ChartNoAxesCombined size={52}/><h1>个人报告</h1>
    {tabs}
    <p>完成六项评估后，这里会显示专注画像和分项记录。</p>
    {admin&&<div className="tools">{simulate}{restore}</div>}
    <Next onClick={()=>go('home')}>{study.series.length?'继续评估':'开始初测'}</Next>
  </main>
  const goal=last.goal
  const focus=dimensions.findIndex(dim=>dim.id===ids[last.goal])
  const keep=focus===0?1:0
  const exported=simulated?{series:[],logs:[],simulation:last}:guest?{series:[last],logs:[]}:{series:study.series,logs:study.logs,plan:study.plan}
  function saveReport(aiReport:AiReport){
    if(simulated)save({...study,simulation:{...last!,aiReport}})
    else{
      const field=guest?'guests':'series'
      save({...study,[field]:study[field]!.map(s=>s===last?{...s,aiReport}:s)})
    }
  }
  return <main className="wrap report">
    <div className="intro">
      <div className="titleline"><Heading>{simulated?'模拟报告':guest?'访客报告':'个人报告'}</Heading>
        {simulated?<span className="stage">管理员样本</span>:(admin||history.length>1)?<select aria-label="测试记录" value={index} onChange={ev=>select(Number(ev.target.value))}>
          {history.map((s,i)=><option key={i} value={i}>{s.ticket?participant(s.ticket)+' · ':''}第 {i+1} 次评估 · {dateText(s.completed!,true)}</option>).reverse()}
        </select>:<span className="stage">{last.ticket?participant(last.ticket):'基线评估'}</span>}</div>
      <div className="tools">{simulate}{!simulated&&unlock}<button className="secondary" onClick={()=>window.print()}><Printer/>打印</button><Export study={exported}/></div>
    </div>
    {tabs}
    <section className="summary">
      <Artwork id={goal} key={goal}/>
      <div><h2>{simulated?'随机作答 · 六项已生成':admin?'第 '+(index+1)+' 次初测':(last.ticket?participant(last.ticket)+' · ':'')+'六项评估已完成'}</h2>
        <p>{goals[goal]} · {dateText(last.completed!,true)}</p>
        {!admin&&<p>按你的目标推荐：{activities[goal]}。{practiceTips[goal]}</p>}</div>
      {admin?<div className="sample-tools">{restore}{!simulated&&<Next onClick={()=>go('home')}>再测一次</Next>}</div>:guest?<Next onClick={()=>go('home')}>返回首页</Next>:<Next onClick={()=>go('train')}>日常训练</Next>}
    </section>
    <Portrait key={mode+'-'+last.start+'-'+index} session={last} auto={simulated&&mode==='new'}
      save={saveReport} pending={analyzing} setPending={setAnalyzing}/>
    <div className="highlights">
      <p><b>本次重点：{goals[last.goal]}</b>{tasks[ids[last.goal]].title}：{headline(last,focus)}</p>
      <p><b>本次表现</b>{headline(last,keep)}</p>
    </div>
    <div className="report-main">
      <aside>
        <h2>评估记录</h2>
        {ids.map(id=><div key={id} className="logitem">
          <Check className="positive" size={18} aria-hidden/><span>{id==='sart'&&last.results.sart!.version!=='1.3'?'数字反应':tasks[id].title}</span></div>)}
      </aside>
      <div className="metrics">
        {dimensions.map((d,i)=><Metric key={last.start+d.name} i={i} last={last}/>)}
        <SelfReport session={last}/>
      </div>
    </div>
  </main>
}
