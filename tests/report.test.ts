import test from 'node:test'
import assert from 'node:assert/strict'
import { comparison, means, recommendation } from '../src/report.ts'
import { startSession, record } from '../src/study.ts'
import type { Form } from '../src/bank.ts'

function sample(form: Form, same: number, conflict: number, delta: number) {
  const raw = startSession(form,1,[],'一般',false)
  const sart = record(raw,'sart',{at:0, data:[], metrics:{
    commission:form==='A'?4:3, omission:2, mean:form==='A'?360:385, cv:22,
  }})
  return record(sart,'flanker',{at:0,data:[],metrics:{
    aHit:same,bHit:conflict,delta,aMs:400,bMs:400+delta,
  }})
}
const A=sample('A',31,25,88), B=sample('B',32,26,81)
const C=sample('C',31,28,80), D=sample('D',32,29,79)
test('保留单次、逐指标取均值，并保留缺测',()=>{
  assert.match(comparison([A],2),/少答对 6 题/)
  assert.deepEqual(means({delta:null,n:25},{delta:35,n:26}),{delta:null,n:25.5})
  assert.match(comparison([A,B],1),/少误按 1 次，平均反应慢了 25 毫秒/)
  assert.match(recommendation([A,B],1),/两次.*冲突题答对得更少/)
  assert.match(comparison([A,B,C],2),/初步观察/)
})
test('不把反向变化、换设备、速度与准确性交换判为一致改善',()=>{
  const faster=sample('D',32,23,40)
  assert.match(comparison([A,B,C,faster],2),/继续观察/)
  assert.match(comparison([A,B,C,{...D,changed:true}],2),/设备或浏览器有变动/)
  assert.match(comparison([A,B,C,D],2),/28.5 \/ 32/)
  assert.match(comparison([A,B,C,D],2),/各 6 题缩小到各 3 题/)
  const low=sample('C',31,22,20)
  assert.match(comparison([A,B,low,faster],2),/继续观察/)
})
