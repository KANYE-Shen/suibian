import { useEffect, useRef, useState } from 'react'
import { Check, Flag, Play, Sprout } from 'lucide-react'
import { goals } from './bank.ts'
import { complete, dateText, sameDay, type Study } from './study.ts'
import { activities, practiceTips } from './report.ts'
import { AsideLine, Back, GoalArt, Goals, Heading, Modal, Next } from './ui.tsx'
import { SweepTimer } from './SweepTimer.tsx'
import { Breath } from './Breath.tsx'
import { Cue, useAnswer } from './Feedback.tsx'
import { canTrain } from './account.ts'

const pick=(n:number)=>Math.floor(Math.random()*n)
function shuffle<T>(input:T[]) {
  const xs=[...input]
  for(let i=xs.length-1;i>0;i--){
    const j=pick(i+1)
    ;[xs[i],xs[j]]=[xs[j],xs[i]]
  }
  return xs
}
type End = (result:string,note?:string)=>void
function Breathe({end}:{end:End}) {
  const [round,set]=useState(1), [length,duration]=useState(20)
  const [running,play]=useState(true)
  const total=useRef(0)
  useEffect(()=>{
    if(!running)return
    const timer=setTimeout(()=>play(false),length*1000)
    return ()=>clearTimeout(timer)
  },[running,length])
  function rate(step:number){
    total.current+=length
    if(round===3) return end('自然呼吸 3 轮，共 '+total.current+' 秒')
    const next=Math.max(10,length+step)
    set(round+1);duration(next);play(true)
  }
  return <section className="centered exercise breathing">
    <span className="eyebrow">第 {round} 轮 / 3</span>
    {running?<><h2>自然呼吸</h2><Breath seconds={length}/>
      <p>按舒服的节奏呼吸，留意鼻尖或胸腹的感觉。</p></>
    :<><h2>这段时间感觉如何？</h2>
      <div className="tools">
        <button className="secondary" onClick={()=>rate(5)}>能跟上呼吸</button>
        <button className="secondary" onClick={()=>rate(0)}>走神后回来了</button>
        <button className="secondary" onClick={()=>rate(-5)}>有点难跟上</button>
      </div></>}
  </section>
}
function Filter({end,pace}:{end:End;pace:number}){
  const [rows]=useState(()=>shuffle([...Array(8).fill(true),...Array(16).fill(false)]).map(target=>{
    const symbols=['◆','■','▲','●']
    const field=Array.from({length:9},()=>symbols[pick(4)])
    const offset=pick(8)
    if(target) {field[offset]='★';field[offset+1]='●'}
    else {field[offset]='★';field[offset+1]=symbols[pick(3)]}
    return {target,text:field.join(' ')}
  }))
  const [i,set]=useState(0)
  const {verdict,respond}=useAnswer(i)
  const misses=useRef(0), extra=useRef(0)
  function answer(pressed:boolean){
    respond(pressed===rows[i].target,()=>{
      if(rows[i].target&&!pressed)misses.current++
      if(!rows[i].target&&pressed)extra.current++
      if(i===rows.length-1)end('每组限时 '+pace+' 毫秒，漏掉 '+misses.current+' / 8，误按 '+extra.current+' / 16')
      else set(i+1)
    },!pressed)
  }
  useEffect(()=>{
    if(verdict)return
    const key=(e:KeyboardEvent)=>{
      if(e.code!=='Space'||e.altKey||e.ctrlKey||e.metaKey||e.isComposing)return
      e.preventDefault()
      if(!e.repeat)answer(true)
    }
    window.addEventListener('keydown',key)
    const timer=setTimeout(()=>answer(false),pace)
    return ()=>{clearTimeout(timer);window.removeEventListener('keydown',key)}
  },[i,pace,verdict])
  return <section className="centered exercise">
    <Cue verdict={verdict}/>
    <h2>找到相邻的 ★ ●</h2>
    <div className="symbols question-ink">{rows[i].text}{!verdict&&<SweepTimer key={i} duration={pace}/>}</div>
    <button className="secondary" onClick={()=>answer(true)}>空格 找到了</button>
  </section>
}
function Find({end}:{end:End}){
  const [digits]=useState(()=>shuffle(Array.from({length:16},(_,i)=>i+1)))
  const [target,advance]=useState(1)
  const [errors,miss]=useState(0)
  const [last,select]=useState<number>()
  const {verdict,respond}=useAnswer(target)
  function choose(v:number){
    if(respond(target===v,()=>{
      const count=errors+Number(v!==target)
      if(target===16){end('分区搜索，错点 '+count+' 次');return}
      select(undefined);miss(count);advance(target+1)
    }))select(v)
  }
  return <section className="centered exercise">
    <Cue verdict={verdict}/>
    <h2 className="question-ink">找数字 {target}</h2>
    <div className="number-grid">{digits.map(n=><button key={n}
      className={last===n?'chosen':''} disabled={n<target} onClick={()=>choose(n)}>{n}</button>)}</div>
    <p>从左上角开始，按区域依次扫视。</p>
  </section>
}
const digitMs=950
function Update({end}:{end:End}){
  const [seq]=useState(()=>Array.from({length:6},()=>shuffle([1,2,3,4,5,6,7,8,9]).slice(0,5)))
  const [i,row]=useState(0), [j,pos]=useState(0)
  const [hits,count]=useState(0)
  const {verdict,respond}=useAnswer(i+'-'+j)
  const [selected,select]=useState<number>()
  useEffect(()=>{
    if(j===5)return
    const timer=setTimeout(()=>pos(j+1),digitMs)
    return ()=>clearTimeout(timer)
  },[j])
  function choose(n:number){
    const ok=n===seq[i][3]
    if(respond(ok,()=>{
      const correct=hits+Number(ok)
      if(i===5)end('短序列回忆，答对 '+correct+' / 6')
      else{select(undefined);row(i+1);pos(0);count(correct)}
    }))select(n)
  }
  return <section className="centered exercise">
    <Cue verdict={verdict}/>
    <span>第 {i+1} 组 / 6</span>
    <h2 className="question-ink">{j!==5?'记住最后两个数字':'倒数第二个数字是？'}</h2>
    {j===5?<div className="number-grid recall">{[1,2,3,4,5,6,7,8,9].map(n=>
      <button key={n} className={n===selected?'chosen':''} onClick={()=>choose(n)}>{n}</button>)}</div>:<b className="digit">{seq[i][j]}<SweepTimer key={j} duration={digitMs}/></b>}
  </section>
}
function Sort({end}:{end:End}) {
  const [rows]=useState(()=>shuffle(Array.from({length:16},(_,i)=>({byShape:i%2===0,round:i%4<2,solid:i%8<4}))))
  const [i,set]=useState(0),[hits,count]=useState(0)
  const {byShape,round,solid}=rows[i]
  const {verdict,respond}=useAnswer(i)
  function choose(first:boolean){
    const ok=first===(byShape?round:solid)
    respond(ok,()=>{
      const correct=hits+Number(ok)
      if(i===15)end('根据提示分类，答对 '+correct+' / 16')
      else {count(correct);set(i+1)}
    })
  }
  return <section className="centered exercise">
    <Cue verdict={verdict}/>
    <h2 className="question-ink">{byShape?'看形状':'看填充'}</h2>
    <span className={'training-shape question-ink '+(round?'round ':'')+(solid?'solid':'')}/>
    <div className="tools">{(byShape?['圆形','方形']:['实心','空心']).map((v,j)=>
      <button key={v} className="secondary" onClick={()=>choose(j===0)}>{v}</button>)}</div>
  </section>
}
const articles=[
  ['雨水花园','操场西边的空地每逢大雨就积水。园丁沿着地势较低的地方挖了一条浅沟，填入砂石和土，再种上耐水的草。雨水从路面流进沟里，慢慢渗下去。','浅沟旁留了一道缺口。下雨太急时，多余的水会从缺口流入排水渠，免得整片草地被淹。平时缺口藏在草丛里，园丁每月都要来清理落叶。'],
  ['钟表铺的橱窗','店主每天开门后先校正门口的大钟。附近的人习惯抬头看一眼，顺便调自己的表。后来街上有了电子屏，仍有人专程绕路来对时。','修路那年，大钟暂时拆下。来往的人第一次注意到，钟后面藏着一幅旧街景。店主修复了画面，把大钟移到了侧面的墙上。'],
  ['纸的方向','造纸时，纸浆随着网面向前流动，许多纤维沿着同一方向排列。沿纤维方向撕纸，裂口往往比较直，换一个方向就容易歪斜。','装订书册之前，师傅会先取一张样纸，在两个方向各折一次。把容易弯曲的那条折痕与书脊对齐，书页翻起来就更平顺。'],
  ['果园里的木箱','每年初春，果农会在梨树上挂小木箱。箱子只有一个朝向背风处的圆孔，里面铺着薄薄的木屑。几周后，有些箱子里多了一层细草。','果农没有打开箱盖，只在树下记下鸟儿进出的次数。等到雏鸟离巢，他才取下箱子，清理旧巢，晾干后存进仓库。'],
]
function Retell({end,n}:{end:End;n:number}){
  const [title,...paragraphs]=articles[n%articles.length]
  const [i,set]=useState(0), [text,write]=useState(''), [notes,push]=useState<string[]>([])
  function next(){
    const all=[...notes,text.trim()]
    if(i===paragraphs.length-1) end('《'+title+'》复述 '+all.length+' 段',all.join(' / '))
    else{set(i+1);push(all);write('')}
  }
  return <section className="passage">
    <h2>{title}</h2><p>{paragraphs[i]}</p>
    <label>用一句话概括这段话<textarea rows={3} maxLength={150} value={text} onChange={e=>write(e.target.value)}/></label>
    <Next disabled={!text.trim()} onClick={next}>{i===0?'下一段':'完成复述'}</Next>
  </section>
}
const asides=[
  '想法可以路过，不用每个都请进来。',
  '星星在等搭子，咱们先别急。',
  '16 又不会跑，先找到 1。',
  '给新数字腾个位，前面的先下班。',
  '手指，等脑子说完再出发。',
  '一句话就好，今天不写小作文。',
]
const descriptions=[
  '圆变大时吸气，变小时呼气。',
  '星星右边紧挨圆点时按空格。',
  '按顺序点出 1 到 16。',
  '记住数字，选出倒数第二个。',
  '按提示判断形状或填充。',
  '每读完一段，用一句话复述。',
]
const directions=[
  '从 20 秒开始，做 3 轮。每轮结束时根据感受调整下一轮长度。',
  '每行都有一颗星。仅当星星右边紧挨着实心圆（★ ●）时，按一次空格。共 24 行。',
  '从 1 到 16 依次点击数字。试着每次都从同一区域开始查找。',
  '每组依次出现 5 个数字，结束后选出倒数第二个数字。共 6 组。',
  '每次先读提示，再按形状或填充方式选择。共 16 题。',
  '阅读两段短文，每段结束后用一句话复述。',
]
export function Training({study,save,home,admin,practice}:{study:Study;save:(s:Study)=>void;home:()=>void;admin:boolean;practice?:{goal:number;guest:boolean}}) {
  const sessions=complete(study)
  const [goal,setGoal]=useState(practice?.goal??study.plan?.goal??sessions.at(-1)?.goal??0)
  const [live,play]=useState(!!practice)
  const [revealed,reveal]=useState(false)
  const [confirm,ask]=useState(false)
  const [result,setResult]=useState('')
  const start=useRef(Date.now())
  const plan=admin||practice||study.plan?.finished?undefined:study.plan
  const logs=practice?.guest?[]:study.logs
  const roundLogs=plan?logs.filter(log=>log.at>=plan.since&&log.goal===plan.goal):[]
  const today=new Set(logs.filter(log=>sameDay(log.at)).map(log=>log.goal))
  if(!admin&&!canTrain(study))return <main className="wrap empty centered"><Sprout size={50}/>
    <h1>日常训练</h1><p>完成一次基线评估后，就能开始日常训练。</p>
    <Next onClick={home}>返回基线评估</Next>
  </main>
  function begin(){
    if(!admin && !plan&&!practice)save({...study,plan:{goal,since:Date.now()}})
    setResult('')
    reveal(false)
    start.current=Date.now()
    play(true)
  }
  function end(result:string,note?:string){
    const seconds=Math.round((Date.now()-start.current)/1000)
    if(!practice?.guest)save({...study,logs:[...logs,{goal,at:Date.now(),seconds,result,note}]})
    play(false)
    setResult(result)
  }
  const recent=logs.filter(log=>log.goal===goal).slice(-2)
  const pace=recent.length===2 && recent.every(x=>x.result.includes('漏掉 0 / 8，误按 0 / 16'))?1400:1800
  if(live) return <main className="wrap training" onKeyDown={e=>{if(e.repeat&&e.target instanceof HTMLButtonElement)e.preventDefault()}}>
    <Back action={()=>play(false)}>退出练习</Back>
    {[<Breathe end={end}/>,<Filter end={end} pace={pace}/>,<Find end={end}/>,<Update end={end}/>,<Sort end={end}/>,<Retell end={end} n={logs.filter(log=>log.goal===goal).length}/>][goal]}
  </main>
  if(practice)return <main className="wrap centered training">
    <Heading>{activities[goal]}</Heading>
    {result&&<p className="success" role="status"><Check/>{result}</p>}
    <p>{practiceTips[goal]}</p>
    <div className="tools"><button className="primary" onClick={begin}><Play/>{result?'再练一次':'开始练习'}</button>
      <button className="secondary" onClick={home}>返回个人报告</button></div>
  </main>
  return <main className="wrap training">
    <div className="intro"><div className="titleline"><Heading>日常训练</Heading>
      {plan && <span className="stage">训练中</span>}</div>
      {!roundLogs.length&&<AsideLine>{result?'今日份专注，已签收。':asides[goal]}</AsideLine>}
      {plan && roundLogs.length>0 && <button className="secondary" onClick={()=>ask(true)}><Flag/>结束本轮训练</button>}
    </div>
    {!plan && <>{!admin && <h2>这轮想练什么？</h2>}
      <Goals selected={goal} select={id=>{setGoal(id);setResult('')}} labels={admin?activities:goals}
        descriptions={descriptions} today={today}/></>}
    <section className="summary">
      {plan && <button className="plan-art" data-revealed={revealed||undefined}
        onClick={()=>reveal(true)} onBlur={()=>reveal(false)}
        onPointerLeave={ev=>{if(ev.pointerType==='mouse')reveal(false)}}>
        <GoalArt id={goal} description={descriptions[goal]}/>
      </button>}
      <div><h2>{activities[goal]}{plan && today.has(goal)&&<span className="trained"><Check aria-hidden/>今日已练</span>}</h2><p>{practiceTips[goal]}</p>
      <p className="small">{directions[goal]}</p></div>
      <button className="primary" onClick={begin}><Play/>{plan||admin?'开始练习':'选定并开始'}</button>
    </section>
    {result && <p className="success" role="status"><Check/>{result}</p>}
    {(plan || logs.length>0) && <><h2>训练记录</h2>{!logs.length&&<p>还没有完成的练习。</p>}
      {logs.slice().reverse().map(log=><div className="logitem" key={log.at}>
        <span>{dateText(log.at,true)}</span><b>{activities[log.goal]}</b><span>{log.result}{log.note&&<p>{log.note}</p>}</span><time>{log.seconds} 秒</time></div>)}</>}
    {confirm && <Modal title="结束这一轮训练？" close={()=>ask(false)}>
      <p>本轮已练 {roundLogs.length} 次。结束后可以换一个方向，记录会保留。</p>
      <div className="actions"><button className="subtle" onClick={()=>ask(false)}>继续练习</button>
        <Next onClick={()=>{save({...study,plan:{...plan!,finished:Date.now()}});ask(false);setResult('')}}>结束本轮</Next></div>
    </Modal>}
  </main>
}
