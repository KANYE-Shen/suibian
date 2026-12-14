import test from 'node:test'
import assert from 'node:assert/strict'
import { ids, meta, trials, forms, texts, durationMs, tasks } from '../src/bank.ts'
import { scoreTimed, measure, singleKey, type Response } from '../src/scoring.ts'

test('用时与固定顺序', () => {
  assert.deepEqual(ids,meta.order)
  for (const practice of [false,true]) {
    const durations = ids.flatMap(t => t === 'reading' ? [] : [durationMs(t,practice)])
    assert.deepEqual(durations,practice ? [20700,12000,20000,20000,18000] : [258750,96000,160000,108000,130000])
    assert.equal(durations.reduce((n,x)=>n+x),practice ? 90700 : 752750)
  }
})
const keys = ['BDACBD','CADBCA','DBCADB','ACBDAC']
for (const form of forms) test(form+' 题序、条件和满额原始计数', () => {
  for (const id of ids) {
    if (id==='reading') {
      const p = texts(form)
      assert.equal(p.questions.map(q => q.answer).join(''),keys[forms.indexOf(form)])
      const obs = {answers:[...keys[forms.indexOf(form)]], probes:tasks.reading.options.slice(1), paragraphMs:[100,200,300]}
      assert.deepEqual(measure(form,id,obs).metrics,{correct:6,readMs:600})
      continue
    }
    const seq = trials(form,id)
    const data: Response[] = seq.map((t,i) => {
      if ('cells' in t) {
        assert.equal(t.cells.length,16)
        assert.equal(t.cells.filter(Boolean).length,t.size)
        assert.equal(t.answer,t.cells.includes('T')?'right':'left')
      } else if ('condition' in t) {
        assert.equal(t.answer,t.arrows[2]==='→'?'right':'left')
        assert.equal(t.condition,t.arrows[2]===t.arrows[1]?'same':'opposite')
      } else if ('transition' in t) {
        assert.equal(t.transition,!i?'start':t.rule===seq[i-1].rule?'repeat':'switch')
        assert.equal(t.answer,(t.rule==='parity'?t.digit%2===0:t.digit>5)?'right':'left')
      } else if ('letter' in t) {
        assert.equal(t.answer,t.position<=2?null:t.letter===seq[i-2].letter?'right':'left')
      } else {
        assert.equal(t.answer,t.digit===3?'hold':'press')
        assert.ok(tasks.sart.size_px[t.size_level-1])
      }
      return !t.answer || t.answer==='hold'?null:{key:t.answer,ms:300}
    })
    const s = scoreTimed(id,seq,data)
    if (id==='sart') {
      assert.equal(data.filter(Boolean).length,200)
      assert.deepEqual(s,{omission:0,commission:0,mean:300,sd:0,cv:0})
    } else if (id==='two_back') {
      assert.deepEqual(s,{match:16,different:32,matchTimeout:0,diffTimeout:0,balanced:100})
      const left = data.map(r=>r&&{key:'left',ms:200})
      assert.equal(scoreTimed(id,seq,left).balanced,50)
      assert.ok(singleKey(id,left))
    } else {
      assert.deepEqual([s.aHit,s.bHit,s.delta],id==='search'?[16,16,0]:[32,32,0])
      if(id==='search') assert.deepEqual([s.aAbsentHit,s.bAbsentHit],[16,16])
      assert.equal(scoreTimed(id,seq,data.map(()=>null)).delta,null)
    }
  }
})

test('样本标准差 & 正确次数不足',()=>{
  const seq=trials('A','sart').filter(t=>t.answer==='press').slice(0,2)
  assert.equal(scoreTimed('sart',seq,[{key:'press',ms:100},null]).cv,null)
  const s = scoreTimed('sart',seq,[{key:'press',ms:100},{key:'press',ms:300}])
  assert.equal(s.cv,Math.sqrt(20000)/2)
})
test('视觉搜索：漏找、误报和超时互斥，差值不使用无目标题',()=>{
  const seq = trials('A','search')
  const data = seq.map(t=>({key:t.answer, ms:t.answer==='left'?1100:t.size===8?550:450}))
  const s=scoreTimed('search',seq,data)
  assert.equal(s.delta,-100)
  assert.equal(s.aAbsentMs,1100)
  const sparse = seq.filter(t=>t.size===8)
  const wrong = scoreTimed('search',sparse,sparse.map((t,i)=>i<2?null:{key:t.answer==='left'?'right':'left',ms:400}))
  assert.equal(wrong.aMiss+wrong.aFalse,30)
  assert.equal(wrong.aAllTimeout,2)
})
