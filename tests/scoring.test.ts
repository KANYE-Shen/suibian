import test from 'node:test'
import assert from 'node:assert/strict'
import { ids, meta, trials, forms, texts, tasks, hasThree } from '../src/bank.ts'
import { scoreTimed, measure, singleKey, tally, type Response } from '../src/scoring.ts'

test('主动停手按选择判分，长时间思考后按空格依然有效', () => {
  assert.deepEqual(ids,meta.order)
  const seq=trials('practice','sart')
  const data:Response[]=seq.map(t=>({key:t.answer==='hold'?'hold':'press',ms:720000}))
  assert.equal(tally(seq,data).right,6)
  data[0]={key:'hold',ms:700}
  data[1]={key:'press',ms:900}
  assert.deepEqual(tally(seq,data),{done:6,right:4,wrong:2,missed:0,unscored:0})
  assert.deepEqual(scoreTimed('sart',seq,data),{omission:1,commission:1,mean:720000,sd:0,cv:0})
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
        assert.equal(t.answer,String(t.digit).includes('3')?'hold':'press')
        assert.ok(tasks.sart.size_px[t.size_level-1])
      }
      return !t.answer || t.answer==='hold'?null:{key:t.answer,ms:300}
    })
    const s = scoreTimed(id,seq,data)
    if (id==='sart') {
      assert.equal(data.filter(Boolean).length,24)
      assert.equal(seq.length,36)
      for(const n of [3,7,6,13,33,23,31,43,21,27])assert.ok(seq.some(t=>t.digit===n))
      assert.deepEqual(measure(form,id,data,seq).sequence,seq)
      assert.notDeepEqual(seq,trials(form,id))
      assert.deepEqual(tally(seq,data),{done:36,right:36,wrong:0,unscored:0,missed:0})
      assert.deepEqual(s,{omission:0,commission:0,mean:300,sd:0,cv:0})
    } else if (id==='two_back') {
      assert.deepEqual(s,{match:6,different:10,matchTimeout:0,diffTimeout:0,balanced:100})
      assert.deepEqual(tally(seq,data),{done:20,right:16,wrong:0,unscored:4,missed:0})
      const left = data.map(r=>r&&{key:'left',ms:200})
      assert.equal(scoreTimed(id,seq,left).balanced,50)
      assert.ok(singleKey(id,left))
    } else {
      assert.deepEqual([s.aHit,s.bHit,s.delta],id==='search'?[4,4,0]:id==='switch'?[11,11,0]:[14,14,0])
      if(id==='search') assert.deepEqual([s.aAbsentHit,s.bAbsentHit],[4,4])
      if(id==='switch')assert.equal(tally(seq,data).right,22)
      assert.equal(scoreTimed(id,seq,data.map(()=>null)).delta,null)
    }
  }
})

test('含 3 才停，短规律中途变换，连续题型受限',()=>{
  for(const n of [3,13,23,43,...Array.from({length:10},(_,i)=>30+i)])assert.equal(hasThree(n),true)
  for(const n of [6,7,9,12,21,27])assert.equal(hasThree(n),false)
  const distinct=new Set()
  for(let i=0;i<100;i++){
    const seq=trials('A','sart')
    const numbers=seq.map(t=>t.digit)
    assert.equal(new Set(numbers).size,36)
    assert.equal(seq.filter(t=>t.answer==='hold').length,12)
    assert.doesNotMatch(seq.map(t=>t.answer[0]).join(''),/hhh|ppppppp/)
    const at=numbers.indexOf(29)
    assert.deepEqual(numbers.slice(at-2,at+1),[27,28,29])
    assert.notEqual(numbers[at+1],30)
    assert.ok(numbers.some((n,j)=>[1,2,3].every(k=>numbers[j+k]===n+k*3)&&numbers[j+4]!==n+12))
    distinct.add(numbers.join(','))
  }
  assert.ok(distinct.size>90)
  const demo=trials('practice','sart')
  assert.deepEqual(demo.map(t=>t.answer),['press','hold','press','hold','press','hold'])
  const responses=demo.map(t=>[7,13,27].includes(t.digit)?{key:'press',ms:190}:null)
  const scores=scoreTimed('sart',demo,responses)
  assert.deepEqual([scores.omission,scores.commission],[1,1])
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
  assert.equal(wrong.aMiss+wrong.aFalse,6)
  assert.equal(wrong.aAllTimeout,2)
})
