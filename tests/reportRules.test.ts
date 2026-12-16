import assert from 'node:assert/strict'
import test from 'node:test'
import {reportInput,validReport,type ReportInput} from '../src/ai.ts'
import {localAdvice,ruleReport} from '../src/reportRules.ts'
import {coaching,drills,goalProgress,trainingCard,trainingContext} from '../src/coaching.ts'
import {interferenceSample,switchSample} from './profile-fixture.ts'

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
  assert.ok(examples.every(x=>x.text.length>=8&&x.text.length<=34))
  assert.ok(examples.every(x=>!/(沸点|网购|水循环)/.test(x.text)))
  if(report.example){
    assert.ok(input.rows.includes(report.example.row))
    assert.notEqual(report.example.row.correct,null)
  }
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
  const card=trainingCard(coaching(result),1,null)
  assert.equal(card.drill.id,4)
  assert.deepEqual(card.points.map(p=>p.title),['注意力切换','先说标准，再做选择'])
  assert.match(card.points[0].text,/下一步都能判断准确/)
  assert.match(card.points[1].text,/形状还是填充/)
  assert.equal(result.example?.next?.correct,true)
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
  assert.match(coaching(slower).reason,/保持判断的准确性/)
  const slowerCard=trainingCard(coaching(slower),0,null)
  assert.match(slowerCard.points[1].text,/保留核对/)
  assert.equal(slower.example?.row.ms,717)
  assert.equal(slower.example?.row.correct,true)
  assert.match(slower.finding.observation,/200 毫秒/)
  for(const r of input.rows)if(r.condition==='shift')r.ms=617
  assert.equal(check(input).finding.mode,'balanced')
})
test('干扰条件下漏答时，主卡解释抗干扰和练习目的，原始数字保留在依据里',()=>{
  const report=check(reportInput(interferenceSample())!)
  const {summary,finding}=report
  assert.deepEqual([summary.hits,summary.total,summary.keyMs,summary.readingMs,summary.focusLosses],[110,124,526,4600,3])
  assert.match(finding.observation,/13\/14.*10\/14/)
  const plan=coaching(report)
  assert.equal(plan.focus,'抗干扰能力')
  assert.equal(drills[plan.target!].name,'过滤无关线索')
  assert.match(plan.reason,/没来得及回应/)
  assert.equal(report.example?.row.n,11)
  assert.equal(report.example?.row.answer,null)
  assert.equal(report.example?.next?.n,12)
  assert.match(report.example!.fact,/时限/)
  assert.doesNotMatch(report.example!.fact,/选了|毫秒/)
  assert.match(plan.method!,/减少漏看/)
  assert.doesNotMatch(plan.reason+plan.method,/答对|按空格|箭头|\d/)
  assert.match(plan.method,/星星后只看右边一格/)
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
  assert.deepEqual(cases.map(r=>coaching(r).target),[0,5,0,1])
  assert.deepEqual(cases.map(r=>trainingContext(coaching(r)).concept),['持续性注意','提取练习','反应时变异','优势反应'])
  assert.equal(cases[3].example?.row.answer,'press')
  assert.equal(new Set(cases.map(r=>r.experiment)).size,4)
  assert.match(cases[1].finding.observation,/答对了 0 道/)
})
test('初始目标使用对应条件的真实成绩，优先训练随本轮失误变化，无突出差异时巩固原目标',()=>{
  const base=check(perfect())
  assert.equal(coaching(base).target,null)
  assert.deepEqual(drills.map(d=>d.name),['呼吸专注','过滤无关线索','分区搜索','短序列更新','看提示分类','分段复述'])
  const cards=drills.map(d=>trainingCard(coaching(base),d.id,null))
  assert.deepEqual(cards.map(c=>c.drill.id),[0,1,2,3,4,5])
  assert.ok(cards.every(c=>c.points.length===2&&c.source==='local'))
  for(const {points} of cards){
    assert.match(points[0].text,/最初的目标/)
    assert.ok(points.every(p=>p.title.length>=4&&p.text.length>=12))
  }
  assert.deepEqual(drills.map(d=>goalProgress(base.summary,d.id)),[
    '该按时按下 24/24','有干扰时答对 14/14','密集画面答对 8/8','字母匹配答对 6/6','切换时答对 11/11','阅读答对 6/6',
  ])
  for(const [condition,id] of [['conflict',1],['dense',2],['match',3],['shift',4]] as const){
    const input=perfect()
    for(const row of input.rows.filter(r=>r.condition===condition).slice(0,2)){
      row.answer=row.expected==='left'?'right':'left'
      row.correct=false
    }
    const analysis=check(input)
    assert.equal(analysis.finding.topic,condition)
    assert.equal(coaching(analysis).target,id)
    if(condition==='match'){
      const {practice}=trainingContext(coaching(analysis))
      assert.match(practice,/五个互不重复的数字.*倒数第二个/)
      assert.doesNotMatch(practice,/字母|隔位|匹配/)
    }
    assert.notEqual(goalProgress(analysis.summary,id),goalProgress(base.summary,id))
    for(const row of input.rows.filter(r=>r.condition===condition&&!r.correct)){
      row.answer=null
      row.ms=null
    }
    const timedOut=coaching(check(input))
    assert.match(timedOut.reason,/没来得及回应|没赶上回应|错过回应/)
  }
})
test('本地场景也参考阅读和正式中断，其他阶段的失焦不触发打断建议',()=>{
  const input=fixture()
  const suggestion=()=>localAdvice('shift',check(input).summary,input.focus.formal)
  const before=suggestion()
  assert.match(before[1].text,/第一个不同的步骤/)
  assert.doesNotMatch(before[2].text,/中途要离开/)
  for(const r of input.rows.filter(r=>r.condition==='read').slice(0,2)){
    r.answer=r.expected==='A'?'B':'A'
    r.correct=false
  }
  input.focus.formal++
  const after=suggestion()
  assert.match(after[1].text,/条件/)
  assert.match(after[2].text,/中途要离开/)
})
