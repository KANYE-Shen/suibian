import test from 'node:test'
import assert from 'node:assert/strict'
import {accountOf,beginAssessment,canTrain,credit,dateKey,money,pass,points,purchase,signIn,walletCents,week} from '../src/account.ts'
import {emptyStudy,ongoing,startSession,updateSession,complete,interrupted,type Study} from '../src/study.ts'
import {ids,texts,trials} from '../src/bank.ts'
import {measure,type Response} from '../src/scoring.ts'
import {profile} from '../src/profile.ts'
import {analysisInput} from '../src/analysisInput.ts'
const day=86400000
const at=new Date(2026,11,14,10).getTime()
const owner={person:'owner' as const,name:''}
const guest={person:'guest' as const,name:' 小林 '}
test('模拟余额和积分独立记账。拒绝越界充值、透支、重复扣费',()=>{
  const blank=emptyStudy()
  for(const n of [0,NaN,-1,1.234,100001,Infinity])assert.equal(credit(blank,'wallet',n),blank)
  const deposit=credit(credit(blank,'wallet',198,at),'points',300,at)
  assert.equal(canTrain(deposit),false)
  assert.equal(purchase(deposit,'wallet',guest),deposit)
  const paid=purchase(credit(deposit,'wallet',1),'wallet',owner)
  assert.equal(walletCents(accountOf(paid)),0)
  assert.equal(points(accountOf(paid)),300)
  assert.equal(purchase(paid,'points',guest),paid)
  assert.equal(money(walletCents(accountOf(deposit))),'¥1.98')
  const used=purchase(deposit,'points',guest)
  assert.equal(walletCents(accountOf(used)),198)
  assert.equal(points(accountOf(used)),0)
  assert.equal(used.account?.ticket?.name,'小林')
  assert.equal(credit(used,'wallet',300).account?.ticket?.name,'小林')
  assert.equal(blank.account,undefined)
})
test('周一至周日，跨月跨年按本地日历签到，一天只领一次',()=>{
  assert.equal(week(at)[0],dateKey(at))
  assert.equal(week(at+6*day)[0],dateKey(at))
  assert.equal(week(at+7*day)[0],dateKey(at+7*day))
  assert.deepEqual(week(new Date(2027,0,1).getTime()).slice(3,5),['2026-12-31','2027-01-01'])
  const saved=signIn(emptyStudy(),at)
  assert.equal(signIn(saved,at+7200000),saved)
  assert.equal(points(accountOf(saved)),80)
})
test('第 4 天可换一次，已解锁不能二次扣分，恢复中途记录不扣分',()=>{
  let s=emptyStudy()
  assert.equal(canTrain(s),false)
  for(let i=0;i<4;i++){
    assert.equal(purchase(s,'points',owner),s)
    s=signIn(s,at+i*day)
  }
  s=purchase(s,'points',guest,at+4*day)
  assert.equal(points(accountOf(s)),20)
  assert.equal(s.account?.ticket?.name,'小林')
  assert.equal(purchase(s,'cash',guest),s)
  const active=beginAssessment(s,startSession('A',1,[],'一般',false))
  assert.equal(active.series.length,0)
  assert.equal(active.guests?.length,1)
  assert.equal(purchase(active,'cash',owner),active)
  assert.equal(ongoing(active)?.ticket?.method,'points')
  assert.equal(canTrain(active),true)
  const done=updateSession(active,{...ongoing(active)!,completed:Date.now()})
  assert.equal(ongoing(done),undefined)
  assert.equal(complete(done).length,0)
  assert.equal(done.account?.orders.length,1)
})
test('赠送 10 次可交替使用，耗尽和到期都拦截，训练权限保留',()=>{
  let s:Study=purchase(emptyStudy(),'bundle',owner,at)
  const first=accountOf(s)
  assert.equal(pass(first,at).remaining,10)
  assert.equal(pass(first,at+30*day).remaining,0)
  assert.equal(purchase(s,'pass',owner,at+31*day),s)
  assert.equal(purchase(s,'bundle',owner,at+day),s)
  for(let i=0;i<10;i++){
    const now=at+(i+1)*day
    s=purchase(s,'pass',i%2?owner:guest,now)
    assert.equal(pass(accountOf(s),now).remaining,9-i)
    s=beginAssessment(s,startSession('A',1,[],'一般',false,now))
    s=updateSession(s,{...ongoing(s)!,completed:now+30000})
  }
  assert.equal(s.guests?.length,5)
  assert.equal(complete(s).length,5)
  assert.equal(purchase(s,'pass',owner,at+12*day),s)
  assert.equal(canTrain(s),true)
  assert.equal(pass(accountOf(purchase(s,'bundle',owner,at+15*day)),at+16*day).remaining,10)
})
test('六维输入剔除只看字母和参照题，正确停手不虚构响应时间',()=>{
  const s=startSession('A',0,[],'一般',false)
  for(const id of ids){
    if(id==='reading'){
      const answers=texts('A').questions.map(q=>q.answer)
      s.results[id]=measure('A',id,{answers,probes:['a','b'],paragraphMs:[1,1,1],answerMs:[1000,2000,3000,4000,5000,6000]})
    }else{
      const seq=trials('A',id)
      const data:Response[]=seq.map(t=>t.answer==='press'||t.answer==='left'||t.answer==='right'?{key:t.answer,ms:420}:null)
      s.results[id]=measure('A',id,data,seq)
    }
  }
  const info=profile(s)
  const g=analysisInput(s).groups
  assert.deepEqual([g.go.n+g.stop.n,g.same.n+g.conflict.n,g.sparse.n+g.dense.n,
    g.match.n+g.different.n,g.repeat.n+g.shift.n,g.read.n],[36,28,16,16,22,6])
  assert.equal(g.stop.ms.length,0)
  assert.equal(info.hits,124)
  assert.equal(info.accuracy,1)
  assert.equal(info.keyMs,420)
  assert.equal(info.readingMs,3500)
  assert.equal(info.losses,0)
  assert.equal(info.style.id,'even')
  assert.deepEqual(info.axes.map(a=>a.score),[100,100,100,100,100,100])
  const old=structuredClone(s)
  delete old.focusLosses
  old.issues.push({at:123,id:'reading',reason:interrupted})
  const reading=old.results.reading!.data
  assert.ok(!Array.isArray(reading))
  delete reading.answerMs
  assert.equal(profile(old).readingMs,null)
  assert.equal(profile(old).losses,1)
  assert.deepEqual(profile(old).axes,info.axes)
})
