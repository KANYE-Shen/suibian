import React, { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, CircleHelp, ClipboardList, Clock3, Coffee, Download, FileChartColumn, Keyboard, LockKeyhole, LogOut, Play, RotateCcw, Shield, Smile, Sprout, Target, Trash2, Undo2, X } from 'lucide-react'
import { estimatedTime, goals, ids, lengthLabels, meta, no, preview, tasks, trials, totalMs, details, type Task } from './bank.ts'
import { latest, ongoing, startSession, type Session, type Study } from './study.ts'
import {participant} from './account.ts'
import {consentFor,ReportAccess} from './reportAccess.ts'
import a from './art/goal0.webp'
import b from './art/goal1.webp'
import c from './art/goal2.webp'
import d from './art/goal3.webp'
import e from './art/goal4.webp'
import f from './art/goal5.webp'
import breath from './art/training0.webp'
import filter from './art/training1.webp'
import find from './art/training2.webp'
import memory from './art/training3.webp'
import sort from './art/training4.webp'
import retell from './art/training5.webp'
const art = [a,b,c,d,e,f]
const practiceArt = [breath,filter,find,memory,sort,retell]
export function Artwork({id,training=false}:{id:number;training?:boolean}){
  const [state,set]=useState<'pending'|'ready'|'error'>('pending')
  return <span className="art-slot" aria-hidden>
    <img src={(training?practiceArt:art)[id]} width="128" height="100" alt="" style={{visibility:state==='ready'?'visible':'hidden'}}
      onLoad={()=>set('ready')} onError={()=>set('error')}/>
    {state==='pending'&&<span className="progress-bar"><span className="progress-bar-fill"/></span>}
    {state==='error'&&<Target size={40}/>}
  </span>
}
const sections = { home: '基线评估', train: '日常训练', report: '个人报告' }
export type Tab = keyof typeof sections
export type Navigate = (tab: Tab) => void
export function useBudget(deadline?:number) {
  const [now,tick]=useState(Date.now)
  useEffect(()=>{
    if(!deadline)return
    const update=()=>tick(Date.now())
    update()
    const clock=setInterval(update,500)
    const end=setTimeout(update,Math.max(0,deadline-Date.now()))
    return ()=>{clearInterval(clock);clearTimeout(end)}
  },[deadline])
  return deadline?Math.max(0,Math.ceil((deadline-Math.max(now,Date.now()))/1000)):null
}
export function Budget({seconds}:{seconds:number|null}){
  return seconds===null?null:<span className="budget"><Clock3 size={17}/>本轮剩余 {Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</span>
}
export function Brand() {
  return <span className="brand"><span aria-hidden className="mark"><i/><i/><i/><i/><b/></span>
    <svg className="handwriting" viewBox="0 0 160 40" role="img" aria-label="一刻专注">
      <path pathLength="1" d="M4 22 Q21 19 33 20 M50 4L53 7 M41 12L62 10 M52 12L44 21L55 19 M59 15Q53 25 41 29 M61 22Q54 31 41 36 M54 29L61 34 M67 10L66 26 M75 4L74 32Q74 39 67 34"/>
      <path pathLength="1" d="M86 10L109 8 M82 17L114 15 M98 4L90 24L108 22L99 31 M92 28Q100 30 106 36 M123 6L128 10 M120 16L125 19 M121 33L128 25 M140 4L144 8 M133 14L155 12 M143 14L142 33 M135 23L152 21 M130 35L157 33"/>
    </svg></span>
}
export function Heading({children}:{children:React.ReactNode}){
  return <h1 className="page-title">{children}
    <svg className="handwriting" viewBox="0 0 170 16" aria-hidden>
      <path pathLength="1" d="M3 11 Q76 1 165 6"/>
      <path pathLength="1" d="M96 12 Q128 9 152 10"/>
    </svg>
  </h1>
}
function ThemeSwitch(){
  const [cream,setCream]=useState(()=>document.documentElement.dataset.theme==='cream')
  const label=cream?'切换到浅灰蓝':'切换到浅米黄'
  return <button className="theme-switch" aria-label={label} title={label} onClick={()=>{
    const theme=cream?'mist':'cream'
    document.documentElement.dataset.theme=theme
    setCream(!cream)
    localStorage.setItem('suibian.theme',theme)
  }}><span className="swatch"/><span>{cream?'浅灰蓝':'浅米黄'}</span></button>
}
export function Modal({title,close,children,className}:{title:string;close:()=>void;children:React.ReactNode;className?:string}){
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const node = ref.current!
    node.showModal()
    node.querySelector<HTMLInputElement>('input[type=password]')?.focus()
    return () => node.close()
  },[])
  return <dialog ref={ref} className={className} onCancel={close} onClick={ev=>{if(ev.target===ref.current) close()}} aria-label={title}>
    <div className="dialog-inside">
      <header className="between"><h2>{title}</h2><button className="icon" aria-label="关闭" onClick={close}><X/></button></header>
      {children}
    </div>
  </dialog>
}
export function ResetNotice({undo,close}:{undo:()=>void;close:()=>void}){
  return <div className="reset-notice">
    <span role="status"><Check aria-hidden/>管理员数据已清除</span>
    <button onClick={undo}><Undo2 aria-hidden/>撤销</button>
    <button aria-label="关闭提示" onClick={close}><X/></button>
  </div>
}
export function TopBar({tab,go,admin,clearAdmin,wallet}:{tab:Tab;go:Navigate;admin:boolean;clearAdmin?:()=>void;wallet?:React.ReactNode}) {
  const [help, setHelp] = useState(false)
  const icons = {home: ClipboardList,train: Sprout,report: FileChartColumn}
  return <header className="topbar"><div className="wrap top-inner">
    <div className="identity">
      <button aria-label="一刻专注首页" onClick={()=>go('home')}><Brand/></button>
      {admin&&<span className="admin-badge"><Shield/>管理员</span>}
    </div>
    <nav>{(Object.keys(sections) as Tab[]).map(t=>{
      const Icon=icons[t]
      return <button key={t} onClick={()=>go(t)} aria-current={tab===t?'page':undefined}><Icon/>{sections[t]}</button>
    })}</nav>
    <div className="help tools">
      {wallet}
      {admin&&<button className="clear-admin" aria-label="一键清除数据" disabled={!clearAdmin}
        title={clearAdmin?'清除本机管理员的评估、试练、训练、模拟钱包和访客记录':'暂无管理员数据'} onClick={clearAdmin}>
        <Trash2 aria-hidden/><span>一键清除数据</span>
      </button>}
      <ThemeSwitch/>
      <button className="icon" aria-label="使用说明" title="使用说明" onClick={()=>setHelp(true)}><CircleHelp/></button></div>
    {help && <Modal title="评估说明" close={()=>setHelp(false)}>
      <p>六项任务可自选顺序。请在安静的地方使用电脑，关闭消息提醒。按平常节奏作答，速度和准确同样重要。</p>
      <p>选定目标后点「开始评估」，本轮限时 7 分钟，包含自评、练习、休息与答题。时间到后已完成项目保留，余下的可以另行补测。</p>
      <p>六项完成后直接查看个人报告，当天就能开始日常训练。</p>
      <p>尽量在相近时段使用同一台电脑、键盘和浏览器。练习可选，正式作答中请勿切出页面。</p>
      {admin?<p>模拟钱包可测试充值、消费和查看流水。也可直接开始评估，无需消费。</p>:
        <p>本人首次评估免费，访客报告单独保存。每天可在首页签到领 80 积分。</p>}
      <p className="small">中文成人试用版 2.6.1。结果仅供个人参考，不用于医学诊断。</p>
    </Modal>}
  </div></header>
}
export function Footer({admin,toggle}:{admin:boolean;toggle:()=>void}) {
  const access=React.useContext(ReportAccess)
  const [open,show]=useState(false)
  const [error,fail]=useState(false)
  return <footer className="wrap between">
    <span><LockKeyhole/>{access.kind==='class'?'AI 内测 · 评估前可选择本地报告':access.kind==='expired'?'邀请已失效 · 可继续本地评估':
      admin?'管理员测试记录单独保存在本机':'记录保存在本机浏览器'}</span>
    <span>中文成人试用版 2.6.1</span>
    {admin?<button className="access exit-admin" onClick={toggle}><LogOut/>退出管理模式</button>:
      <button className="access" aria-label="管理员入口" title="管理员入口" onClick={()=>{fail(false);show(true)}}><Shield/></button>}
    {open && <Modal title="管理员模式" close={()=>show(false)}>
      <p>可重复初测、随机模拟六项作答、体验日常训练和模拟充值消费。测试记录单独保存。</p>
      <form className="access-form" onSubmit={ev=>{
        ev.preventDefault()
        if(new FormData(ev.currentTarget).get('code')==='admin')toggle()
        else { fail(true);ev.currentTarget.querySelector('input')?.select() }
      }}>
        <label>访问码<input className={error?'shake':''} name="code" type="password" autoComplete="off" required
          aria-invalid={error} onChange={()=>fail(false)}/></label>
        <div className="actions"><span role="alert">{error?'访问码不正确，请重试。':''}</span>
          <button type="submit" className="primary">进入管理模式<ArrowRight/></button></div>
      </form>
    </Modal>}
  </footer>
}
export function TaskChoice({label,options,value,choose}:{label:string;options:readonly Task[];value:Task;choose:(id:Task)=>void}){
  const done=ids.filter(id=>!options.includes(id))
  return <label className="task-choice">{label}
    <select value={value} onChange={ev=>choose(ev.target.value as Task)}>
      {options.map(id=><option key={id} value={id}>{tasks[id].title}</option>)}
      {done.length>0 && <optgroup label="已完成" disabled>{done.map(id=>
        <option key={id} value={id}>✓ {tasks[id].title}</option>)}</optgroup>}
    </select></label>
}
export function Next({children,onClick,disabled=false}:{children:React.ReactNode; onClick:()=>void;disabled?:boolean}) {
  return <button className="primary" disabled={disabled} onClick={onClick}>{children}<ArrowRight/></button>
}
export function Back({action,children='上一步'}:{action:()=>void;children?:React.ReactNode}) {
  return <button className="subtle" onClick={action}><ArrowLeft/>{children}</button>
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
  return <button className="secondary" aria-label="导出记录" title="导出记录" onClick={()=>download(study,'一刻专注-个人记录')}><Download/>导出记录</button>
}
export function Options({name,items,value,change}:{name:string;items:string[];value:string;change:(v:string)=>void}){
  return <div className="segments">{items.map(v=><label className="hover-lift" key={v}><input type="radio" name={name} value={v} checked={v===value} onChange={()=>change(v)}/><span>{v}</span></label>)}</div>
}
export function GoalArt({id,description}:{id:number;description:string}){
  return <span className="goal-art">
    <Artwork key={id} id={id} training/>
    <span className="goal-description">{description}</span>
  </span>
}
type GoalOptions = {
  selected:number
  select:(id:number)=>void
  labels:string[]
  descriptions:string[]
  today:Set<number>
}
export function Goals({selected,select,labels,descriptions,today}:GoalOptions) {
  const [revealed,reveal]=useState<number>()
  return <div className="goals">{labels.map((goal,i)=>
    <label className="goal hover-lift" key={goal} data-revealed={i===revealed||undefined}
      onPointerLeave={ev=>{if(ev.pointerType==='mouse')reveal(undefined)}}>
      <input type="radio" name="goal" checked={i===selected} onChange={()=>select(i)}
        onClick={()=>reveal(i)} onBlur={()=>reveal(undefined)}/>
      <GoalArt id={i} description={descriptions[i]}/>
      <strong>{goal}</strong>
      <span className="tick" aria-hidden/>
      {today.has(i)&&<span className="trained"><Check aria-hidden/>今日已练</span>}
    </label>)}</div>
}
function FocusChoices({goal,select,open,tried}:{goal:number;select:(i:number)=>void;open:(id:Task)=>void;tried:Task[]}){
  return <fieldset className="focus-choices">
    <legend>你最想改善什么？</legend>
    <p>选 <b>1 个报告重点</b>，本轮 <b>6 项都要测</b>，顺序自选。</p>
    <div className="goals">{ids.map((id,i)=>{
      const practiced=tried.includes(id)
      return <div className="goal hover-lift" key={id}>
        <label>
          <input type="radio" name="goal" value={id} id={'focus-'+id} checked={goal===i} onChange={()=>select(i)}
            aria-label={goals[i]} aria-describedby={'task-'+id}/>
          <span className="tick" aria-hidden/>
          <Artwork id={i}/>
          <strong>{goals[i]}</strong>
        </label>
        <div className="focus-task">
          <label htmlFor={'focus-'+id} id={'task-'+id}>{tasks[id].title}<time><Clock3 aria-hidden/>{lengthLabels[i]}</time></label>
          <button type="button" aria-haspopup="dialog" className={practiced?'tried':''}
            aria-label={(practiced?'再练':'试练')+tasks[id].title} onClick={()=>open(id)}>
            {practiced?<RotateCcw/>:<Play/>}{practiced?'已试练':'试练'}
          </button>
        </div>
      </div>
    })}</div>
  </fieldset>
}
export function Completed(){
  return <span className="completed"><Check aria-hidden/>已完成</span>
}
export function AsideLine({children}:{children:string}){
  return <span className="aside-line"><Smile aria-hidden/>{children}</span>
}
type ChecklistProps={
  session?:Session
  tried?:Task[]
  previewTask?:(id:Task)=>void
  choose?:(id:Task)=>void
  selected?:Task
}
export function TaskGrid({session,tried,previewTask,choose,selected}:ChecklistProps){
  const count=ids.filter(id=>session?.results[id]).length
  return <div className="checklist">
    <div className="between">
      <h2>{session?.completed?'已完成的评估':'任务清单'}</h2>
      <span className="task-count">已完成 {count} / {ids.length}</span>
    </div>
    <ol>{ids.map((id,i)=>{
      const done=!!session?.results[id]
      const pending=session?.pending?.id===id
      const retry=session?.issues.some(issue=>issue.id===id)
      const active=!!choose&&selected===id&&!done
      const state=done?'已完成':pending?'待确认':retry?'待重测':tried?.includes(id)?'已试练':''
      const action=previewTask??choose
      return <li key={id}><button
        className={'task-tile'+(done?' task-done':'')+(session?.summary===id?' just-done':'')}
        aria-pressed={choose&&!done?active:undefined} aria-haspopup={previewTask?'dialog':undefined}
        disabled={!action||(!previewTask&&done)} onClick={()=>action?.(id)}>
        <strong>{tasks[id].title}</strong>
        <span className="task-state">
          <span className="task-circle" aria-hidden>
            {done?<Check/>:pending?<Clock3/>:retry?<RotateCcw/>:active?<ArrowRight/>:state==='已试练'?<Play/>:null}
          </span>
          {done?<span className="completed">已完成</span>:state?<span className={state==='已试练'?'tried':'retry'}>{state}</span>:
            active?<span>下一项</span>:<time>{lengthLabels[i]}</time>}
        </span>
      </button></li>
    })}</ol>
  </div>
}
export type FocusDraft={goal:number;fresh:boolean}
type HomeProps={
  study:Study;go:Navigate;begin:(s:Session)=>void;resume:()=>void;tryTask:(id:Task)=>void;admin:boolean;tried:Task[]
  draft?:FocusDraft;setDraft:(draft:FocusDraft)=>void;notice?:React.ReactNode;unlock?:React.ReactNode;rewards?:React.ReactNode
}
export function Home({study,go,begin,resume,tryTask,admin,tried,draft,setDraft,notice,unlock,rewards}:HomeProps){
  const access=React.useContext(ReportAccess)
  const consent=consentFor(access)
  const [offline,localOnly]=useState(false)
  const fresh=draft?.fresh??false
  const [opened,open]=useState<Task>()
  const current=fresh?undefined:ongoing(study), last=latest(study)
  const [first,pick]=useState<Task>(ids[0])
  const ticket=study.account?.ticket
  const goal=draft?.goal??(ticket?-1:last?.goal??-1)
  const [survey,setSurvey]=useState(0)
  const left=useBudget(survey?survey+totalMs:undefined)
  const [week,weekSet]=useState(['','',''])
  const [energy,setEnergy]=useState('')
  const [error,fail]=useState('')
  const canBegin=admin||!!ticket||!last?.completed
  const goSurvey=(v:boolean)=>{fail('');setSurvey(v?Date.now():0);window.scrollTo(0,0)}
  if(survey && !left)return <main className="wrap centered"><h1>本轮时间已到</h1>
    <p>还未开始正式作答，没有生成评估记录。</p><Next onClick={()=>goSurvey(false)}>返回首页</Next></main>
  if (survey) return <main className="wrap measure">
    <div className="titleline"><h1>开始前的状态</h1><Budget seconds={left}/></div>
    <p className="lede">回想过去一周，遇到下列情境时，描述的情况有多常见？</p>
    <div className="questions" onChange={()=>fail('')}>
      {meta.self_report.items.map((q,i)=><fieldset key={q}>
        <legend><span className="code">{no(i)}</span>{q}</legend>
        <Options name={'q'+i} items={meta.self_report.options} value={week[i]} change={v=>weekSet(week.map((w,j)=>j===i?v:w))}/>
      </fieldset>)}
      <fieldset><legend>你此刻的精力如何？</legend><Options name="energy" items={meta.state_pre} value={energy} change={setEnergy}/></fieldset>
    </div>
    {consent&&<div className="report-choice">
      <p>同意后，完成评估将自动生成 AI 报告。本轮逐题作答、耗时和失焦次数将{access.kind==='class'?'经 Cloudflare 和邀请者的电脑转发给':'发送给'} OpenAI，不含姓名和自评。{access.kind==='class'?'占用 1 次内测额度。':''}</p>
      <label><input type="checkbox" checked={offline} onChange={e=>localOnly(e.target.checked)}/>仅在本机分析</label>
    </div>}
    {error && <p role="alert" className="shake">{error}</p>}
    <div className="actions"><Back action={()=>goSurvey(false)}/>
      <TaskChoice label="先做哪一项？" options={ids} value={first} choose={pick}/>
      <Next onClick={()=>{
        if (week.includes('') || !energy ) {fail('请完成以上各项选择。');return}
        begin({...startSession('A',goal,week,energy,false,survey),selected:first,reportConsent:offline?undefined:consent})
      }}>{consent&&!offline?'同意并进入第一项':'进入第一项'}</Next></div>
  </main>
  return <main className="wrap overview">
    <div className="intro">
      <div className="titleline"><Heading>专注力基线评估</Heading></div>
      {notice??<div className="facts"><span><Clock3/>{estimatedTime}</span><span><Keyboard/>电脑键盘作答</span>
        {ticket?<strong className="ticket-label">{participant(ticket)} · 已解锁</strong>:!current&&unlock}</div>}
    </div>
    {rewards}
    {current||!canBegin?<div className="home-body">
    {current?<section className="returning">
        <h2>继续本次评估</h2>
        {current.ticket&&<strong className="ticket-label">{participant(current.ticket)} · 已解锁</strong>}
        <Artwork id={current.goal}/>
        <h3>{goals[current.goal]} · {tasks[ids[current.goal]].title}</h3>
        <p>已完成 {Object.keys(current.results).length} 项。请尽量使用同一台电脑和键盘。</p>
        <Next onClick={resume}>继续评估</Next>
        {admin && current.ticket?.person!=='guest' && <button className="secondary" onClick={()=>setDraft({fresh:true,goal:current.goal})}><RotateCcw/>另开一次初测</button>}
      </section>
      : <section className="returning">
        <h2>基线评估已完成</h2>
        <Artwork id={last!.goal}/>
        <h3>{goals[last!.goal]}</h3>
        <Next onClick={()=>go('report')}>查看个人报告</Next>
        <button className="secondary" onClick={()=>go('train')}><Sprout/>日常训练</button>
      </section>}
      <aside className="outline">
        <TaskGrid session={current??last} tried={tried} previewTask={open}/>
        {current&&!current.breakTaken&&<div className="break"><Coffee size={17}/>做完任意三项，可休息 10 秒</div>}
      </aside>
    </div>:<section className="choose">
        <FocusChoices goal={goal} select={i=>{setDraft({goal:i,fresh});fail('')}} open={open} tried={tried}/>
        <div className="actions">
          {fresh&&<Back action={()=>setDraft({fresh:false,goal:last!.goal})}>返回上次评估</Back>}
          {error?<span className="error shake" role="alert">{error}</span>:
            goal===-1?<AsideLine>脑子开了十个标签页？先看这一个。</AsideLine>:
            <span className="focus-summary" role="status"><Target/>报告重点：{tasks[ids[goal]].title}</span>}
          <Next onClick={()=>goal===-1?fail('请先选一个报告重点。'):goSurvey(true)}>开始评估</Next>
        </div>
      </section>}
    {opened && <Modal title={tasks[opened].title} close={()=>open(undefined)}>
      <p>{preview[ids.indexOf(opened)]}。</p><p>{tasks[opened].cue}</p>
      <p className="small">{details[opened]}</p>
      <div className="actions"><span className="small">试练不计入报告</span><Next onClick={()=>tryTask(opened)}>试练 {opened==='reading'?1:trials('practice',opened).length} {opened==='two_back'?'个字母':'题'}</Next></div>
    </Modal>}
  </main>
}
