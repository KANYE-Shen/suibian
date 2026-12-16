import assert from 'node:assert/strict'
import test from 'node:test'
import {reportInput,validReport,type ReportInput} from '../src/ai.ts'
import {localAdvice,ruleReport} from '../src/reportRules.ts'
import {switchSample} from './profile-fixture.ts'

const fixture=()=>reportInput(switchSample())!
function perfect(){
  const input=fixture()
  for(const row of input.rows){
    if(row.correct!==false)continue
    row.correct=true
    if(row.expected==='hold'){row.answer=null;row.ms=null}
    else row.answer=row.expected
  }
  return input
}
function check(input:ReportInput){
  const report=ruleReport(input)
  const {brief,summary,finding}=report
  const examples=localAdvice(finding.topic)
  assert.deepEqual(examples.map(x=>x.label),['生活','学习','工作'])
  assert.ok(examples.every(x=>x.text.length>=20))
  assert.ok(validReport({brief,style:'样本型',scores:[0,1,2,3,4,5],evidence:Array(6).fill('说明')},summary.anchors),brief)
  return report
}
test('准确率很高时仍区分换规则的失误和紧随其后的恢复，非正式失焦不改分',()=>{
  const input=fixture()
  const result=check(input)
  const {summary,finding}=result
  assert.deepEqual([summary.hits,summary.total,summary.keyMs,summary.readingMs,summary.focusLosses],[121,124,517,4200,3])
  assert.equal(finding.topic,'shift')
  assert.match(finding.observation,/3 次失误.*2 次.*11\/11.*9\/11/)
  assert.equal(finding.recovered,2)
  input.focus.other=0
  assert.deepEqual(check(input).axes,result.axes)
  input.focus.formal=8
  assert.deepEqual(check(input).finding,finding)
  // Equal counts, different order. The last slip cannot use a later task as recovery evidence.
  const i=input.rows.findIndex(r=>r.condition==='shift'&&!r.correct)
  const last=input.rows.findLastIndex(r=>r.task==='switch')
  input.rows[i].answer=input.rows[i].expected
  input.rows[i].correct=true
  input.rows[last].answer=input.rows[last].expected==='left'?'right':'left'
  input.rows[last].correct=false
  const changed=check(input)
  assert.equal(changed.summary.hits,summary.hits)
  assert.equal(changed.finding.recovered,undefined)
  assert.doesNotMatch(changed.finding.meaning,/紧接着/)
})
test('只错一次不解释为弱项，答得准但用时更长可以单独解释',()=>{
  const input=perfect()
  assert.equal(check(input).finding.mode,'balanced')
  const slip=input.rows.find(r=>r.condition==='match')!
  Object.assign(slip,{answer:'left',correct:false})
  assert.equal(check(input).finding.mode,'balanced')
  for(const r of input.rows)if(r.condition==='shift')r.ms=717
  const slower=check(input)
  assert.equal(slower.finding.mode,'time')
  assert.match(slower.finding.observation,/200 毫秒/)
  for(const r of input.rows)if(r.condition==='shift')r.ms=617
  assert.equal(check(input).finding.mode,'balanced')
})
test('反应速度不混入找不到目标的题，正确计时只有两次时不解释速度差',()=>{
  const input=perfect()
  for(const r of input.rows)if(r.condition==='dense'&&r.expected==='left')r.ms=2000
  assert.equal(check(input).finding.mode,'balanced')
  const target=input.rows.filter(r=>r.condition==='dense'&&r.expected==='right')
  target.forEach(r=>r.ms=1200)
  assert.equal(check(input).finding.topic,'dense')
  target[0].ms=target[1].ms=null
  assert.equal(check(input).finding.mode,'balanced')
})
test('漏按、阅读和节奏波动各有对应的建议，单独处理失误很多的记录',()=>{
  const missed=perfect(),read=perfect(),pace=perfect(),stop=perfect()
  for(const r of missed.rows.filter(r=>r.condition==='go').slice(0,3))Object.assign(r,{answer:null,ms:null,correct:false})
  for(const r of read.rows.filter(r=>r.condition==='read'))Object.assign(r,{answer:r.expected==='A'?'B':'A',correct:false})
  for(const r of stop.rows.filter(r=>r.condition==='stop'))Object.assign(r,{answer:'press',ms:350,correct:false})
  for(const key of ['go','same']){
    pace.rows.filter(r=>r.condition===key).forEach((r,i)=>r.ms=i%2?800:280)
  }
  const cases=[missed,read,pace,stop].map(check)
  assert.deepEqual(cases.map(r=>r.finding.topic),['go','read','pace','stop'])
  assert.equal(new Set(cases.map(r=>r.experiment)).size,4)
  assert.match(cases[1].finding.observation,/答对了 0 道/)
})
