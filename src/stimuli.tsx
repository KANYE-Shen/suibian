import {ArrowLeft, ArrowRight, CircleCheck, Hand, RotateCcw, Space} from 'lucide-react'
import {tasks, trials, ids, lengthLabels, no, details, texts, type Trial, type Task} from './bank.ts'
import {correct, graded, tally, type Observations, type Response} from './scoring.ts'
import {Progress} from './Feedback.tsx'
import type {Frame} from './timing.ts'
import {Next,TaskChoice} from './ui.tsx'

function SearchGrid({cells}:{cells:(string|null)[]}) {
  return <div className="search-grid">{cells.map((v,i)=>
    <span key={i}>{v && <svg viewBox="0 0 40 40" aria-label={v} style={{transform:'rotate('+(v==='T'?0:v.slice(1))+'deg)'}}>
      <path stroke="currentColor" strokeWidth={5} fill="none" d={v==='T'?'M3 5H37 M20 5V37':'M6 3V35H37'}/>
    </svg>}</span>)}</div>
}
function Arrows({row}:{row:string}) {
  return <div className="arrows" aria-label={row}>{[...row].map((x,i)=>x==='←'?<ArrowLeft key={i}/>:<ArrowRight key={i}/>)}</div>
}
export function Stimulus({frame,t}:{frame:Frame;t?:Trial}){
  if(frame.phase==='空屏') return null
  if(frame.phase==='遮罩') {
    if (t && 'letter' in t) return <><span className="point"/>{!t.answer && <span className="watch">只看</span>}</>
    return <span className="crossed"/>
  }
  if (frame.phase!=='题目' || !t) return <span className="prepare">{frame.phase}</span>
  if ('size_level' in t) return <span className="digit" style={{fontSize:tasks.sart.size_px[t.size_level-1]}}>{t.digit}</span>
  if ('arrows' in t) return <Arrows row={t.arrows}/>
  if ('cells' in t) return <SearchGrid cells={t.cells}/>
  if ('letter' in t) return <><span className="digit">{t.letter}</span>{!t.answer && <span className="watch">只看</span>}</>
  const rule=t.rule as keyof typeof tasks.switch.rules
  const meanings=tasks.switch.keys[rule]
  return <div className="rule">
    <span>← {meanings.left}</span>
    <div><strong>{tasks.switch.rules[rule]}</strong><span className="digit">{t.digit}</span></div>
    <span>{meanings.right} →</span>
  </div>
}
export function SartGuide({item,pressed}:{item:Trial;pressed:boolean}){
  if(!('size_level' in item)) return null
  const stop=item.answer==='hold'
  return <div className="sart-guide">
    <strong className={stop?'wait-for-next':'press-once'}>
      {stop?<Hand/>:pressed?<CircleCheck/>:<Space/>}
      {item.digit} · {stop ? (pressed?'这一题不该按':'不按，等下一个') : (pressed?'已按，等下一个':'按一次空格')}
    </strong>
  </div>
}
export function SartRules(){
  return <div className="sart-rules">
    <div className="wait-for-next"><b>含有 3</b><strong><Hand/>不按键</strong><span>3、13、23、30 到 39、43</span></div>
    <div className="press-once"><b>不含 3</b><strong><Space/>按一次空格</strong><span>6、7、21、27 都要按</span></div>
  </div>
}
function Example({id}:{id:Task}){
  if(id==='two_back') return <div className="example-line">
    {['K','H','K','R'].map((v,i)=>
      <div key={i}><b>{v}</b><kbd>{['只看','只看','→ 相同','← 不同'][i]}</kbd></div>)}</div>
  if(id==='switch')return <div className="example-line">
    {['比大小','看单双','看单双'].map((rule,i)=>
      <div key={i}><span>{rule}</span><b>{[2,4,7][i]}</b><kbd>{['← 小于 5','→ 双数','← 单数'][i]}</kbd></div>)}</div>
  if(id==='reading')return <div className="reading-example"><b>绘画课通知</b><span>1 道样题</span></div>
  return <div className="example-line">
    {id==='flanker'?['←←→←←','→→→→→'].map(row=>
      <div key={row}><Arrows row={row}/><kbd>→ 右键</kbd></div>)
    : [trials('practice','search').find(t=>t.answer==='left'),trials('practice','search').find(t=>t.answer==='right')].map(t=>
      t && 'cells' in t && <div key={t.trial}><SearchGrid cells={t.cells}/><kbd>{t.answer==='left'?'← 没有':'→ 有'}</kbd></div>)}
  </div>
}
export function Instructions({id,start,proceed,reason,options,choose}:{id:Task;start:()=>void;proceed:()=>void;reason?:string;options:Task[];choose:(id:Task)=>void}){
  const i=ids.indexOf(id)
  const n=id==='reading'?1:trials('practice',id).length
  return <section className="instructions">
    <div className="between task-heading">
      <div className="eyebrow">任务 {no(ids.length-options.length)} / 06 <span>{lengthLabels[i]}</span></div>
      {options.length>1&&<TaskChoice label="切换任务" options={options} value={id} choose={choose}/>}
    </div>
    <h1>{tasks[id].title}</h1>
    {reason && <p className="notice">待重测：{reason}。本次只重做受影响的项目。</p>}
    {id==='sart'?<SartRules/>:<><p className="cue">{tasks[id].cue}</p><Example id={id}/></>}
    {id==='two_back' && <p>第三个 K 和第一个 K 相同，按右。第四个 R 和第二个 H 不同，按左。</p>}
    {id==='sart'?<div className="sart-mask">
      <span className="crossed" aria-hidden/><p><b>圆圈仍是同一题。</b>刚才的数字不含 3，还没按就趁现在按一次。含 3 或已经按过，就等下一个数字。</p>
    </div>:<p>{details[id]}</p>}
    {id==='sart' && <p>只看数字里有没有 3，不用算是不是 3 的倍数。</p>}
    <div className="actions"><button className="secondary" onClick={start}>试练 {n} {id==='two_back'?'个字母':'题'}</button>
      <Next onClick={proceed}>开始正式作答</Next></div>
  </section>
}
function responseName(key?:string|null) {
  return key==='press'?'按空格':key==='hold'?'不按':key==='left'?'按左键':key==='right'?'按右键':'未按键'
}
function prompt(t:Trial,seq:Trial[],i:number){
  if ('size_level' in t) return '数字 '+t.digit
  if ('cells' in t) return t.size+' 个字形，'+(t.answer==='right'?'有 T':'没有 T')
  if ('letter' in t) return t.letter+' 与 '+(seq[i-2] as typeof t).letter+' '+(t.answer==='right'?'相同':'不同')
  if ('arrows' in t) return t.arrows
  return tasks.switch.rules[t.rule as keyof typeof tasks.switch.rules]+'，'+t.digit
}
function Mistakes({id,data}:{id:Task;data:Observations}){
  if (!Array.isArray(data)) {
    const q=texts('practice').questions[0], a=data.answers[0]
    return <div className="reading-feedback"><h3>{q.question}</h3>
      <p>你的答案：{a}　{q.options[a as keyof typeof q.options]}</p>
      <p>正确答案：{q.answer}　{q.options[q.answer as keyof typeof q.options]}。{q.explanation}</p></div>
  }
  if (id==='reading') return null
  const seq=trials('practice',id)
  const mistakes=seq.flatMap((t,i)=>graded(t)&&!correct(t,data[i])?[i]:[])
  return mistakes.length ? <>
    <h3>再看一下这 {mistakes.length} 题</h3>
    <div className="review"><table><thead><tr><th>题号</th><th>题目</th><th>你的操作</th><th>正确操作</th></tr></thead>
      <tbody>{mistakes.map(i=><tr key={i}><td>{no(i)}</td><td>{prompt(seq[i],seq,i)}</td>
        <td>{responseName((data as Response[])[i]?.key)}</td><td>{responseName(seq[i].answer)}</td></tr>)}</tbody>
    </table></div></>:<p className="success"><CircleCheck/>练习全部答对了。</p>
}
export function Review({id,data,repeat,proceed,preview}:{id:Task;data:Observations;repeat:()=>void;proceed:()=>void;preview?:boolean}){
  const totals=id!=='reading' && Array.isArray(data)?tally(trials('practice',id),data):undefined
  return <section className="instructions">
    <div className="eyebrow">{tasks[id].title}</div>
    <h1>练习完成</h1>
    {totals && <Progress total={totals.done} totals={totals}/>}
    <Mistakes id={id} data={data}/>
    <p>{tasks[id].cue}</p>
    {!preview && <p className="small">正式作答{lengthLabels[ids.indexOf(id)]}。切出页面或中途退出后，本项需要重测。</p>}
    <div className="actions"><button className="subtle" onClick={repeat}><RotateCcw/>再练一次</button>
    <Next onClick={proceed}>{preview?'返回首页':'已理解，开始正式测试'}</Next></div>
  </section>
}
