import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Coffee, LogOut, RotateCcw } from 'lucide-react'
import { ids, meta, no, tasks, texts, trials, type Form, type Passage, type Task, type Timed } from './bank.ts'
import { measure, type Observations, type Reading, type Response } from './scoring.ts'
import { abandoned, finish, interrupted, invalidate, misunderstood, nextTask, record, stutter, type Session } from './study.ts'
import { beginMs, prepareMs, runClock, type Frame } from './timing.ts'
import { Brand, Next, Stage } from './ui.tsx'
import { Instructions, Review, Stimulus } from './stimuli.tsx'

function Rest({until,done}:{until:number;done:()=>void}){
  const remaining=()=>Math.max(0,Math.ceil((until-Date.now())/1000))
  const [seconds,tick]=useState(remaining)
  useEffect(()=>{ const timer=setInterval(()=>tick(remaining()),200);return ()=>clearInterval(timer) },[until])
  return <section className="centered">
    <Coffee size={52}/><h1>中场休息</h1>
    <p>前三项已经完成。放松一下，看看远处。</p>
    <strong className="rest-clock">{Math.floor(seconds/60)}:{String(seconds%60).padStart(2,'0')}</strong>
    <Next onClick={done} disabled={seconds>0}>进入后半程</Next>
  </section>
}

function ReadingTask({passage,done}:{passage:Passage;done:(d:Reading)=>void}) {
  const [phase,show]=useState<'准备'|'开始'|'text'|'probe'|'quiz'>('准备')
  const [index,move]=useState(0)
  const [choice,set]=useState('')
  const entered=useRef(0)
  const record=useRef<Reading>({answers:[],paragraphMs:[],probes:[]})
  useEffect(()=>{
    const first=setTimeout(()=>show('开始'),prepareMs)
    const second=setTimeout(()=>show('text'),prepareMs+beginMs)
    return ()=>{clearTimeout(first);clearTimeout(second)}
  },[])
  useLayoutEffect(()=>{
    if(phase==='text') entered.current=performance.now()
    window.scrollTo(0,0)
  },[index,phase])
  function advance() {
    if(index<passage.paragraphs.length-1) {move(index+1);show('text')}
    else {move(0);show('quiz')}
  }
  function flip(){
    record.current.paragraphMs.push(performance.now()-entered.current)
    if(passage !== texts('practice') && tasks.reading.probe_after_paragraphs.includes(index+1)) show('probe')
    else advance()
  }
  function submit() {
    if (!choice) return
    set('')
    if(phase==='probe') {record.current.probes.push(choice);advance();return}
    record.current.answers.push(choice)
    if(index<passage.questions.length-1) move(index+1)
    else done(record.current)
  }
  const q=passage.questions[index]
  const isProbe=phase==='probe'
  if(phase==='准备'||phase==='开始') return <div className="arena"><span className="prepare">{phase}</span></div>
  if(phase==='text') return <article className="passage">
    <h1>{passage.title}</h1><p>{passage.paragraphs[index]}</p>
    <div className="actions"><span>第 {index+1} 段 / 共 {passage.paragraphs.length} 段</span>
      <Next onClick={flip}>{index+1===passage.paragraphs.length?'读完了':'下一段'}</Next></div>
  </article>
  const opts = isProbe ? tasks.reading.options.map(v=>[v,v]) : Object.entries(q.options)
  return <section className="passage quiz" key={phase+index}>
    <div className="eyebrow">{isProbe?'阅读状态':'单选题 '+no(index)+' / '+no(passage.questions.length-1)}</div>
    <fieldset>
      <legend>{isProbe?tasks.reading.probe:q.question}</legend>
      {opts.map(([k,v])=><label key={k}>
        <input type="radio" name="choice" checked={choice===k} onChange={()=>set(k)}/>
        {!isProbe&&<b>{k}</b>}{v}</label>)}
    </fieldset>
    <div className="actions"><span/><Next onClick={submit} disabled={!choice}>{!isProbe && index===passage.questions.length-1?'提交':'继续'}</Next></div>
  </section>
}
function TimedTask({id,form,done,lag}:{id:Timed;form:Form|'practice';done:(data:Response[])=>void;lag:()=>void}){
  const [frame,setFrame] = useState<Frame>({at:0,phase:'准备',index:-1})
  const list = trials(form,id)
  const hooks = useRef({done,lag})
  hooks.current = {done,lag}
  useLayoutEffect(()=> runClock(id,list,f=>flushSync(()=>setFrame(f)),
    data=>hooks.current.done(data),()=>hooks.current.lag()),[id,list])
  return <div className="arena" data-phase={frame.phase}>
    <Stimulus frame={frame} t={list[frame.index]}/>
  </div>
}

