import assert from 'node:assert/strict'
import test from 'node:test'
import {EventEmitter} from 'node:events'
import {Readable} from 'node:stream'
import {modelRequest} from '../server/modelRequest.mjs'
import {reportInput,summarize,validReport} from '../src/ai.ts'
import {profile} from '../src/profile.ts'
import {simulateSession} from '../src/simulation.ts'
import {sample,scenes,switchSample} from './profile-fixture.ts'
import {contextualAdvice,ruleReport} from '../src/reportRules.ts'
import {coachingText,coaching,trainingCard} from '../src/coaching.ts'
import {generate,validInput,buildModelRequest} from '../server/report.mjs'
import people from '../src/personas.json' with {type:'json'}
import {app} from '../server/server.mjs'

const report={style:'稳步巡航型',brief:'冲突答对8/14，换方向时先盯住中间的箭头。',scores:[90,85,81,68,70,77],
  evidence:['应按时两次漏按','常规条件反应稳定','该停时仍有误按','冲突下容易出错','匹配时有遗漏','切换规则略慢']}
const input=reportInput(sample())!
test('当前报告的逐题输入和统计一致，排除身份信息、自由文本和绝对时间',()=>{
  assert.ok(validInput(input))
  assert.equal(input.schema,'focus-trials/2')
  assert.equal(input.extra,null)
  assert.doesNotMatch(JSON.stringify(input),/guest|不应出现在分析中的备注|payment|ticket|在想与文章|一般|paragraph|focusLosses|startTime|timestamp/)
  assert.equal(input.rows.length,129)
  assert.equal(input.rows.filter(r=>r.correct===null).length,5)
  assert.equal(input.rows.filter(r=>r.condition==='stop'&&r.correct&&r.ms===null).length,8)
  assert.equal(input.rows.filter(r=>r.task==='reading'&&r.ms!==null).length,6)
  const v=summarize(input)
  assert.deepEqual([v.total,v.hits,v.keyMs,v.readingMs,v.focusLosses],[124,100,400,4700,3])
  const sparse=v.groups.find(g=>g.key==='sparse')!
  assert.deepEqual([sparse.total,sparse.timedCorrect,sparse.cvPercent],[8,4,0])
  const varied=structuredClone(input)
  for(const r of varied.rows)if(r.task==='search'&&r.expected==='left')r.ms=1100
  const dense=summarize(varied).groups.find(g=>g.key==='dense')!
  assert.deepEqual([dense.correct,dense.timedCorrect,dense.correctMedianMs],[6,3,750])
  assert.equal(dense.firstHalf.correct+dense.secondHalf.correct,dense.correct)
  const partial=sample()
  delete partial.results.flanker!.sequence
  assert.equal(reportInput(partial),null)
  for(const value of [{...input,name:'访客'},{...input,rows:[]},{...input,focus:{...input.focus,note:'内容'}}])assert.equal(validInput(value),false)
  const invalid=structuredClone(input)
  invalid.rows[0].answer='任意用户输入'
  assert.equal(validInput(invalid),false)
  const missing=structuredClone(input)
  for(const row of missing.rows)if(row.condition==='conflict')row.condition='same'
  assert.equal(validInput(missing),false)
  const inverted=structuredClone(input)
  const change=inverted.rows.find(r=>r.condition==='match')!
  change.expected='left'
  change.correct=change.expected===change.answer
  assert.equal(validInput(inverted),false)
  const older=structuredClone(input)
  for(const row of older.rows.filter(r=>r.condition==='stop').slice(0,6))
    Object.assign(row,{condition:'go',expected:'press',answer:'press',ms:450,correct:true})
  assert.ok(validInput(older))
  assert.deepEqual(summarize(older).groups.slice(0,2).map(g=>g.total),[30,6])
})
test('普通题允许超过七分钟，兼容 2.7 的显式停手和原有的数字漏按',async()=>{
  const x=structuredClone(input)
  const hold=x.rows.find(r=>r.condition==='stop')!
  const go=x.rows.find(r=>r.condition==='go'&&r.correct)!
  const misses=x.rows.filter(r=>r.condition==='go'&&r.answer===null).length
  Object.assign(hold,{answer:'hold',correct:true,ms:450})
  Object.assign(go,{answer:'hold',correct:false,ms:620})
  const ordinary=x.rows.find(r=>r.task==='flanker'&&r.correct)!
  ordinary.ms=650100
  assert.ok(validInput(x))
  assert.equal(summarize(x).groups.find(g=>g.key==='go')!.timeouts,misses)
  const model=await buildModelRequest(x)
  assert.deepEqual(JSON.parse(model.body.input).rows,x.rows)
  for(const ms of [0,-1,Infinity,NaN,Number.MAX_SAFE_INTEGER+1]){
    ordinary.ms=ms
    assert.ok(!validInput(x))
  }
  ordinary.ms=500
  ordinary.answer='hold'
  assert.ok(!validInput(x))
})
test('随机生成按真实计分流程，汇总与逐题相符，风格和分数随样本变化',()=>{
  const variants=new Set()
  for(let i=0;i<40;i++){
    const s=simulateSession()
    const x=reportInput(s)!
    const stats=summarize(x),p=profile(s)
    assert.ok(validInput(x))
    assert.equal(stats.hits,p.hits)
    assert.equal(stats.total,124)
    assert.equal(stats.focusLosses,p.losses)
    assert.deepEqual(stats.groups.map(g=>g.total),[24,12,14,14,8,8,6,10,11,11,6])
    assert.ok(p.axes.every(a=>a.score!==null&&a.score>=0&&a.score<=100))
    const measured=ruleReport(x)
    assert.deepEqual(measured.axes,p.axes)
    assert.ok(validReport({...report,brief:measured.brief},stats.anchors))
    assert.ok(p.brief.length>=20&&p.brief.length<=30,p.brief)
    assert.ok(s.start<s.completed!)
    variants.add(p.brief)
  }
  assert.ok(variants.size>1)
})
test('逐题数据与规则先计算，GPT 只写建议和风格，网关兼容旧版和新版报告',async()=>{
  const response=(v:unknown)=>new Response(JSON.stringify(v))
  const reply=(data:unknown)=>response({status:'completed',output:[{type:'reasoning'},{type:'message',content:[{type:'output_text',text:JSON.stringify(data)}]}]})
  const local=profile(sample()).axes
  const result=await generate(input,{apiKey:'test-only',request:async(url:string,init:RequestInit)=>{
    assert.equal(url,'https://api.openai.com/v1/responses')
    const body=JSON.parse(init.body as string)
    assert.equal(body.store,false)
    assert.equal(body.reasoning.effort,'low')
    assert.equal(body.text.format.strict,true)
    assert.equal(body.text.format.type,'json_schema')
    assert.equal(JSON.parse(body.input).summary.readingMs,4700)
    assert.deepEqual(JSON.parse(body.input).rows,input.rows)
    assert.equal(JSON.parse(body.input).finding.topic,'conflict')
    const context=JSON.parse(body.input)
    assert.equal(body.model,'gpt-6.3-astra')
    assert.equal(context.training.name,'过滤无关线索')
    assert.deepEqual(context.reading,{correct:5,total:6,medianMs:4700})
    assert.equal(context.summary.keyMs,400)
    assert.deepEqual(context.focus,input.focus)
    assert.equal(context.summary.accuracy,100/124)
    assert.deepEqual(JSON.parse(body.input).axes,local)
    assert.equal(context.training.focus,'抗干扰能力')
    assert.equal(context.training.concept,'选择性注意')
    assert.match(context.training.practice,/漏看和误按/)
    assert.doesNotMatch(body.input,/车站大屏|晚点提示|只看它右边一格/)
    assert.equal(context.training.action,'只核对相邻的符号')
    assert.match(body.instructions,/science.*training\.concept/)
    assert.match(body.instructions,/how.*只依据 training\.practice/)
    assert.equal(context.extra,null)
    assert.equal(context.contextFit,'unknown')
    assert.doesNotMatch(body.input,/不应出现在分析中的备注|guest|ticket|payment/)
    assert.deepEqual(body.text.format.schema.required,['style','title','why','science','how','life','study','work'])
    return reply(scenes)
  }})
  assert.deepEqual(result.scores,local.map(a=>a.score))
  assert.ok(validReport(result,summarize(input).anchors))
  assert.ok(validReport(report,summarize(input).anchors))
  assert.equal(contextualAdvice(report),null)
  const {style,...portrait}=scenes
  assert.deepEqual(result.portrait,portrait)
  const plan=coaching(ruleReport(input))
  assert.deepEqual(trainingCard(plan,1,null,portrait).points.map(p=>p.text),[scenes.why,scenes.science,scenes.how])
  const legacy=await generate({schema:'focus-trials/1',rows:input.rows,focus:input.focus},{apiKey:'test-only',request:async()=>reply(scenes)})
  assert.ok(validReport(legacy,summarize(input).anchors))
  assert.equal(coachingText(legacy)?.science,scenes.science)
  const older=coachingText({...legacy,evidence:['◇抗干扰能力',...legacy.evidence.slice(1)]})
  assert.equal(trainingCard(plan,1,older).source,'legacy')
  assert.equal(older?.how,scenes.how)
  assert.equal(older?.life,scenes.life)
  assert.equal(coachingText(report),null)
  assert.equal(coaching(ruleReport(reportInput(switchSample())!)).target,4)
  const switched=await generate(reportInput(switchSample()),{apiKey:'test-only',request:async()=>reply({...scenes,style:'稳准切换型'})})
  assert.equal(switched.style,'快速回稳型')
  assert.deepEqual(switched.scores,[100,98,96,100,100,85])
  for(const invalid of [{style:'\u8111\u9f84判断型'},{work:{}},{work:scenes.study},{life:'你总是记不住时间，建议赶紧改变自己。'},
    {science:undefined},{science:'**'+scenes.science},{science:'一种现象。'},{science:'这是一段重复的文本'.repeat(10)+'。'},
    {scores:[0,0,0,0,0,0]},{title:''},{life:'网购付款时多看一眼。'},{study:'读一读水的沸点和气压有什么关系。'},
    {study:'这道题答对了，按键只用了400毫秒。'},{work:scenes.work.slice(0,-1)},{how:''},{why:'不错。'}])
    await assert.rejects(generate(input,{apiKey:'test-only',request:async()=>reply({...scenes,...invalid})}),/format/)
  for(const bad of [{scores:[1]},{brief:'继续加油'},{style:'\u8bca\u65ad型'},{brief:report.brief.replace('8/14','2/14')},
    {brief:report.brief.replace('8/14','8/140')},{evidence:Array(6).fill(' ')},{scores:[0,0,0,0,0,110]}])
    assert.equal(validReport({...report,...bad},summarize(input).anchors),false)
  for(const data of [{status:'incomplete'},{status:'completed',output:[{type:'message',content:[{type:'refusal'}]}]}])
    await assert.rejects(generate(input,{apiKey:'test-only',request:async()=>response(data)}),/incomplete/)
  for(const [status,code,expected] of [[401,'invalid_api_key','auth'],[429,'insufficient_quota','quota'],[429,'rate_limit_exceeded','busy'],[403,'forbidden','model']] as const)
    await assert.rejects(generate(input,{apiKey:'test-only',request:async()=>Response.json({error:{code}},{status})}),new RegExp(expected))
})
test('模拟人物只接受已知编号，同样的作答不会因身份或 MBTI 改分，人物和线索不合时明确标记',async()=>{
  assert.equal(new Set(people.map(p=>p.id)).size,people.length)
  for(const extra of [{simulationId:'nobody'},{simulationId:'cs-lecture',mbti:'INTP'},[],{},'extra',undefined]){
    assert.equal(validInput({...input,extra}),false)
  }
  for(const person of people){
    const x={...input,extra:{simulationId:person.id}}
    const {body,analysis}=await buildModelRequest(x)
    const sent=JSON.parse(body.input)
    assert.equal(sent.extra.concern,person.concern)
    assert.equal(sent.extra.mbti,person.mbti)
    assert.equal(sent.extra.pattern,undefined)
    assert.equal(sent.contextFit,person.pattern==='conflict'?'aligned':'different')
    assert.deepEqual(analysis,ruleReport(input))
    assert.deepEqual(sent.example.row,input.rows.find(r=>r.task==='flanker'&&r.n===sent.example.row.n))
    assert.equal(sent.example.row.correct,false)
    assert.equal(sent.example.row.ms,600)
    assert.doesNotMatch(body.input,/不应出现在分析中的备注|guest|ticket|payment/)
    const next=simulateSession(Date.now(),person.id)
    assert.notEqual(next.simulationId,person.id)
    assert.ok(validInput(reportInput(next)))
  }
})
test('握手失败后仅在可用的加密连接上发送一次；传输中断、证书错误和取消不重发',async()=>{
  const reset=Object.assign(new Error('reset'),{code:'ECONNRESET'})
  for(const [outcomes,tryCount,sends] of [
    [['reset','success'],2,1],[['reset','reset','reset'],3,0],[['disconnect'],1,1],
    [['untrusted'],1,0],[['cancelled'],1,0],
  ] as const){
    const ctrl=new AbortController()
    const options={signal:ctrl.signal,method:'POST',body:'{}',headers:{Authorization:'test-only'}}
    let count=0,bodies=0
    const open=(_url:string,init:{headers?:unknown})=>{
      assert.equal(init.headers,undefined)
      const outcome=outcomes[count++]
      const socket=Object.assign(new EventEmitter(),{authorized:outcome!=='untrusted'})
      let secure=false
      const req=Object.assign(new EventEmitter(),{
        setHeader:()=>assert.ok(secure&&socket.authorized),
        end:()=>{
          bodies++
          if(outcome==='disconnect')return req.emit('error',reset)
          req.emit('response',Object.assign(Readable.from([Buffer.from('{}')]),{statusCode:200}))
        },
        destroy:(error:Error)=>req.emit('error',error),
      })
      queueMicrotask(()=>{
        req.emit('socket',socket)
        if(outcome==='cancelled')ctrl.abort()
        if(outcome==='reset'||outcome==='cancelled')return req.emit('error',reset)
        secure=true
        socket.emit('secureConnect')
      })
      return req
    }
    const result=modelRequest('https://api.openai.com/v1/responses',options,open)
    if(outcomes.at(-1)==='success')assert.deepEqual(await (await result).json(),{})
    else await assert.rejects(result)
    assert.deepEqual([count,bodies],[tryCount,sends])
  }
})
test('有效计时不足时，本机接口不请求模型',async()=>{
  const sparse=structuredClone(input)
  for(const r of sparse.rows)if(r.condition==='same')Object.assign(r,{answer:null,ms:null,correct:false})
  const srv=app({apiKey:'test-only',request:()=>assert.fail('不应发送')})
  await new Promise<void>(resolve=>srv.listen(0,'127.0.0.1',resolve))
  try{
    const origin='http://127.0.0.1:'+srv.address().port
    const result=await fetch(origin+'/api/focus-report',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(sparse)})
    assert.equal(result.status,400)
    assert.deepEqual(await result.json(),{error:'input'})
  }finally{srv.close()}
})
test('本机接口没有配置时拒绝调用，也拒绝跨域和非任务输入',async()=>{
  const srv=app({html:'<html lang="zh-CN">',request:()=>assert.fail('不应发送')})
  await new Promise<void>(resolve=>srv.listen(0,'127.0.0.1',resolve))
  try{
    const origin='http://127.0.0.1:'+srv.address().port
    const send=(o:string)=>fetch(origin+'/api/focus-report',{method:'POST',headers:{origin:o,'content-type':'application/json'},body:JSON.stringify(input)})
    assert.equal((await send(origin)).status,503)
    assert.equal((await send('https://example.com')).status,403)
    assert.doesNotMatch(await (await fetch(origin)).text(),/data-ai=/)
  }finally{srv.close()}
})
