import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, ChevronRight, CircleHelp, ClipboardList, Clock3, Coffee, Download, FileChartColumn, Keyboard, LockKeyhole, Sprout, X } from 'lucide-react'
import { forms, goals, ids, lengthLabels, meta, no, preview, stages, tasks, details, type Form, type Task } from './bank.ts'
import { available, dateRange, latest, nextForm, ongoing, startSession, type Session, type Study } from './study.ts'
import a from './art/goal0.webp'
import b from './art/goal1.webp'
import c from './art/goal2.webp'
import d from './art/goal3.webp'
import e from './art/goal4.webp'
import f from './art/goal5.webp'
export const art = [a,b,c,d,e,f]
const sections = { home: '基线评估', train: '日常训练', report: '个人报告' }
export type Tab = keyof typeof sections
export type Navigate = (tab: Tab) => void
export function Brand() {
  return <span className="brand"><span aria-hidden className="mark"><i/><i/><i/><i/><b/></span>一刻专注</span>
}
export function Modal({title,close,children}:{title:string;close:()=>void;children:React.ReactNode}){
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const node = ref.current!
    node.showModal()
    return () => node.close()
  },[])
  return <dialog ref={ref} onCancel={close} onClick={ev=>{if(ev.target===ref.current) close()}} aria-label={title}>
    <div className="dialog-inside">
      <header className="between"><h2>{title}</h2><button className="icon" aria-label="关闭" onClick={close}><X/></button></header>
      {children}
    </div>
  </dialog>
}
export function TopBar({tab,go}:{tab:Tab;go:Navigate}) {
  const [help, setHelp] = useState(false)
  const icons = {home: ClipboardList,train: Sprout,report: FileChartColumn}
  return <header className="topbar"><div className="wrap top-inner">
    <button aria-label="一刻专注首页" onClick={()=>go('home')}><Brand/></button>
    <nav>{(Object.keys(sections) as Tab[]).map(t=>{
      const Icon=icons[t]
      return <button key={t} onClick={()=>go(t)} aria-current={tab===t?'page':undefined}><Icon/>{sections[t]}</button>
    })}</nav>
    <button className="subtle help" onClick={()=>setHelp(true)}><CircleHelp/>使用说明</button>
    {help && <Modal title="评估说明" close={()=>setHelp(false)}>
      <p>接下来，你会完成六个短任务。每项都有练习，答错了也可以继续。请在安静的地方使用电脑，关闭消息提醒。按平常节奏作答，速度和准确同样重要。</p>
      <p>开始前，请选一项现在最想改善的事情，再记录此刻的精力状态。完成前三项后可以休息一分钟。遇到打断可以退出，改天再做受影响的项目。</p>
      <h3>四次测量</h3>
      <dl className="guide">{['开始训练前，留下第一次记录。','隔 1 至 3 天再测一次，之后选择训练方向。','完成一轮训练后复测，例如第 4 周。','隔 1 至 3 天再测，看看变化能否重复。'].map((text,i)=>
        <div key={text}><dt>{forms[i]} {stages[forms[i]]}</dt><dd>{text}</dd></div>)}</dl>
      <p>每次预留 20–25 分钟。尽量在相近时段使用同一台电脑、键盘和浏览器。每项先练习，正式作答中请勿切出页面。</p>
      <p className="small">中文成人试用版 1.0。题本难度和结果的稳定性仍需验证。结果只用于个人前后比较，不用于医学诊断。</p>
    </Modal>}
  </div></header>
}
export function Footer() {
  return <footer className="wrap between"><span><LockKeyhole/>记录仅保存在本机浏览器</span><span>中文成人试用版 1.0</span></footer>
}
export function Next({children,onClick,disabled=false}:{children:React.ReactNode; onClick:()=>void;disabled?:boolean}) {
  return <button className="primary" disabled={disabled} onClick={onClick}>{children}<ArrowRight/></button>
}
export function Back({action,children='上一步'}:{action:()=>void;children?:React.ReactNode}) {
  return <button className="subtle" onClick={action}><ArrowLeft/>{children}</button>
}
export function Stage({form}:{form:Form}) {
  return <span className="stage">{form} · {stages[form]}</span>
}
export function download(data: unknown,filename: string){
  const url = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
  const link = document.createElement('a')
  link.download=filename+'.json'
  link.href=url
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url), 3000)
}
export function Export({study}:{study:Study}){
  return <button className="secondary" onClick={()=>download(study,'一刻专注-个人记录')}><Download/>导出记录</button>
}
export function Options({name,items,value,change}:{name:string;items:string[];value:string;change:(v:string)=>void}){
  return <div className="segments">{items.map(v=><label key={v}><input type="radio" name={name} value={v} checked={v===value} onChange={()=>change(v)}/><span>{v}</span></label>)}</div>
}
export function Goals({selected,select}:{selected:number;select:(id:number)=>void}) {
  return <div className="goals">{goals.map((goal,i)=>
    <label className="goal" key={goal}>
      <input type="radio" name="goal" checked={i===selected} onChange={()=>select(i)}/>
      <span className="tick">{i===selected && <Check size={13} strokeWidth={3}/>}</span>
      <img src={art[i]} width="124" height="91" alt=""/>
      <strong>{goal}</strong>
    </label>)}</div>
}
function Outline({session}:{session?:Session}){
  const [opened,open]=useState<Task>()
  return <aside className="outline">
    <div className="between"><h2>本次任务</h2><span className="small">共 6 项</span></div>
    <ol>{ids.map((id,i)=><React.Fragment key={id}>
      <li><button onClick={()=>open(id)}>
        <span className="number">{session?.results[id]?<Check/>:no(i)}</span>
        <span>{tasks[id].title}</span>
        <time>{lengthLabels[i]}</time><ChevronRight/>
      </button></li>
      {i===2 && <li className="break"><Coffee size={17}/>中场休息 <time>1 分钟</time></li>}
    </React.Fragment>)}</ol>
    <p className="small">以上为正式任务用时，练习和自评另计。阅读不限时。</p>
    {opened && <Modal title={tasks[opened].title} close={()=>open(undefined)}>
      <p>{preview[ids.indexOf(opened)]}。</p><p>{tasks[opened].cue}</p>
      <p className="small">{details[opened]}</p>
    </Modal>}
  </aside>
}
export function Home({study,go,begin,resume}:{study:Study;go:Navigate;begin:(s:Session)=>void;resume:()=>void}){
  const form=nextForm(study), current=ongoing(study), last=latest(study)
  const [goal,setGoal]=useState(last?.goal ?? -1)
  const [survey,setSurvey]=useState(false)
  const [week,weekSet]=useState(['','',''])
  const [energy,setEnergy]=useState('')
  const [device,setDevice]=useState('')
  const [error,fail]=useState('')
  const [ok,ready]=useState(available(study))
  const deviceOptions=['与初测相同','更换过设备或浏览器']
  useEffect(()=>{
    if (ok || form!=='B' && form!=='D') return
    const timer=setInterval(()=>ready(available(study)),1000)
    return ()=>clearInterval(timer)
  },[ok,form,study])
  const goSurvey=(v:boolean)=>{fail('');setSurvey(v);window.scrollTo(0,0)}
  if (survey && form) return <main className="wrap measure">
    <div className="titleline"><h1>开始前的状态</h1><Stage form={form}/></div>
    <p className="lede">回想过去一周，遇到下列情境时，描述的情况有多常见？</p>
    <div className="questions" onChange={()=>fail('')}>
      {meta.self_report.items.map((q,i)=><fieldset key={q}>
        <legend><span className="code">{no(i)}</span>{q}</legend>
        <Options name={'q'+i} items={meta.self_report.options} value={week[i]} change={v=>weekSet(week.map((w,j)=>j===i?v:w))}/>
      </fieldset>)}
      <fieldset><legend>你此刻的精力如何？</legend><Options name="energy" items={meta.state_pre} value={energy} change={setEnergy}/></fieldset>
      {form!=='A' && <fieldset><legend>电脑、键盘和浏览器与初测时相同吗？</legend><Options name="same" items={deviceOptions} value={device} change={setDevice}/></fieldset>}
    </div>
    <div className="actions"><Back action={()=>goSurvey(false)}/>{error && <span role="alert">{error}</span>}
      <Next onClick={()=>{
        if (week.includes('') || !energy || form!=='A' && !device) {fail('请完成以上各项选择。');return}
        begin(startSession(form,goal,week,energy,device===deviceOptions[1]))
      }}>进入第一项</Next></div>
  </main>
  return <main className="wrap overview">
    <div className="intro">
      <div className="titleline"><h1>专注力基线评估</h1>{form && <Stage form={form}/>}</div>
      <div className="facts"><span><Clock3/>约 20–25 分钟</span><span><Keyboard/>电脑键盘作答</span></div>
    </div>
    <div className="home-body">
    {current?<section className="returning">
        <h2>继续本次评估</h2>
        <img src={art[current.goal]} alt=""/>
        <h3>{goals[current.goal]}</h3>
        <p>已完成 {Object.keys(current.results).length} 项。请尽量使用同一台电脑和键盘。</p>
        <Next onClick={resume}>继续评估</Next>
      </section>
      : !ok ? <section className="returning">
        <h2>{form==='C'?'完成一轮训练后再复测':form?'下一次评估':'四次评估已完成'}</h2>
        <img src={art[study.plan?.goal ?? last!.goal]} alt=""/>
        <h3>{goals[study.plan?.goal ?? last!.goal]}</h3>
        <p>{form==='C'?'建议围绕一个目标练习，例如持续四周。':form?'请在 '+dateRange(last!.completed!)+' 使用同一台电脑再测一次。':'回顾训练前后的变化，看看哪些表现值得继续观察。'}</p>
        <Next onClick={()=>go(form==='C'?'train':'report')}>{form==='C'?'日常训练':'查看个人报告'}</Next>
      </section>
      : <section className="choose">
        <fieldset>
          <legend>你现在最想改善什么？</legend>
          <p>接下来，你会完成六个短任务。每项都有练习，答错了也可以继续。</p>
          <Goals selected={goal} select={i=>{setGoal(i);fail('')}}/>
        </fieldset>
        <div className="actions">
          <span className={error?'error':'hint'} role="status">{error || '遇到打断可以退出，改天再做受影响的项目。'}</span>
          <Next onClick={()=>goal===-1?fail('请先选一个想改善的情境。'):goSurvey(true)}>下一步</Next>
        </div>
      </section>}
      <Outline session={current}/>
    </div>
  </main>
}
