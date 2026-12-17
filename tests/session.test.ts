import test from 'node:test'
import assert from 'node:assert/strict'
import { ids } from '../src/bank.ts'
import { activeClock, inputGuard, keyFor } from '../src/timing.ts'
import { complete, emptyStudy, nextTask, ongoing, readStudy, record, startSession, updateSession } from '../src/study.ts'

test('没有整轮时限，只有主动作答的时间计入反应时',()=>{
  assert.equal('deadline' in startSession('A',0,[],'',false),false)
  let t=1500
  const clock=activeClock(()=>t)
  clock.pause()
  t+=900000
  clock.pause()
  assert.equal(clock.now(),1500)
  clock.resume()
  t+=500000
  assert.equal(clock.now(),501500)
  assert.equal(keyFor('sart','Enter'),'hold')
  assert.equal(keyFor('sart','Space'),'press')
  assert.equal(keyFor('two_back','Enter',true),'next')
  assert.equal(keyFor('two_back','ArrowLeft',true),undefined)
})

test('刚换题和连击不计作答，停下后可正常作答',()=>{
  const accept=inputGuard()
  assert.equal(accept(99,0),false)
  assert.equal(accept(200,0),false)
  assert.equal(accept(340,0),true)
  for(let t=420;t<=820;t+=80)assert.equal(accept(t,660),false)
  assert.equal(accept(970,660),true)
})

function baseline(){
  let current=startSession('A',1,[],'一般',false,1000)
  for(const [i,id] of [...ids].reverse().entries()){
    assert.equal(current.completed,undefined)
    current=record(current,id,{data:[],metrics:{},at:2000+i})
    assert.equal(current.summary,i===5?undefined:id)
  }
  return current
}
test('按自选顺序做完六项即完成，不产生问卷答案或第二次评估',()=>{
  const s=baseline()
  const study=updateSession(emptyStudy(),s)
  assert.equal(s.completed,2005)
  assert.deepEqual(s.post,[])
  assert.equal(nextTask(s),undefined)
  assert.equal(ongoing(study),undefined)
  assert.deepEqual(complete(study),[s])
})
test('旧版六项齐全但停在结束问卷的记录可直接出报告',t=>{
  const s=baseline()
  const study=updateSession(emptyStudy(),{...s,summary:'sart',completed:undefined})
  let stored=JSON.stringify(study)
  const saved=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:()=>stored,setItem:(_:string,value:string)=>{stored=value},
  }})
  t.after(()=>{if(saved)Object.defineProperty(globalThis,'localStorage',saved)
    else Reflect.deleteProperty(globalThis,'localStorage')})
  const restored=complete(readStudy())
  assert.equal(restored.length,1)
  assert.equal(restored[0].completed,s.completed)
  assert.equal(restored[0].summary,undefined)
  assert.deepEqual(restored[0].post,[])
  assert.deepEqual(JSON.parse(stored).series[0].results,s.results)
})
