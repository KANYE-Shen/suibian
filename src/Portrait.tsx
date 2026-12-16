import {useContext,useEffect,useState} from 'react'
import {Crosshair, Keyboard, BookOpen, PanelsTopLeft, Sparkles, RotateCcw, Coffee, BookOpenText, BriefcaseBusiness, Play, ChevronDown, ListChecks, Target} from 'lucide-react'
import {conditions,personById,reportInput,summarize,validReport,type Row} from './ai.ts'
import {goals,ids,tasks,type Task} from './bank.ts'
import {profile} from './profile.ts'
import {contextualAdvice,localAdvice,ruleReport} from './reportRules.ts'
import {ReportAccess} from './reportAccess.ts'
import {canAnalyze,type Analyze} from './useReports.ts'
import {coaching,coachingText,coachingScenes,trainingCard,goalProgress} from './coaching.ts'
import type {Session} from './study.ts'

const percent=(rate:number)=>Math.round(rate*100)+'%'
const icons={life:Coffee,study:BookOpenText,work:BriefcaseBusiness}
function point(i:number,d:number){
  const angle=i*Math.PI/3
  return [190+d*Math.sin(angle),146-d*Math.cos(angle)]
}
const keys:Record<string,string>={left:'左',right:'右',press:'空格',hold:'停手'}
function rowAnswer(row:Row){
  if(row.answer)return keys[row.answer]??row.answer
  return row.expected==='hold'?'停手':row.expected?'超时':'只看'
}
function TrialRows({rows}:{rows:Row[]}){
  const [task,pick]=useState<Task>('sart')
  return <details className="trial-rows">
    <summary>逐题作答记录</summary>
    <select value={task} aria-label="查看任务" onChange={e=>pick(e.target.value as Task)}>
      {ids.map(id=><option key={id} value={id}>{tasks[id].title}</option>)}
    </select>
    <div className="trial-scroll"><table><thead>
      <tr><th>题号</th><th>条件</th><th>答案</th><th>作答</th><th>结果</th><th>毫秒</th></tr>
    </thead><tbody>{rows.filter(r=>r.task===task).map(r=><tr key={r.n}>
      <td>{r.n}</td><td>{conditions[r.condition]}</td>
      <td>{r.expected?keys[r.expected]??r.expected:'—'}</td><td>{rowAnswer(r)}</td>
      <td className={r.correct===null?'':r.correct?'positive':'error'}>{r.correct===null?'不计分':r.correct?'正确':'错误'}</td>
      <td>{r.ms===null?'—':Math.round(r.ms)}</td>
    </tr>)}</tbody></table></div>
  </details>
}

