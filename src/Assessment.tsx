import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {Coffee, LogOut, Pause, Play, RotateCcw} from 'lucide-react'
import {tasks, texts, type Passage, type Task} from './bank.ts'
import {correct, measure, type Observations, type Reading, type Response} from './scoring.ts'
import {breakDue, continueAfterSummary, interrupted, invalidate, misunderstood, newDraft, nextTask, record, remaining, type Draft, type Session} from './study.ts'
import {activeClock, keyFor, type ActiveClock, type Choice} from './timing.ts'
import {Brand, Completed, Modal, Next, TaskGrid} from './ui.tsx'
import {Instructions, Review, Stimulus} from './stimuli.tsx'
import {Cue, LiveFeedback, Result, useAnswer} from './Feedback.tsx'

function Rest({done}:{done:()=>void}){
  return <section className="centered">
    <Coffee size={52}/><h1>中场休息</h1>
    <p>三项打勾。眼睛看远点，准备好了再继续。</p>
    <Next onClick={done}>进入后半程</Next>
  </section>
}

type Advance=(draft:Draft,finished:boolean)=>void

function ReadingTask({passage,data,advance,clock,practice}:{
  passage:Passage;data:Reading;advance:Advance;clock:ActiveClock;practice:boolean
}){
  const read=data.paragraphMs.length
  const isProbe=!practice&&tasks.reading.probe_after_paragraphs.filter(n=>read>=n).length>data.probes.length
  const phase=isProbe?'probe':read<passage.paragraphs.length?'text':'quiz'
  const index=phase==='quiz'?data.answers.length:read
  const [choice,set]=useState('')
  const {verdict,respond,accept,elapsed}=useAnswer(phase+index,clock)
  useLayoutEffect(()=>{window.scrollTo(0,0)},[index,phase])
  function flip(){
    if(accept())advance({id:'reading',data:{...data,paragraphMs:[...data.paragraphMs,elapsed()]}},false)
  }
  const q=passage.questions[data.answers.length]
  function choose(value:string){
    if(isProbe){
      if(accept())advance({id:'reading',data:{...data,probes:[...data.probes,value]}},false)
      return
    }
    const next={...data,answers:[...data.answers,value],answerMs:[...data.answerMs!,elapsed()]}
    if(respond(value===q.answer,()=>{
      set('')
      advance({id:'reading',data:next},next.answers.length===passage.questions.length)
    }))set(value)
  }
  if(phase==='text')return <article className="passage">
    <h1>{passage.title}</h1><p>{passage.paragraphs[index]}</p>
    <progress aria-label="阅读进度" value={index} max={passage.paragraphs.length}/>
    <div className="actions"><span>读完后不能回看</span>
      <Next onClick={flip}>{index+1===passage.paragraphs.length?'读完了':'下一段'}</Next></div>
  </article>
  const opts = isProbe ? tasks.reading.options.map(v=>[v,v]) : Object.entries(q.options)
  return <section className="passage quiz" key={phase+index}>
    <Cue verdict={verdict}/>
    <div className="eyebrow">{isProbe?'阅读状态':'单选题'}</div>
    <fieldset>
      <legend className="question-ink">{isProbe?tasks.reading.probe:q.question}</legend>
      {opts.map(([k,v])=><button key={k} className={choice===k?'chosen':'hover-lift'}
        onKeyDown={e=>{if(e.repeat)e.preventDefault()}} onClick={()=>choose(k)}>
        {!isProbe&&<b>{k}</b>}{v}</button>)}
    </fieldset>
    {isProbe?<p className="small">按真实感受选择，不计分。</p>:
      <progress aria-label="作答进度" value={index+Number(!!verdict)} max={passage.questions.length}/>}
  </section>
}

function ChoiceTask({draft,advance,clock}:{draft:Exclude<Draft,{id:'reading'}>;advance:Advance;clock:ActiveClock}){
  const {id,sequence,data}=draft
  const index=data.length
  const item=sequence[index]
  const [press,select]=useState<Choice>()
  const {verdict,respond,accept,elapsed}=useAnswer(index,clock)
  function commit(response:Response){
    select(undefined)
    advance({...draft,data:[...data,response]},index+1===sequence.length)
  }
  function choose(key:Choice){
    if(!item.answer){
      if(key==='next'&&accept())commit(null)
      return
    }
    if(key==='next')return
    const response={key,ms:elapsed()}
    if(respond(correct(item,response),()=>commit(response)))select(key)
  }
  useEffect(()=>{
    function keydown(e:KeyboardEvent){
      if(clock.paused()||e.altKey||e.ctrlKey||e.metaKey||e.isComposing||e.shiftKey)return
      const key=keyFor(id,e.code,!item.answer)
      if(!key)return
      if(e.target instanceof HTMLButtonElement&&!e.target.closest('.keys'))return
      e.preventDefault()
      if(!e.repeat)choose(key)
    }
    document.addEventListener('keydown',keydown)
    return ()=>document.removeEventListener('keydown',keydown)
  })
  return <div className="arena" data-phase={verdict?'反馈':'题目'}>
    <Cue verdict={verdict}/>
    <div className={'stimulus question-ink '+id}><Stimulus t={item}/></div>
    <LiveFeedback id={id} item={item} index={index} total={sequence.length} press={press} choose={choose} verdict={verdict}/>
  </div>
}

