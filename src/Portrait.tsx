import {useContext,useEffect,useRef,useState} from 'react'
import {Crosshair, Keyboard, BookOpen, PanelsTopLeft, Sparkles, RotateCcw, Coffee, BookOpenText, BriefcaseBusiness, Sprout} from 'lucide-react'
import {conditions,reportInput,summarize,validReport,type AiReport,type Row} from './ai.ts'
import {ids,tasks,type Task} from './bank.ts'
import {profile} from './profile.ts'
import {contextualAdvice,localAdvice,ruleReport} from './reportRules.ts'
import {ReportAccess,requestReport} from './reportAccess.ts'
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
  input:'请重新完成六项评估后再试。',
}
type PortraitProps={
  session:Session; auto:boolean; save:(result:AiReport)=>void
  pending:boolean; setPending:(busy:boolean)=>void
}
export function Portrait({session,auto,save,pending,setPending}:PortraitProps){
  const access=useContext(ReportAccess)
  const invited=access.kind==='class'
  const connected=invited||access.kind==='local'
  const {axes:local,hits,total,accuracy,keyMs,readingMs,losses,style,brief,context}=profile(session)
  const input=reportInput(session)
  const eligible=input&&total===124&&local.every(a=>a.score!==null)
  const analysis=input&&eligible?ruleReport(input):null
  const summary=analysis?.summary??(input&&summarize(input))
  const ai=summary&&validReport(session.aiReport,summary.anchors)?session.aiReport:undefined
  const advice=contextualAdvice(ai)
  const legacy=ai&&!advice?ai:null
  const finding=analysis?.finding
  const scenes=advice??(finding&&localAdvice(finding.topic))
  const [error,fail]=useState('')
  const controller=useRef<AbortController|null>(null)
  const onSave=useRef(save)
  onSave.current=save
  async function analyze(){
    if(controller.current||!connected||!eligible||!summary||advice)return
    const request=new AbortController()
    controller.current=request
    setPending(true)
    fail('')
    const timer=window.setTimeout(()=>request.abort('timeout'),50000)
    try{
      const data=await requestReport(access,input,request.signal)
      if(!validReport(data,summary.anchors)||legacy&&!contextualAdvice(data))throw Error('format')
      if(!request.signal.aborted)onSave.current(data)
    }catch(e){
      const code=request.signal.aborted?'timeout':e instanceof Error?e.message:''
      if(request.signal.reason!=='leave')fail(Object.hasOwn(errors,code)?errors[code]:invited?errors.offline:'AI 分析未完成，已保留本地结果。')
    }finally{
      clearTimeout(timer)
      controller.current=null
      if(request.signal.reason!=='leave')setPending(false)
    }
  }
  useEffect(()=>{
    if(auto&&!ai&&access.kind==='local')void analyze()
    return ()=>{
      controller.current?.abort('leave')
      setPending(false)
    }
  },[])
  const axes=legacy?local.map((a,i)=>({...a,score:legacy.scores[i],detail:legacy.evidence[i]})):analysis?.axes??local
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
  <section className="style-card" aria-label="AI 分析报告" aria-busy={pending} data-source={ai?'openai':'local'}>
    <div className="ai-copy">
      <div className="titleline">
        <h2><Sparkles aria-hidden/>AI 分析报告</h2>
        <span className="ai-state">{pending?'正在分析':advice?'OpenAI · GPT':legacy?'GPT 旧版短评 · 本地建议':access.kind==='expired'?'邀请已失效 · 本地预览':
          invited&&eligible?'内测 · 可生成 GPT 报告':!connected?'本地预览 · 未连接 GPT':'本地预览'}</span>
      </div>
      <p className="trait"><b>{ai?.style??style.name}</b><span>{finding?.observation??ai?.brief??brief}</span></p>
      {finding&&<p className="finding">{finding.meaning}</p>}
      {legacy&&finding&&<p className="old-brief">上次短评　{legacy.brief}</p>}
      <div aria-live="polite">
        {pending&&<><p>GPT 正在结合这 {total} 道题的表现，写下适合你的日常建议…</p><div className="progress-bar"><div className="progress-bar-fill"/></div></>}
        {error&&<p role="alert">{error}</p>}
      </div>
      {connected&&!advice&&!pending&&eligible&&error!==errors.exhausted&&error!==errors.expired&&<div className="analyze-action">
        <button className={invited?'primary':'secondary'} onClick={analyze}>{error?<RotateCcw/>:<Sparkles/>}{error?'重试分析':legacy?'补充生活建议':'生成 AI 分析'}</button>
        <span>{invited?'点击后，本轮逐题作答、用时和失焦次数将经 Cloudflare 和邀请者的电脑转发给 OpenAI，不含姓名。':'将本次逐题作答、用时与失焦次数发送至 OpenAI。'}{legacy&&'会使用一次新请求，成功后更新报告。'}</span>
      </div>}
      {invited&&input&&!eligible&&!ai&&<p className="small">这轮有效作答不足，已保留可计算的本地结果。</p>}
      {!input&&<p className="small">这份旧记录没有完整题序，仅展示可复算的本地结果。</p>}
    </div>
    {scenes&&<div className="report-scenes" data-advice={advice?'gpt':'local'} aria-label={advice?'GPT 日常建议':'本地日常建议'}>
      {scenes.map(({key,label,text})=>{
        const Icon=icons[key]
        return <section key={key} className={'scene scene-'+key}>
          <h3><Icon aria-hidden/>{label}</h3>
          <p>{text}</p>
        </section>
      })}
    </div>}
    {finding&&<div className="experiment">
      <h3><Sprout aria-hidden/>今天试一件小事</h3><p>{analysis.experiment}</p>
    </div>}
    <details className="axis-explainer">
      <summary>{legacy?'原报告的六维判断依据':'六维指数怎么算？'}</summary>
      <p className="small">{legacy?'这里保留了上次 GPT 给出的指数和依据。':'六项指数由本轮作答和用时按固定规则计算，失焦不扣分。'}{advice?'GPT 根据这些数据写出生活、学习和工作建议。':!complete?'数据不足的维度显示为「—」。':''}</p>
      <dl>{axes.map(a=><div key={a.label}>
        <dt>{a.label}　{a.score??'—'}</dt><dd>{a.detail}</dd>
      </div>)}</dl>
    </details>
    {input&&<TrialRows rows={input.rows}/>}
  </section></>
}
