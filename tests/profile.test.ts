import test from 'node:test'
import assert from 'node:assert/strict'
import {analysisInput} from '../src/analysisInput.ts'
import {analyzeLocal,profile} from '../src/profile.ts'
import {sample} from './profile-fixture.ts'
import {correct,graded,measure,median} from '../src/scoring.ts'

const fixture=()=>analysisInput(sample())
test('Word 算例逐项复算。只使用所选记录的条件汇总和有效用时',()=>{
  const s=sample()
  const x=analysisInput(s)
  assert.doesNotMatch(JSON.stringify(x),/不应出现在分析中的备注|guest|cash|有时|一般|在想与文章|ticket|paragraph|start|answers|"at"/)
  assert.equal(x.groups.dense.ms.length,3)
  assert.equal(x.groups.stop.ms.length,0)
  assert.equal(x.groups.conflict.ms.length,8)
  assert.equal(x.groups.go.miss,2)
  const p=profile(s)
  assert.equal(p.accuracy,100/124)
  assert.equal(p.keyMs,400)
  assert.equal(p.readingMs,4700)
  assert.equal(p.style.id,'cruise')
  assert.equal(p.practice?.label,'灵活切换')
  assert.deepEqual(p.axes.map(a=>a.score),[93,94,77,70,76,67])
  assert.deepEqual(analyzeLocal(JSON.parse(JSON.stringify(x))),p)
})
test('总正确率和组内中位数相同，逐题改变时间后仅稳定指数变化',()=>{
  const s=sample()
  for(const id of ['sart','flanker','switch'] as const){
    const {data,sequence}=s.results[id]!
    assert.ok(Array.isArray(data)&&sequence)
    let i=0
    const changed=data.map((r,j)=>r&&r.ms===400&&graded(sequence[j])&&correct(sequence[j],r)?
      {...r,ms:i++%2?550:250}:r)
    s.results[id]=measure('A',id,changed,sequence)
  }
  const x=analysisInput(s),y=analyzeLocal(x)
  for(const g of [x.groups.go,x.groups.same,x.groups.repeat])assert.equal(median(g.ms),400)
  assert.equal(y.keyMs,550)
  assert.equal(y.accuracy,100/124)
  assert.deepEqual(y.axes.map(a=>a.score),[93,68,77,70,76,67])
})
test('条件成本只使用正确反应，快于基准不加分，慢速冲突使干扰过滤下降',()=>{
  const x=fixture()
  const score=()=>analyzeLocal(x).axes[3].score!
  const baseline=score()
  x.groups.conflict.ms.fill(1000)
  assert.ok(score()<baseline)
  x.groups.conflict.ms.fill(400)
  const equal=score()
  x.groups.conflict.ms.fill(130)
  assert.equal(score(),equal)
  x.groups.conflict.ms=[130]
  assert.equal(score(),null)
  assert.equal(analyzeLocal(x).style.id,'pending')
})
test('正式失焦和休息失焦产生不同解读，不把页面事件算成错误',()=>{
  const x=fixture()
  const before=analyzeLocal(x)
  assert.match(before.context,/正式作答时失焦 2 次，其他阶段 1 次/)
  assert.match(before.context,/失焦次数不扣分/)
  x.context={source:'events',formal:0,other:3}
  const other=analyzeLocal(x)
  assert.match(other.context,/正式作答之外/)
  assert.deepEqual(before.axes,other.axes)
  assert.deepEqual(before.style,other.style)
  x.context={source:'legacy',formal:0,other:0}
  assert.match(analyzeLocal(x).context,/旧记录/)
})
test('不按、仅按单键、少量反应、旧版缺少题序时保留可用值，暂不分型',()=>{
  const x=fixture()
  x.singleDirection=['switch']
  const single=analyzeLocal(x)
  assert.deepEqual(single.axes.map(a=>a.score),[93,96,77,70,76,null])
  assert.equal(single.style.id,'pending')
  assert.match(single.style.evidence,/看提示换规则/)
  x.keyMs=null
  assert.ok(analyzeLocal(x).axes.every(a=>a.score===null))
  const legacy=sample()
  for(const a of Object.values(legacy.results))delete a.sequence
  assert.deepEqual(profile(legacy).axes.map(a=>a.score),[93,null,77,null,76,null])
  const noGo=fixture()
  Object.assign(noGo.groups.go,{ms:[],hit:0,miss:24})
  assert.equal(analyzeLocal(noGo).axes[2].score,null)
})
test('均衡、聚焦、应变和组合型的规则分支',()=>{
  const x=fixture(),g=x.groups
  for(const r of Object.values(g)){r.hit=r.n;r.miss=0;r.ms.fill(400)}
  assert.equal(analyzeLocal(x).style.id,'even')
  g.match.hit=3
  assert.equal(analyzeLocal(x).style.id,'mixed')
  g.shift.hit=8
  g.go.hit=19
  g.go.miss=5
  for(const r of [g.go,g.same,g.repeat])r.ms=r.ms.map((_,i)=>i%2?700:140)
  assert.equal(analyzeLocal(x).style.id,'select')
  g.shift.hit=11
  g.match.hit=6
  g.stop.hit=7
  assert.equal(analyzeLocal(x).style.id,'adapt')
})