function Post({session,save}:{session:Session;save:(s:Session)=>void}){
  const [issues,set]=useState<Partial<Record<Task,string>>>({})
  const [state,choose]=useState('')
  const [error,fail]=useState('')
  const [smooth,...other]=meta.state_post
  const chosen=Object.values(issues).filter(Boolean).length
  function change(v:string){
    choose(v);fail('')
    if(v===smooth)set({})
  }
  return <section className="instructions post">
    <div className="eyebrow">六项任务已完成</div>
    <h1>这次过程顺利吗？</h1>
    <p>如果某项受到影响，只需重做那一项。</p>
    <div className="reasons">{meta.state_post.map(s=>
      <label key={s}><input type="radio" name="post" onChange={()=>change(s)} checked={state===s}/>{s}</label>)}</div>
    {state && state!==smooth && <>
      <h3>哪些项目需要重测？</h3>
      {ids.map((id,i)=><div className="affected" key={id}><label>
        <input type="checkbox" checked={Boolean(issues[id])} onChange={ev=>{set({...issues,[id]:ev.target.checked?state:''});fail('')}}/>
        {no(i)}　{tasks[id].title}</label>
        {issues[id] && <select aria-label={tasks[id].title+'原因'} value={issues[id]} onChange={ev=>set({...issues,[id]:ev.target.value})}>{other.map(v=><option key={v}>{v}</option>)}</select>}
      </div>)}
    </>}
    <div className="actions"><span role="alert">{error}</span>
      <Next disabled={!state} onClick={()=>{
        if(state!==smooth && !chosen){fail('请选择受影响的项目。');return}
        save(finish(session,issues))
      }}>{chosen?'保存并重测':'查看报告'}</Next></div>
  </section>
}

type Screen='intro'|'practice'|'review'|'formal'|'stopped'
export function Assessment({session,save,exit}:{session:Session;save:(s:Session)=>void;exit:()=>void}){
  const [screen,show]=useState<Screen>('intro')
  const [demo,setDemo]=useState<Observations>()
  const [stopped,setStopped]=useState('')
  const id=nextTask(session)
  const live=screen==='formal'||screen==='practice'
  const guard=useRef(false)
  function change(s:Screen) {show(s);window.scrollTo(0,0)}
  function start(formal:boolean){
    if(!id)return
    guard.current=false
    if(formal) save({...session, active:id})
    change(formal?'formal':'practice')
  }
  function stop(reason:string){
    if(guard.current||!id||!live) return
    guard.current=true
    if(screen==='formal') save(invalidate(session,id,reason))
    setStopped(reason);change('stopped')
  }
  function done(data:Observations){
    if(guard.current||!id) return
    guard.current=true
    if(screen==='practice'){setDemo(data);change('review');return}
    const attempt=measure(session.form,id,data)
    const confirm=attempt.single || Array.isArray(data) && data.every(v=>!v)
    const updated=confirm ? {...session, active:undefined, pending:{id,attempt}} : record(session,id,attempt)
    save(updated)
    change('intro')
  }
  function leave(){
    if(live)stop(abandoned)
    exit()
  }
  useEffect(()=>{
    if(!live) return
    const blur=()=>stop(interrupted)
    const hidden=()=>{if(document.hidden)blur()}
    const esc=(e:KeyboardEvent)=>{if(e.key==='Escape') stop(abandoned)}
    const unload=()=>stop(abandoned)
    window.addEventListener('blur',blur)
    document.addEventListener('visibilitychange',hidden)
    document.addEventListener('keydown',esc)
    window.addEventListener('pagehide',unload)
    return ()=>{
      window.removeEventListener('blur',blur)
      document.removeEventListener('visibilitychange',hidden)
      document.removeEventListener('keydown',esc)
      window.removeEventListener('pagehide',unload)
    }
  })
  function content(){
    if(!id)return <Post session={session} save={save}/>
    if(session.pending) {
      const {attempt}=session.pending
      const none=!attempt.single
      return <section className="instructions">
        <div className="eyebrow">{tasks[id].title}</div><h1>{none?'没有记录到有效按键':'这项只使用了一个方向键'}</h1>
        <p>{tasks[id].cue}</p><p>请核对按键和规则。如果操作符合你的判断，可以保留原始记录。</p>
        <div className="actions"><button className="secondary" onClick={()=>save(invalidate(session,id,misunderstood))}><RotateCcw/>没理解，重新做</button>
        <Next onClick={()=>save(record(session,id,attempt))}>已理解，保留记录</Next></div>
      </section>
    }
    if(screen==='stopped')return <section className="centered">
      <h1>本项已中断</h1><p>{stopped}。其他已完成的项目会保留。</p>
      <Next onClick={()=>change('intro')}>重新开始本项</Next>
    </section>
    if(session.restUntil) return <Rest until={session.restUntil} done={()=>save({...session,restUntil:undefined})}/>
    if(screen==='intro')return <Instructions id={id} start={()=>start(false)} reason={session.issues.filter(v=>v.id===id).at(-1)?.reason}/>
    if(screen==='review'&&demo)return <Review id={id} data={demo} repeat={()=>start(false)} proceed={()=>start(true)}/>
    const form=screen==='formal'?session.form:'practice'
    return id==='reading'?<ReadingTask passage={texts(form)} done={done}/>:<TimedTask id={id} form={form} done={done} lag={()=>stop(stutter)}/>
  }
  return <div className={live?'testing live':'testing'}>
    <header className="test-bar">
      {live && id ? <span>{tasks[id].title} · {screen==='formal'?'正式':'练习'}</span>:<div><Brand/><Stage form={session.form}/></div>}
      <button className="subtle" onClick={leave}><LogOut/>退出评估</button>
    </header>
    <main key={id}>{content()}</main>
  </div>
}
