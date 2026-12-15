import {useLayoutEffect, useRef, useState} from 'react'
import {inputGuard, type Frame, type Verdict} from './timing.ts'
import {ArrowLeft,ArrowRight,Check,Clock3,Space,X} from 'lucide-react'
import {feedbackMs,texts,no, type Trial, type Timed, type Task, type Form} from './bank.ts'
import {correct,graded,tally,type Attempt,type Response} from './scoring.ts'

type Totals={done:number;right:number;wrong:number}
export function Progress({totals,total}:{totals:Totals;total:number}){
  const {done,right,wrong}=totals
  return <div className="progress-panel">
    <div className="scoreline"><span><Check/>答对 {right}</span><span><X/>答错 {wrong}</span></div>
    <progress aria-label="作答进度" value={done} max={total}/>
  </div>
}

function pressedName(key?:string|null) {
  if(key==='hold')return '不按'
  if(key==='press')return '空格'
  if(key==='left')return '左键'
  if(key==='right')return '右键'
  return '未按'
}
function LastAnswer({item,response}:{item:Trial;response:Response}){
  const ok=correct(item,response)
  const missed=!response&&!ok
  const title='size_level' in item ? '数字 '+item.digit+' · ' : ''
  const expected=pressedName(item.answer)
  const actual=pressedName(response?.key)
  const detail = ok ? (item.answer==='hold'?'停手正确':actual+'正确') :
    missed?(item.answer==='press'?'漏按空格':'超时，应按'+expected):
    item.answer==='hold'?'误按空格，应停手':actual+'错误，应按'+expected
  return <span className={'verdict '+(ok?'positive':'negative')} role="status">
    {ok?<Check/>:missed?<Clock3/>:<X/>}
    {title}{detail}{!graded(item)?'（参照）':''}
  </span>
}
// Discrete answers (reading and daily practice) share the keyboard tasks' lockout.
export function useAnswer(step:string|number){
  const [verdict,show]=useState<Verdict>()
  const [accepts]=useState(inputGuard)
  const onset=useRef(0)
  const timer=useRef<number|undefined>(undefined)
  useLayoutEffect(()=>{
    onset.current=performance.now()
    return ()=>{window.clearTimeout(timer.current);timer.current=undefined}
  },[step])
  function respond(ok:boolean,advance:()=>void,automatic=false){
    if((!automatic&&!accepts(performance.now(),onset.current))||timer.current!==undefined)return
    show(ok?'correct':'wrong')
    timer.current=window.setTimeout(()=>{
      timer.current=undefined
      show(undefined)
      advance()
    },feedbackMs)
    return true
  }
  return {verdict,respond}
}
export function Cue({verdict}:{verdict?:Verdict}){
  return <span className="answer-cue" role="status" data-feedback={verdict}>{verdict==='correct'?'答对':verdict?'答错':''}</span>
}

function KeyHints({id,item,press}:{id:Timed;item?:Trial;press?:Frame['press']}){
  if(!item) return null
  if(id==='sart')return <div className="keys"><kbd data-pressed={!!press}><Space/>空格</kbd></div>
  if(!item.answer)return null
  const words=id==='search'?['没有 T','有 T']:id==='two_back'?['不同','相同']:id==='switch'?['','']:['向左','向右']
  return <div className="keys"><kbd data-pressed={press==='left'}><ArrowLeft/>{words[0]}</kbd>
    {'transition' in item && item.transition==='start' && <span>首题作参照</span>}
    <kbd data-pressed={press==='right'}>{words[1]}<ArrowRight/></kbd></div>
}
export function LiveFeedback({id,seq,frame}:{id:Timed;seq:Trial[];frame:Frame}){
  return <div className="live-feedback">
    <div className="reaction">
      {frame.phase!=='重新开始记'&&<KeyHints id={id} item={seq[frame.index]} press={frame.press}/>}
    </div>
    <progress aria-label="作答进度" value={Math.max(0,frame.index+Number(frame.phase==='反馈'))} max={seq.length}/>
  </div>
}

function describe(item:Trial,seq:Trial[],i:number) {
  if ('size_level' in item) return '数字 '+item.digit
  if ('cells' in item) return item.size+' 个字形，'+(item.answer==='right'?'有 T':'没有 T')
  if ('letter' in item) {
    const earlier=seq[i-2]
    return 'letter' in earlier?item.letter+' 与 '+earlier.letter:''
  }
  if ('arrows' in item)return item.arrows
  return (item.rule==='parity'?'看单双':'比大小')+'，'+item.digit
}
export function MistakeList({attempt,form,filter}:{attempt:Attempt;form:Form;filter?:'hold'|'press'}){
  const {data,sequence:seq}=attempt
  if(Array.isArray(data)&&!seq)return null
  const mistakes=Array.isArray(data)?data.flatMap((r,i)=>{
    const t=seq![i]
    if((filter&&filter!==t.answer)||!graded(t)||correct(t,r))return []
    return [{num:i+1,question:describe(t,seq!,i),given:pressedName(r?.key),expected:pressedName(t.answer)}]
  }):texts(form).questions.flatMap((q,i)=>q.answer===data.answers[i]?[]:
    [{num:i+1,question:q.question,given:data.answers[i],expected:q.answer}])
  if(!mistakes.length)return null
  return <details className="mistake-list">
      <summary>查看 {mistakes.length} 道错题</summary>
      <div className="review"><table><thead><tr><th>题号</th><th>题目</th><th>你的答案</th><th>正确答案</th></tr></thead>
        <tbody>{mistakes.map(row=><tr key={row.num}><td>{no(row.num-1)}</td><td>{row.question}</td>
          <td>{row.given}</td><td>{row.expected}</td></tr>)}</tbody>
      </table></div>
    </details>
}
export function Result({id,attempt,form}:{id:Task;attempt:Attempt;form:Form}){
  const {data,sequence:seq,metrics:m}=attempt
  if(Array.isArray(data)&&!seq)return null
  const totals=Array.isArray(data)?tally(seq!,data):{
    done:data.answers.length,right:m.correct!,wrong:data.answers.length-m.correct!,missed:0,unscored:0,
  }
  const {right,wrong,unscored,missed,done}=totals
  const finalQuestion=texts(form).questions.at(-1)!
  return <>
    <progress aria-label="作答进度" value={done} max={done}/>
    <div className="result-totals">
      <span className="positive">答对<b>{right}</b></span>
      <span className="negative">答错<b>{wrong}</b></span>
      <span>正确率<b>{Math.round(right/(right+wrong)*100)}%</b></span>
    </div>
    <div className="last-answer">
      {Array.isArray(data)?<LastAnswer item={seq![done-1]} response={data[done-1]}/>:
        <span className={data.answers.at(-1)===finalQuestion.answer?'positive':'negative'}>
          <b>最后一题{data.answers.at(-1)===finalQuestion.answer?'答对了':'答错了，正确答案是 '+finalQuestion.answer}。</b>
          {finalQuestion.explanation}
        </span>}
    </div>
    {id==='sart'?<p>漏按 {m.omission} 次，{attempt.version==='1.3'?'数字含 3':'数字是 3'} 时误按 {m.commission} 次。</p>:id==='reading'?
      <p>阅读用时 {Math.round(m.readMs!/1000)} 秒。两次阅读状态不计分。</p>:
      <p>{unscored>0?(id==='two_back'?'每组前两个字母只看，':'首题只作参照，')+'共 '+(done-unscored)+' 题计分。':''}
        答错 {wrong} 题，其中超时 {missed} 题。</p>}
    <MistakeList attempt={attempt} form={form}/>
  </>
}
