import {useState} from 'react'
import {ChartNoAxesCombined, ChevronDown, Dices, Printer, RotateCcw, Sparkles} from 'lucide-react'
import {connectInvitation,onDemoSite} from './reportAccess.ts'
import type {useReports} from './useReports.ts'
import {goals, meta, no, tasks} from './bank.ts'
import {complete, dateText, type Session, type Study} from './study.ts'
import {dimensions, format, headline, num, reading, resultBars, unit, values} from './report.ts'
import {Export, Modal, Next, type Navigate} from './ui.tsx'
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
          {timeout>0&&<span><i className="late-part"/>超时 {timeout}</span>}
        </div>
      </div>
    })}
  </div>
}
function Metric({last,i}:{last:Session;i:number}){
  const dim=dimensions[i]
  const [expanded,toggle]=useState(false)
  const metrics=values(last,dim.id)
  const selfPaced=last.results[dim.id]!.selfPaced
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
        <tbody>{dim.fields.filter(([key])=>!selfPaced||!key.endsWith('Timeout')).map(field=>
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

function ConnectAI(){
  const [open,show]=useState(false)
  const [invalid,fail]=useState(false)
  return <>
    <button className="secondary connect-ai" aria-label="连接 AI" title="连接 AI 内测"
      onClick={()=>{fail(false);show(true)}}><Sparkles aria-hidden/>连接 AI</button>
    {open&&<Modal title="连接 AI 内测" close={()=>show(false)}>
      <p>连接后，点「随机生成」会把本次模拟作答交给 GPT 分析，消耗一次内测额度。已保存的报告保持不变。</p>
      <form className="access-form" autoComplete="off" onSubmit={async event=>{
        event.preventDefault()
        const link=String(new FormData(event.currentTarget).get('invite')??'').trim()
        if(!await connectInvitation(link))fail(true)
      }}>
        <label>完整内测邀请链接<input type="password" name="invite" autoComplete="off" required maxLength={300}
          onInput={()=>fail(false)} aria-invalid={invalid}/></label>
        {invalid&&<p className="error" role="alert">链接不完整或已过期，请核对原内测邀请。</p>}
        <div className="actions"><button type="button" className="subtle" onClick={()=>show(false)}>取消</button>
          <button type="submit" className="primary">使用邀请</button></div>
      </form>
    </Modal>}
  </>
}

type ReportProps={
  study:Study;reports:ReturnType<typeof useReports>;go:Navigate;train:(goal:number,index:number)=>void;initialIndex?:number
  admin:boolean;guest:boolean;switchGuest:(guest:boolean)=>void;unlock?:React.ReactNode
}
export function Report({study,reports,go,train,initialIndex,admin,guest,switchGuest,unlock}:ReportProps){
  const guests=study.guests?.filter(x=>x.completed)??[]
  const history=guest?guests:complete(study)
  const [picked,select]=useState(initialIndex)
  const index=picked??history.length-1
  const archive=admin&&(!guest||picked===-1)?study.simulation:undefined
  const simulated=index===-1&&!!archive
  const last=simulated?archive:history[index]
  const cost=reports.access==='class'?'AI · 1 次':reports.access==='local'?'调用 AI':'本地'
  const connected=reports.access==='class'||reports.access==='local'
  const connect=admin&&!connected&&onDemoSite()&&<ConnectAI/>
  const simulate=admin&&<button className="secondary simulate" aria-label="随机生成"
    disabled={reports.simulating} title={'随机换一位虚构人物，模拟六项作答，只替换上次模拟。'+(connected?'将虚构背景和作答交给 GPT 分析，使用一次模型额度。':'用内测邀请打开网页可启用 AI。')}
    onClick={()=>{
      reports.simulate()
      select(-1)
      window.scrollTo(0,0)
    }}>
    <Dices aria-hidden/>随机生成<small>{cost}</small>
  </button>
  const tabs=guests.length>0&&<div className="switcher report-switch" role="group" aria-label="报告归属">
    <button aria-pressed={!guest} onClick={()=>switchGuest(false)}>我的报告</button>
    <button aria-pressed={guest} onClick={()=>switchGuest(true)}>访客报告 · {guests.length}</button>
  </div>
  if(!last)return <main className="wrap centered empty">
    <ChartNoAxesCombined size={52}/><h1>个人报告</h1>
    {tabs}
    <p>{admin?(connected?'随机抽取一位虚构人物，GPT 会结合这位人物的日常困扰和六项作答给出建议。':'可模拟不同人物的六项作答。用内测邀请连接 GPT，就能看结合人物背景的分析。'):'完成六项评估后，这里会显示你的专注画像和推荐训练。'}</p>
    {admin&&<div className="tools">{simulate}{connect}</div>}
    <Next onClick={()=>go('home')}>{study.series.length?'继续评估':'开始初测'}</Next>
  </main>
  const exported=simulated?{series:[],logs:[],simulation:last}:guest?{series:[last],logs:[]}:{series:study.series,logs:study.logs,plan:study.plan}
  const label=last.ticket?participant(last.ticket):''
  return <main className="wrap report">
    <header className="report-tools">
      <div className="report-title">
        <h1>{simulated?'模拟报告':guest?'访客报告':'个人报告'}</h1>
        {history.length+Number(!!archive)>1?<select aria-label="测试记录" value={index} onChange={ev=>select(Number(ev.target.value))}>
          {history.map((s,i)=><option key={i} value={i}>{s.ticket?participant(s.ticket)+' · ':''}第 {i+1} 次评估 · {dateText(s.completed!,true)}</option>).reverse()}
          {archive&&<option value={-1}>上次模拟 · {dateText(archive.completed!,true)}</option>}
        </select>:<span>{label&&label+' · '}{dateText(last.completed!,true)}</span>}
      </div>
      {tabs}
      <div className="tools">
        {simulate}
        {connect}
        {admin?<button className="secondary" aria-label="再测一次" title="再测一次" onClick={()=>go('home')}><RotateCcw/>再测一次</button>:!guest&&unlock}
        <button className="secondary" aria-label="打印" title="打印" onClick={()=>window.print()}><Printer/>打印</button><Export study={exported}/>
      </div>
    </header>
    <Portrait key={last.start+'-'+index} session={last} busy={reports.busy(last)}
      analyze={reports.analyze} train={goal=>train(goal,index)}>
      <section className="metrics">
        {dimensions.map((d,i)=><Metric key={last.start+d.name} last={last} i={i}/>)}
        <SelfReport session={last}/>
      </section>
    </Portrait>
  </main>
}