const errors:Record<string,string>={
  auth:'OpenAI 未通过身份验证，请在本机服务中更新密钥。',
  quota:'OpenAI 项目额度不足，请检查账单或用量限制。',
  model:'当前项目无法使用所选模型，请检查服务端的模型设置。',
  busy:'请求较多，请稍后重试。',
  timeout:'请求超时，请检查网络后重试。',
  format:'模型结果未通过格式或数据检查，可以重新生成。',
  incomplete:'模型未返回完整报告，可以重新生成。',
  expired:'内测邀请已失效，可以继续查看本地结果。',
  exhausted:'本轮内测的 AI 次数已用完，本地报告已保存。',
  offline:'暂时连不上内测服务，本地结果已保留，请稍后再试。',
  unreachable:'未连上内测通道。作答已保留，未扣次数。网络恢复后点「重试分析」，无需重做。',
  interrupted:'连接中断，未收到 AI 报告。请检查网络后重试。',
  provider:'AI 服务暂时没有响应，请稍后重试。',
  gateway:'内测通道没有返回有效报告，请稍后重试。',
  pending:'上次分析中断，本地报告已保留。',
  input:'请重新完成六项评估后再试。',
}
type PortraitProps={
  session:Session; busy:boolean; analyze:Analyze; train:(goal:number)=>void; children:React.ReactNode
}
export function Portrait({session,busy,analyze,train,children}:PortraitProps){
  const access=useContext(ReportAccess)
  const [expanded,expand]=useState(false)
  const {axes:local,hits,total,accuracy,keyMs,readingMs,losses,style,context}=profile(session)
  const input=reportInput(session)
  const eligible=input&&total===124&&local.every(a=>a.score!==null)
  const analysis=input&&eligible?ruleReport(input):null
  const summary=analysis?.summary??(input&&summarize(input))
  const ai=summary&&validReport(session.aiReport,summary.anchors)?session.aiReport:undefined
  const coach=coachingText(ai)
  const person=input?.schema==='focus-trials/2'&&personById(input.extra?.simulationId)
  const advice=ai?.portrait?coachingScenes(ai.portrait):coach?coachingScenes(coach):contextualAdvice(ai)
  const legacy=ai?.evidence&&!advice?ai:null
  const finding=analysis?.finding
  const plan=analysis&&coaching(analysis)
  const scenes=advice??(finding&&localAdvice(finding.topic,analysis?.summary,input?.focus.formal))
  const card=plan&&trainingCard(plan,session.goal,coach,ai?.portrait,analysis?.example)
  const allowed=canAnalyze(session,access)&&eligible
  const issue=!busy&&!ai&&session.reportAttempt
  const error=issue&&(Object.hasOwn(errors,issue)?errors[issue]:
    /fetch|network|load failed/i.test(issue)?errors.interrupted:'上次未收到 AI 报告，可用本轮作答重试。')
  useEffect(()=>{
    if(allowed&&!session.reportAttempt)analyze(session)
  },[session,allowed,analyze])
  const axes=legacy?local.map((a,i)=>({...a,score:legacy.scores[i],detail:legacy.evidence![i]})):analysis?.axes??local
  const complete=axes.every(a=>a.score!==null)
  const radius=94
  const polygon=(size?:number)=>axes.map((axis,i)=>point(i,radius*(size??(axis.score??0)/100)).join(',')).join(' ')
  const focusInfo=session.focusLosses?(input?.focus.formal?'正式作答 '+input.focus.formal+' 次':losses?'均在作答之外':'全程未切出'):'旧版中断记录'
  const title=busy||ai?'AI 分析报告':'本地分析'
  const source=busy?'GPT 正在分析 · 暂显本地结果':card?.source==='gpt'?'OpenAI · GPT-6.3 Astra':
    ai?'历史 GPT 报告':access.kind==='expired'?'邀请已失效':access.kind==='preview'?'AI 需内测邀请':'本轮仅本地分析'
  return <>
  <section className="style-card" aria-label={title} aria-busy={busy} data-source={ai?'openai':'local'}>
    <div className="overview-grid">
      <section className="portrait" aria-label="六维专注画像">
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
        {person&&<div className="persona">
          <details>
            <summary><span>模拟人物</span>{person.label}<ChevronDown aria-hidden/></summary>
            <p>{person.background}</p>
            <dl>{([['生活',person.life],['学习',person.study],['工作',person.work],['目标',person.goal],
              ['自述 MBTI',person.mbti]]).map(([k,v])=>v&&<div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          </details>
          <p className="concern">“{person.concern}”</p>
        </div>}
      </section>
      <div className="ai-copy">
        <div className="titleline">
          <h2><Sparkles aria-hidden/>{title}</h2>
          <span className="ai-state" role="status">{source}</span>
        </div>
        {busy&&<div className="progress-bar"><div className="progress-bar-fill"/></div>}
        <div className="initial-goal">
          <b className="trait">{ai?.style??(finding?.recovered?'快速回稳型':style.name)}</b>
          <span><Target aria-hidden/>最初目标 <strong>{goals[session.goal]}</strong></span>
        </div>
        {plan&&finding&&card?<section className="prescription" aria-label="本轮训练建议">
          <div className="training-title">
            <h3><span>{plan.target===null||finding.mode==='time'?'巩固训练':'优先训练'}</span>{card.drill.name}</h3>
            <span className="dose">{card.drill.size}</span>
          </div>
          <ol className="training-points" data-source={card.source}>
            {card.points.map(({title,text},i)=><li key={i}>
              <p><strong>{title}</strong>{text}</p>
            </li>)}
          </ol>
          <button className="train-now" onClick={()=>train(card.drill.id)} aria-label={'开始练习'+card.drill.name}><Play aria-hidden/>开始练习</button>
        </section>:<p className="small">{!input?'这份旧记录没有完整题序，已保留可复算的结果。':
          style.id==='pending'?style.evidence:'有效作答不足，先查看下方的分项记录。'}</p>}
        {error&&<div className="report-error"><span role="alert">{error}</span>
          {allowed&&issue!=='exhausted'&&issue!=='expired'&&<button className="subtle" aria-label="重试分析" onClick={()=>analyze(session,true)}><RotateCcw/>重试分析{access.kind==='class'&&<small>提交后消耗 1 次</small>}</button>}</div>}
      </div>
    </div>
    <div className="portrait-stats">
      <dl>
        <div><dt><Crosshair/>正确率</dt><dd>{percent(accuracy)} <small>{hits} / {total}</small></dd></div>
        <div><dt><Keyboard/>按键反应中位数</dt><dd>{keyMs===null?'—':Math.round(keyMs)+' 毫秒'}</dd></div>
        <div><dt><BookOpen/>阅读答题中位数</dt><dd>{readingMs===null?'—':(readingMs/1000).toFixed(1)+' 秒'} {plan&&<small>答对 {plan.read.correct} / {plan.read.total}</small>}</dd></div>
        <div><dt><PanelsTopLeft/>{session.focusLosses?'页面失焦':'切出中断'}</dt><dd>{losses} 次 <small>{focusInfo}</small></dd></div>
      </dl>
    </div>
    {scenes&&<div className="report-scenes" data-advice={advice?'gpt':'local'} aria-label={advice?'GPT 日常建议':'本地日常建议'}>
      {scenes.map(({key,label,text})=>{
        const Icon=icons[key]
        return <section key={key} className={'scene scene-'+key}>
          <h3><Icon aria-hidden/>{label}</h3><p>{text}</p>
        </section>
      })}
    </div>}
  </section>
  <div className="records-strip">
    <button className="records-toggle" onClick={()=>expand(!expanded)} aria-controls="report-records" aria-expanded={expanded}>
      <ListChecks aria-hidden/>测评记录 <span>{expanded?'收起':'展开'}</span><ChevronDown aria-hidden/>
    </button>
    <span className="hand-note">慢慢来，你有自己的节奏。</span>
  </div>
  <div className="report-records" id="report-records" data-open={expanded} inert={!expanded}>
    <div className="records-content">
      <div className="records-notes">
        {finding&&<p className="training-evidence"><strong>推荐依据</strong>　{finding.observation}</p>}
        {summary&&<p className="goal-progress"><strong>{goals[session.goal]}</strong>　{goalProgress(summary,session.goal)}</p>}
        {legacy&&<p className="old-brief">上次短评　{legacy.brief}</p>}
        <p className="context-line">{context}</p>
        <details className="axis-explainer">
          <summary>{legacy?'原报告的六维判断依据':'六维指数怎么算？'}</summary>
          <p className="small">{legacy?'这里保留了上次 GPT 给出的指数和依据。':'六项指数由本轮作答和用时按固定规则计算，失焦不扣分。'}{!complete?'数据不足的维度显示为「—」。':''}</p>
          <dl>{axes.map(a=><div key={a.label}>
            <dt>{a.label}　{a.score??'—'}</dt><dd>{a.detail}</dd>
          </div>)}</dl>
        </details>
        {input&&<TrialRows rows={input.rows}/>}
      </div>
      {children}
    </div>
  </div>
  </>
}