type Screen='intro'|'practice'|'review'|'formal'
export function Assessment({session,save,exit,preview,practiced}:{session:Session;save:(s:Session)=>void;exit:()=>void;preview?:Task;practiced:(id:Task)=>void}){
  const [screen,show]=useState<Screen>(preview?'practice':session.draft?'formal':'intro')
  const [practice,setPractice]=useState(()=>preview?newDraft(preview,'practice'):undefined)
  const [demo,setDemo]=useState<Observations>()
  const id=preview??nextTask(session)
  const options=remaining(session)
  function choose(selected:Task){save({...session,selected})}
  const [clock]=useState(activeClock)
  const [paused,setPaused]=useState(false)
  const live=screen==='formal'||screen==='practice'
  const away=useRef(false)
  // A blur during feedback may already have saved a new focus event.
  const latest=useRef(session)
  latest.current=session
  function change(s:Screen){show(s);window.scrollTo(0,0)}
  function start(formal:boolean){
    if(!id)return
    if(formal)save({...session,active:id,draft:newDraft(id,session.form)})
    else setPractice(newDraft(id,'practice'))
    change(formal?'formal':'practice')
  }
  function pause(){
    if(!live)return
    clock.pause()
    setPaused(true)
  }
  function resume(){
    clock.resume()
    setPaused(false)
  }
  function advance(draft:Draft,finished:boolean){
    if(!finished){
      if(screen==='practice')setPractice(draft)
      else save({...latest.current,draft})
      return
    }
    resume()
    if(screen==='practice'){
      practiced(draft.id)
      setDemo(draft.data)
      change('review')
      return
    }
    const attempt=measure(session.form,draft.id,draft.data,draft.id==='reading'?undefined:draft.sequence)
    save(record(latest.current,draft.id,{...attempt,selfPaced:true}))
    change('intro')
  }
  useEffect(()=>{
    if(!id)return
    function blur(){
      if(away.current||!id)return
      away.current=true
      pause()
      if(preview||screen==='practice')return
      const phase=session.summary?'summary':session.resting?'break':screen
      const old=session.focusLosses??session.issues.filter(x=>x.reason===interrupted)
        .map(x=>({at:x.at,id:x.id,phase:'formal'}))
      const next={...session,focusLosses:[...old,{at:Date.now(),id:session.summary??id,phase}]}
      latest.current=next
      save(next)
    }
    const focus=()=>{if(!document.hidden)away.current=false}
    const hidden=()=>{if(document.hidden)blur();else if(document.hasFocus())focus()}
    const esc=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!clock.paused())pause()}
    window.addEventListener('blur',blur)
    window.addEventListener('focus',focus)
    document.addEventListener('visibilitychange',hidden)
    window.addEventListener('keydown',esc)
    return ()=>{
      window.removeEventListener('blur',blur)
      window.removeEventListener('focus',focus)
      document.removeEventListener('visibilitychange',hidden)
      window.removeEventListener('keydown',esc)
    }
  })
  function content(){
    if(session.summary){
      const completed=session.summary
      const takeBreak=breakDue(session)
      return <section className="instructions task-summary">
        <div className="between"><span className="eyebrow">本项结果</span><Completed/></div>
        <h1>{tasks[completed].title}</h1>
        <Result id={completed} attempt={session.results[completed]!} form={session.form}/>
        <TaskGrid session={session} selected={id} choose={choose}/>
        <div className="actions">
          <span>{id&&'下一项：'+tasks[id].title}</span>
          <Next onClick={()=>{save(continueAfterSummary(session));window.scrollTo(0,0)}}>{takeBreak?'开始休息':'进入下一项'}</Next>
        </div>
      </section>
    }
    if(!id)return null
    if(session.pending) {
      const {attempt}=session.pending
      const none=!attempt.single
      return <section className="instructions">
        <div className="eyebrow">{tasks[id].title}</div><h1>{none?'没有记录到有效按键':'这项只使用了一个方向键'}</h1>
        <Result id={id} attempt={attempt} form={session.form}/>
        <p>{tasks[id].cue}</p><p>请核对按键和规则。如果操作符合你的判断，可以保留原始记录。</p>
        <div className="actions"><button className="secondary" onClick={()=>save(invalidate(session,id,misunderstood))}><RotateCcw/>没理解，重新做</button>
        <Next onClick={()=>save(continueAfterSummary(record(session,id,attempt)))}>已理解，保留记录</Next></div>
      </section>
    }
    if(session.resting)return <Rest done={()=>save({...session,resting:undefined})}/>
    if(screen==='intro')return <Instructions id={id} options={options} choose={choose} start={()=>start(false)} proceed={()=>start(!preview)} reason={session.issues.filter(v=>v.id===id).at(-1)?.reason}/>
    if(screen==='review'&&demo)return <Review id={id} data={demo} repeat={()=>start(false)} preview={!!preview} proceed={preview?exit:()=>start(true)}/>
    const draft=screen==='practice'?practice:session.draft
    if(!draft)return null
    return draft.id==='reading'?<ReadingTask data={draft.data} advance={advance} clock={clock}
      passage={texts(screen==='formal'?session.form:'practice')} practice={screen==='practice'}/>:
      <ChoiceTask draft={draft} advance={advance} clock={clock}/>
  }
  return <div className={live?'testing live':'testing'}>
    <header className="test-bar">
      {live && id ? <span>{tasks[id].title} · {screen==='formal'?'正式':'练习'}</span>:<div><Brand/></div>}
      <div className="test-controls">
        {live&&<button className="subtle" onClick={pause}><Pause/>暂停</button>}
        <button className="subtle" onClick={exit}><LogOut/>{preview?'退出试练':'退出评估'}</button>
      </div>
    </header>
    <main key={session.summary??id}>{content()}</main>
    {paused&&<Modal title="已暂停" close={resume}>
      <p>回来后从这道题继续，休息时间不计入作答用时。</p>
      <div className="actions">
        <button className="subtle" onClick={exit}><LogOut/>{screen==='formal'?'保存并退出':'退出练习'}</button>
        <button className="primary" onClick={resume}><Play/>继续作答</button>
      </div>
    </Modal>}
  </div>
}
