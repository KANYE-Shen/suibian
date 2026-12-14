import {useState} from 'react'
import {ChartNoAxesCombined, ChevronDown, Printer} from 'lucide-react'
import {goals, ids, meta, no, stages, tasks} from './bank.ts'
import {complete, dateRange, dateText, type Session, type Study} from './study.ts'
import {activities, comparison, consistent, dimensions, format, headline, means, num, practiceTips, priorResult, reading, recommendation, resultBars, unit, values} from './report.ts'
import {Artwork, Export, Heading, Next, type Navigate} from './ui.tsx'

function Breakdown({sessions,i}:{sessions:Session[];i:number}){
  const last=sessions.at(-1)!
  const previous=priorResult(sessions,i)
  return <div className="breakdown" aria-label={last.form+' '+dimensions[i].name}>
    {resultBars(last,i).map(({label,correct,wrong,timeout,errorLabel,total},j)=>{
      const delta=previous?correct-previous.rows[j].correct:0
      return <div className="result-row" key={label}>
        <div className="bar-label">
          <span>{label}</span><strong>{num(100*correct/total)}%</strong>
          {previous&&<span className={delta>0?'positive':delta<0?'negative':'small'}>
            较 {previous.form} {delta===0?'持平':(delta>0?'多':'少')+'对 '+Math.abs(delta)+' 题'}
          </span>}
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
function Metric({sessions,i}:{sessions:Session[];i:number}){
  const dim=dimensions[i]
  const [expanded,toggle]=useState(false)
  const inputs=sessions.map(s=>values(s,dim.id))
  const columns=sessions.flatMap((s,j)=>{
    const cols=[{label:s.form+' '+stages[s.form],data:inputs[j],mean:false,session:s}]
    if ((j===1 || j===3) && !s.changed && !sessions[j-1].changed && consistent(dim.id,[sessions[j-1],s])) cols.push({
      label:j===1?'训练前均值':'训练后均值',data:means(inputs[j-1],inputs[j]),mean:true,session:s,
    })
    return cols
  })
  return <section className="metric">
    <h3><span className="code">{no(i)}</span>{dim.name}<small>{dim.id==='sart' && sessions.some(s=>s.results.sart!.version!=='1.3')?'数字反应':tasks[dim.id].title}</small></h3>
    {dim.id==='sart' && sessions.some(s=>s.results.sart!.version!=='1.3') &&
      <p className="small">{sessions.map(s=>s.form+'：'+(s.results.sart!.version==='1.3'?'含 3 不按':'仅单独的 3 不按')).join('　')}</p>}
    <Breakdown sessions={sessions} i={i}/>
    <div className="insight">
      <p>{comparison(sessions,i)}</p>
      <button className="subtle" onClick={()=>toggle(!expanded)} aria-expanded={expanded} aria-controls={'detail-'+i}>
        {expanded?'收起明细':'数据明细'}<ChevronDown/></button>
    </div>
    <div id={'detail-'+i} className={expanded?'details':'details extra'}>
    <div className="tablebox">
      <table><thead><tr><th>指标</th>{columns.map(c=><th className={c.mean?'mean':''} key={c.label}>{c.label}</th>)}</tr></thead>
        <tbody>{dim.fields.map(field=>
          <tr key={field[0]}>
            <th>{field[1]}</th>{columns.map(c=><td className={c.mean?'mean':''} key={c.label}>{format(c.data[field[0]],unit(c.session,dim.id,field))}</td>)}</tr>)}</tbody>
      </table>
    </div>
    {dim.id==='reading' && sessions.map(s=><div className="probes" key={s.form}>
      <b>{s.form}</b>{reading(s).probes.map((v,j)=><span key={j}>第 {j+2} 段后：{v}</span>)}</div>)}
    <p className="small">{dim.explain}</p>
    </div>
  </section>
}
function SelfReport({sessions}:{sessions:Session[]}){
  return <section className="metric">
    <h2>当时的感受</h2>
    <p>保留各次自评原文，不计入正确率。</p>
    {sessions.map(s=><details key={s.form}><summary>{s.form} {stages[s.form]}　{dateText(s.start,true)}　{s.energy}</summary>
      <dl className="self">
        <div><dt>目标</dt><dd>{goals[s.goal]}</dd></div>
        {s.week.map((v,i)=><div key={i}><dt>{meta.self_report.items[i]}</dt><dd>{v}</dd></div>)}
        <div><dt>设备</dt><dd>{s.form==='A'?'初测':s.changed?'有变动':'与初测相同'}</dd></div>
        <div><dt>结束确认</dt><dd>{s.post.join('、')}</dd></div>
        {s.issues.map((q,i)=><div key={i}><dt>{tasks[q.id].title} · {dateText(q.at,true)}</dt><dd>{q.reason}，已重测</dd></div>)}
      </dl>
    </details>)}
  </section>
}

export function Report({study,go,admin}:{study:Study;go:Navigate;admin:boolean}){
  const history=complete(study)
  const [index,select]=useState(history.length-1)
  const sessions=admin?history.slice(index,index+1):history
  const n=sessions.length
  const last=sessions.at(-1)
  if (!last) return <main className="wrap centered empty">
    <ChartNoAxesCombined size={52}/><h1>个人报告</h1>
    <p>完成首次评估后，这里会显示七个方面的个人记录。</p>
    <Next onClick={()=>go('home')}>{study.series.length?'继续评估':'开始初测'}</Next>
  </main>
  const goal=study.plan?.goal??last.goal
  const confirm=n===1||n===3
  const idx=dimensions.findIndex(dim=>dim.id===ids[goal])
  const focus=dimensions.findIndex(dim=>dim.id===ids[last.goal])
  const keep=focus===0?1:0
  return <main className="wrap report">
    <div className="intro">
      <div className="titleline"><Heading>个人报告</Heading>
        {admin?<select aria-label="测试记录" value={index} onChange={ev=>select(Number(ev.target.value))}>
          {history.map((s,i)=><option key={i} value={i}>第 {i+1} 次初测 · {dateText(s.completed!,true)}</option>).reverse()}
        </select>:<span className="stage">{['初测记录','训练前对照','初步观察','复测对照'][n-1]}</span>}</div>
      <div className="tools"><button className="secondary" onClick={()=>window.print()}><Printer/>打印</button><Export study={study}/></div>
    </div>
    <section className="summary">
      <Artwork id={goal} key={goal}/>
      {admin ? <><div><h2>第 {index+1} 次初测</h2><p>{goals[goal]} · {dateText(last.completed!,true)}</p></div>
        <Next onClick={()=>go('home')}>再测一次</Next></>:<>
      <div><h2>{n===1?'今天的结果已记下。':n===2?'这轮可以试试'+activities[goal]:n===3?'先看看这次复测的变化':'两次复测已完成'}</h2>
      <p>{n<3?recommendation(sessions,goal):comparison(sessions,idx)}</p>
      <p>{n===1?'请在一到三天后用同一台电脑再测一次，到时可以看到两次记录。':n===2?practiceTips[goal]:n===3?'请在一到三天后再测一次，确认变化。':'熟悉题型也可能影响表现，前后差异不能单独证明训练效果。'}</p>
      {confirm && <p className="small">建议再测：{dateRange(last.completed!)}</p>}</div>
      {n!==4 && <Next onClick={()=>go(confirm?'home':'train')}>{confirm?'评估安排':'选择训练'}</Next>}
      </>}
    </section>
    <div className="highlights">
      <p><b>本次重点：{goals[last.goal]}</b>{tasks[ids[last.goal]].title}：{headline(last,focus)}</p>
      <p><b>本次表现</b>{headline(last,keep)}</p>
    </div>
    <div className="report-main">
      <aside>
        <h2>评估记录</h2>
        {sessions.map(s=><div key={s.form} className="logitem">
          <b>{s.form} {stages[s.form]}</b><span>{dateText(s.completed!,true)}</span></div>)}
      </aside>
      <div className="metrics">
        {dimensions.map((d,i)=><Metric key={d.name} i={i} sessions={sessions}/>)}
        <SelfReport sessions={sessions}/>
      </div>
    </div>
  </main>
}
