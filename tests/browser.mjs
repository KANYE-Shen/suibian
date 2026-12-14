// Browser-side virtual time only. The shipped HTML has no answer bot or fast mode.
import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { pathToFileURL } from 'node:url'
import { mkdir, readFile } from 'node:fs/promises'
import { ids, forms, tasks, texts, trials, goals, meta, durationMs, trialMs } from '../src/bank.ts'
import { storageKey, adminStorageKey } from '../src/study.ts'
import { prepareMs, beginMs } from '../src/timing.ts'

const browser = await chromium.launch({channel:process.env.BROWSER || 'chrome',headless:true})
const page = await browser.newPage({viewport:{width:1366,height:820}})
const url=pathToFileURL('index.html').href
const folder=process.env.EVIDENCE || 'test-results'
await mkdir(folder,{recursive:true})
const errors=[]
page.setDefaultTimeout(4000)
page.on('pageerror', e=>{errors.push(e.message);console.log(e.message)})
page.on('request',r=>{if(/^https?:/.test(r.url())) errors.push('Unexpected network request: '+r.url())})
const snap = name => page.screenshot({path:folder+'/'+name+'.png',fullPage:true,animations:'disabled'})
const button = name => page.getByRole('button',{name,exact:true})
const click = async name => button(name).click()
const see = async text => page.getByText(text,{exact:true}).first().waitFor()
const state = async (key=storageKey) => page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key)
let adminActive=false
const session = async () => (await state(adminActive?adminStorageKey:storageKey)).series.at(-1)
const run = async ms => page.clock.runFor(ms)
const waitForm = async () => page.locator('.instructions').waitFor()
const readout=async()=>page.locator('body').innerText()

async function alternateTraining(admin=false){
  const baseline=await state()
  for(const index of [1,2,3,4,5]){
    await page.locator('.goal').nth(index).click()
    await click(admin?'开始练习':'选定并开始')
    assert.equal(await page.locator('.sweep-timer').count(),[1,3].includes(index)?1:0)
    if(index===1){
      for(let row=0;row<24;row++){
        const field=await page.locator('.symbols').innerText()
        if(field.includes('★ ●'))await page.keyboard.press('Space')
        await run(1800)
      }
    }else if(index===2){
      for(let i=1;i<=16;i++)await click(String(i))
    }else if(index===3){
      for(let i=0;i<6;i++){
        for(let k=0;k<3;k++)await run(950)
        const answer=await page.locator('.digit').innerText()
        for(let k=0;k<2;k++)await run(950)
        await click(answer)
      }
    }else if(index===4){
      for(let i=0;i<16;i++){
        const attrs=await page.locator('.training-shape').getAttribute('class')
        const cue=await page.locator('.exercise h2').innerText()
        await click(cue==='看形状'?(attrs.includes('round')?'圆形':'方形'):(attrs.includes('solid')?'实心':'空心'))
      }
    }else{
      for(let i=0;i<2;i++){
        const passage=await page.locator('.passage>p').innerText()
        for (const f of forms)assert.ok(!texts(f).paragraphs.includes(passage))
        await page.locator('textarea').fill('复述第 '+(i+1)+' 段')
        await click(i===0?'下一段':'完成复述')
      }
    }
    await page.locator('.success').waitFor()
    assert.equal(await page.locator('.trained').count(),admin?index:1)
    if(admin)assert.equal(await page.locator('.goal').nth(index).locator('.trained').innerText(),'今日已练')
    else{
      await page.locator('.plan-art').hover()
      await checkHint('.plan-art',true)
    }
    const log=(await state(admin?adminStorageKey:storageKey)).logs.at(-1)
    assert.ok(log.result.includes(['','漏掉 0 / 8，误按 0 / 16','错点 0 次','答对 6 / 6','答对 16 / 16','复述 2 段'][index]))
    console.log('training',index,log.result)
    if(admin)continue
    await page.evaluate(([key,data])=>localStorage.setItem(key,JSON.stringify(data)),[storageKey,baseline])
    await page.reload()
    await page.getByRole('navigation').getByText('日常训练').click()
  }
}

async function enter(form,first='sart',focus=1) {
  await see(form+' · '+({A:'初测',B:'确认',C:'复测',D:'确认'})[form])
  await page.getByText(goals[focus],{exact:true}).first().click()
  assert.match(await page.locator('.focus-summary').innerText(),new RegExp(tasks[ids[focus]].title))
  await click('开始评估')
  await run(16000)
  for(const i of [0,1,2,3,...(form==='A'?[]:[4])])
    await page.locator('.segments').nth(i).locator('label').nth(i===4?0:1).click()
  await page.locator('.measure select').selectOption(first)
  if(first==='switch')await snap('survey')
  await click('进入第一项')
  assert.equal((await session()).goal,focus)
  assert.equal((await session()).selected,first)
}
async function timed(id,form,mode='normal') {
  const list=trials(form,id)
  const cfg=tasks[id]
  const practice=form==='practice'
  const params={list,id,lead:prepareMs+beginMs,interval:trialMs(id),gap:tasks.two_back.between_blocks_ms,
    duration:durationMs(id,practice),mode,form,window:cfg.window_ms}
  await page.locator('.arena').waitFor()
  // Interleave virtual time with real DOM key events, including repeats and keys in blank screens.
  await page.evaluate(opts=>{
    window.testAnswers=[]
    let errors=0
    const {lead,interval,gap,id,list,mode,form}=opts
    const noGo= t=>!t.answer||t.answer==='hold'
    const send=(code,repeat=false)=>{
      const e=new KeyboardEvent('keydown',{code,key:code,bubbles:true,cancelable:true,repeat})
      Object.defineProperty(e,'timeStamp',{value:performance.now()})
      document.dispatchEvent(e)
    }
    list.forEach((t,i)=>{
      const start=lead+i*interval+(t.block===2?gap:0)
      const code=t.answer==='press'?'Space':t.answer==='left'?'ArrowLeft':'ArrowRight'
      const other=code==='ArrowLeft'?'ArrowRight':'ArrowLeft'
      let delay=id==='sart'?615:id==='two_back'?810:400
      if(t.condition==='opposite')delay+=form==='A'||form==='B'?90:65
      if(t.size===16)delay+=155
      if(t.transition==='switch')delay+=50
      let actual=code
      if(mode==='same')actual='ArrowLeft'
      if(id==='flanker' && form!=='practice' && t.condition==='opposite' && errors<(form==='A'||form==='B'?6:3)){
        actual=other
        errors++
      }
      setTimeout(()=>{
        const root=document.querySelector('.arena')
        const assert=(cond,msg)=>{if(!cond)throw Error(id+' '+i+' '+msg)}
        assert(root?.dataset.phase==='题目','未显示题目')
        const dial=root.querySelector('.sweep-timer')
        assert(dial&&parseFloat(dial.style.getPropertyValue('--sweep'))<.1,'新题倒计时')
        if(id==='sart'){
          const number=Number(root.querySelector('.digit').textContent)
          assert(number>0,'数字')
          if(form!=='practice'){t.digit=number;t.answer=String(number).includes('3')?'hold':'press';actual='Space'}
          assert(!root.querySelector('.sart-guide')&&!/按一次|不按，等下一个/.test(root.innerText),'不得提示操作')
          assert(parseFloat(getComputedStyle(root.querySelector('.digit')).fontSize)>=76,'数字字号')
        }
        if(id==='flanker')assert(root.querySelector('.arrows').getAttribute('aria-label')===t.arrows,'箭头')
        if(id==='search')assert(root.querySelectorAll('.search-grid svg').length===t.size,'字形个数')
        if(id==='two_back')assert(root.querySelector('.digit').textContent===t.letter,'字母')
        if(id==='switch'){
          assert(root.innerText.includes(t.rule==='magnitude'?'比大小':'看单双'),'规则')
          assert([...root.querySelectorAll('.rule>span')].every(el=>el.offsetHeight<parseFloat(getComputedStyle(el).fontSize)*2),'左右提示不换行')
        }
        send(id==='sart'?'Space':other,true)
      },start+70)
      setTimeout(()=>{
        if(noGo(t)) return
        if(mode==='wrong' && i===(id==='two_back'?2:id==='switch'?1:0))return
        if(id==='sart' || id==='two_back'){
          if(document.querySelector('.arena')?.dataset.phase!=='遮罩')throw Error(id+' missing mask')
        }
        send(actual)
        if(id!=='sart')send(actual==='ArrowLeft'?'ArrowRight':'ArrowLeft')
      },start+delay)
      setTimeout(()=>{
        const value=parseFloat(document.querySelector('.sweep-timer')?.style.getPropertyValue('--sweep'))
        if(Math.abs(value-.75)>.05 || !Number.isFinite(value))throw Error(id+' timer: '+value)
      },start+opts.window*.75)
      if(opts.window!==interval)setTimeout(()=>{
        if(document.querySelector('.arena')?.dataset.phase!=='空屏')throw Error(id+' missing blank')
        if(document.querySelector('.sweep-timer'))throw Error('空屏不应有计时器')
        send('ArrowLeft')
      },start+opts.window+110)
    })
  },params)
  const elapsed=params.duration+params.lead+80
  if(practice && id==='sart'){
    await run(params.lead+370)
    await snap('digit')
    await run(elapsed-params.lead-370)
  }else if(form==='A' && mode!=='same'){
    const sample=preferSample(id,params)
    await run(sample)
    const status=await page.locator('.live-feedback').innerText()
    assert.doesNotMatch(status,/已完成|剩余|第.*题|\//)
    assert.match(status,/答对/)
    assert.match(status,/答错/)
    assert.ok(Number(await page.locator('progress').getAttribute('value'))>0)
    await snap('live-'+id)
    await run(elapsed-sample)
  }else await run(elapsed)
  await waitForm()
  if (errors.length)throw Error(errors[0])
}
function preferSample(id,params){
  return params.lead+params.interval*4+(id==='two_back'?900:760)
}

async function read(form){
  const practice=form==='practice'
  const passage=texts(form)
  await run(2000)
  for(const [i,p] of passage.paragraphs.entries()){
    await see(p)
    await run(8000)
    await click(i===passage.paragraphs.length-1?'读完了':'下一段')
    if(i>0){
      await see(tasks.reading.probe)
      await run(3200)
      await page.getByText(tasks.reading.options[i],{exact:true}).click()
      await click('继续')
    }
  }
  for(const [i,q] of passage.questions.entries()){
    await see(q.question)
    await run(5200)
    assert.ok(!(await readout()).includes(passage.paragraphs[0]))
    await page.locator('.quiz label').nth('ABCD'.indexOf(q.answer)).click()
    await click('提交答案')
    if(i===passage.questions.length-1)break
    await page.locator('.quiz [role=status]').waitFor()
    if(i===2 && form==='A'){
      assert.doesNotMatch(await page.locator('.quiz').innerText(),/已完成|剩余|第.*题|\//)
      await snap('quiz')
    }
    await run(1700)
    await click('下一题')
  }
  await waitForm()
}
async function task(id,form,check=false,nextId){
  await page.getByRole('heading',{name:tasks[id].title,exact:true}).waitFor()
  await run(form==='A'?1200:6500)
  await click('开始正式作答')
  if(check && id==='flanker'){
    await run(2500)
    await page.evaluate(()=>window.dispatchEvent(new Event('blur')))
    await see('本项已中断')
    await click('退出评估')
    await page.reload()
    const s=await session()
    assert.equal(s.issues.at(-1).reason,'切出页面')
    assert.deepEqual(Object.keys(s.results),['sart'])
    assert.equal(await page.locator('.outline .completed').count(),1)
    await see('待重测')
    await snap('task-status')
    await click('继续评估')
    await click('开始正式作答')
  }
  if(id==='reading')await read(form)
  else await timed(id,form,check&&id==='switch'?'same':'normal')
  if(check && id==='switch'){
    await see('这项只使用了一个方向键')
    await click('已理解，保留记录')
  } else {
    await page.locator('.task-summary').waitFor()
    const numbers=(await page.locator('.result-totals b').allTextContents()).map(parseFloat)
    assert.equal(numbers[0]+numbers[1],id==='two_back'?16:id==='switch'?22:id==='reading'?6:trials(form,id).length)
    if(form==='A' && id==='flanker'){
      await page.locator('.mistake-list summary').click()
      await snap('task-summary')
    }
    await run(3000)
    const next=(await session()).results
    const grid=page.locator('.task-summary .checklist')
    assert.equal(await grid.locator('.task-tile').count(),6)
    assert.equal(await grid.locator('.task-done:disabled').count(),Object.keys(next).length)
    assert.equal(await grid.locator('.just-done .task-circle svg path').evaluate(el=>getComputedStyle(el).animationName),'write')
    if(nextId){
      await grid.locator('.task-tile').nth(ids.indexOf(nextId)).click()
      assert.equal(await grid.locator('[aria-pressed=true] strong').innerText(),tasks[nextId].title)
      assert.deepEqual((await session()).results,next)
    }
    if(form==='B'&&id==='two_back')await snap('next-task')
    await click(Object.keys(next).length===3?'开始休息':Object.keys(next).length===6?'完成评估':'进入下一项')
  }
  const result=(await session()).results[id]
  assert.ok(result,id+' missing')
  const m=result.metrics
  if(id==='sart')assert.deepEqual([m.omission,m.commission],[0,0])
  if(id==='two_back')assert.equal(m.balanced,100)
  if(id==='switch')assert.equal(m.aHit+m.bHit,check?result.sequence.slice(1).filter(t=>t.answer==='left').length:22)
  if(id==='flanker')assert.deepEqual([m.aHit,m.bHit],[14,form==='A'||form==='B'?8:11])
  if(id==='search')assert.deepEqual([m.aHit,m.bHit,m.aFalse,m.bFalse],[4,4,0,0])
  if(id==='reading'){
    assert.equal(m.correct,6)
    assert.ok(m.readMs>23900 && m.readMs<24800,'纯阅读计时 '+m.readMs)
    assert.deepEqual(result.data.probes,tasks.reading.options.slice(1))
  }
  if(Object.keys((await session()).results).length===3){
    await see('中场休息')
    if(form==='A')await click('跳过休息')
    else{await run(10300);await click('进入后半程')}
  }
  console.log(form,id,'ok')
}
async function checkHint(selector,visible){
  await page.waitForFunction(([selector,visible])=>{
    const card=document.querySelector(selector)
    const alpha=part=>Number(getComputedStyle(card.querySelector(part)).opacity)
    return alpha('img')===Number(!visible)&&alpha('.goal-description')===Number(visible)
  },[selector,visible],{polling:50})
}
async function checkCards(){
  const card=page.locator('.goal').first()
  const selector='.goal:first-child'
  await page.mouse.move(0,0)
  await checkHint(selector,false)
  const box=await card.boundingBox()
  await card.hover()
  await checkHint(selector,true)
  assert.equal((await card.boundingBox()).height,box.height)
  assert.match(await card.innerText(),/吸气.*呼气/)
  await snap('training-hover')
  await page.mouse.move(0,0)
  await checkHint(selector,false)
  await page.keyboard.press('Tab')
  await card.locator('input').focus()
  await checkHint(selector,true)
  await page.keyboard.press('ArrowDown')
  await checkHint('.goal:nth-child(2)',true)
  await card.click()
  await checkHint(selector,true)
  await page.mouse.move(0,0)
  await checkHint(selector,false)
  assert.equal(await page.locator('.trained').count(),0)
  assert.equal(await state(adminStorageKey),null)
}
async function checkLoading(){
  const sample=await browser.newPage({viewport:{width:1280,height:760}})
  sample.setDefaultTimeout(4000)
  try{
    const html=await readFile('index.html','utf8')
    // Only the bytes before the bundled script have arrived.
    await sample.setContent(html.slice(0,html.lastIndexOf('<script>')))
    const fill=sample.locator('.boot .progress-bar-fill')
    assert.deepEqual(await fill.evaluate(el=>{
      const style=getComputedStyle(el)
      return [style.height,style.animationName,style.animationDuration]
    }),['4px','progress-fill, progress-shimmer','2s, 1.5s'])
    await fill.evaluate(el=>el.getAnimations().forEach(a=>{a.pause();a.currentTime=1000}))
    const fraction=await fill.evaluate(el=>el.offsetWidth/el.parentElement.offsetWidth)
    assert.ok(Math.abs(fraction-.5)<.02)
    await sample.screenshot({path:folder+'/loading.png'})
    await sample.emulateMedia({reducedMotion:'reduce'})
    assert.ok(await fill.evaluate(el=>getComputedStyle(el).animationName==='none'&&el.offsetWidth===el.parentElement.offsetWidth))
    await sample.emulateMedia({reducedMotion:'no-preference'})
    // Split a single embedded illustration out of the test copy to control delivery.
    const [source]=html.match(/data:image\/webp;base64,[A-Za-z0-9+/=]+/)
    const imageRequest=Promise.withResolvers()
    await sample.route('https://loading.test/**',route=>{
      const path=new URL(route.request().url()).pathname
      if(path==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:html.replace(source,'/delayed.webp')})
      if(path==='/delayed.webp')return imageRequest.resolve(route)
      return route.abort()
    })
    await sample.goto('https://loading.test/',{waitUntil:'domcontentloaded'})
    await sample.locator('.focus-choices').waitFor()
    assert.equal(await sample.locator('.boot').count(),0)
    await sample.waitForFunction(()=>document.querySelectorAll('.art-slot .progress-bar').length===1)
    const pending=sample.locator('.art-slot:has(.progress-bar)')
    const pos=await pending.boundingBox()
    const img=await pending.locator('img').elementHandle()
    await sample.screenshot({path:folder+'/image-loading.png',animations:'disabled'})
    await (await imageRequest.promise).fulfill({contentType:'image/webp',body:Buffer.from(source.split(',')[1],'base64')})
    await sample.locator('.progress-bar').waitFor({state:'detached'})
    assert.ok(await img.isVisible())
    assert.deepEqual(await img.evaluate(el=>{const {x,y,width,height}=el.parentElement.getBoundingClientRect();return {x,y,width,height}}),pos)
    await img.dispatchEvent('error')
    await sample.locator('.art-slot>svg').waitFor()
    assert.equal(await sample.locator('.progress-bar').count(),0)
  }finally{await sample.close()}
}
async function checkTouch(){
  const phone=await browser.newPage({hasTouch:true,isMobile:true,viewport:{width:360,height:800},reducedMotion:'reduce'})
  phone.setDefaultTimeout(4000)
  try{
    await phone.goto(url)
    await phone.locator('.goal>label').nth(1).tap()
    await phone.locator('.focus-task button').nth(3).tap()
    await phone.getByRole('button',{name:'关闭'}).tap()
    assert.equal(await phone.locator('.goal input:checked').getAttribute('value'),'flanker')
    await phone.screenshot({path:folder+'/focus-touch.png',fullPage:true})
    assert.ok(await phone.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await phone.getByLabel('管理员入口').tap()
    await phone.locator('dialog input').fill('admin')
    await phone.locator('dialog .primary').tap()
    await phone.locator('nav button').nth(1).tap()
    const cards=phone.locator('.goal')
    for(let i=0;i<6;i++){
      const target=cards.nth(i)
      const height=(await target.boundingBox()).height
      await target.tap()
      assert.equal(await target.locator('input').isChecked(),true)
      const visible=await cards.evaluateAll(nodes=>nodes.filter(node=>getComputedStyle(node.querySelector('.goal-description')).opacity==='1').length)
      assert.equal(visible,1)
      assert.equal(await target.locator('img').evaluate(node=>getComputedStyle(node).opacity),'0')
      assert.equal((await target.boundingBox()).height,height)
      assert.ok(await target.locator('.goal-description').evaluate(el=>el.scrollHeight<=el.clientHeight+1))
    }
    assert.equal(await phone.locator('.trained').count(),0)
    await phone.screenshot({path:folder+'/training-touch.png',fullPage:true})
    await cards.nth(2).tap()
    await phone.locator('.primary').tap()
    for(let i=1;i<=16;i++)await phone.getByRole('button',{name:String(i),exact:true}).tap()
    await phone.reload()
    await phone.locator('nav button').nth(1).tap()
    await cards.nth(2).locator('.trained').waitFor()
    assert.ok(await phone.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await phone.screenshot({path:folder+'/trained-touch.png',fullPage:true})
  }finally{await phone.close()}
}
async function checkAdmin(){
  const user=await state()
  await click('日常训练')
  await see('先在两个不同日期完成 A、B 评估，再选择一个训练方向。')
  await click('管理员入口')
  await snap('access')
  const code=page.locator('dialog input')
  assert.ok(await code.evaluate(el=>el===document.activeElement))
  await code.fill('ADMIN')
  await code.press('Enter')
  await see('访问码不正确，请重试。')
  assert.equal(await code.evaluate(el=>getComputedStyle(el).animationDuration),'0.5s')
  await code.fill('admin')
  await code.press('Enter')
  adminActive=true
  await see('管理员')
  await snap('admin-train')
  assert.equal(await page.locator('.goal').count(),6)
  await checkCards()
  await click('开始练习')
  await see('自然呼吸')
  const ink=()=>page.locator('.breath canvas').evaluate(el=>{
    const pixels=el.getContext('2d').getImageData(0,0,el.width,el.height).data
    let n=0
    for(let i=3;i<pixels.length;i+=4)if(pixels[i]>240)n++
    return n
  })
  await run(400)
  await see('吸气')
  const small=await ink()
  await snap('inhale')
  await run(3900)
  await see('呼气')
  assert.ok(small>0 && await ink()>2*small)
  await snap('exhale')
  await run(5500)
  assert.ok(await ink()<1.2*small)
  await click('退出练习')
  assert.equal(await page.locator('.trained').count(),0)
  await alternateTraining(true)
  await snap('training-done')
  assert.equal((await state(adminStorageKey)).logs.length,5)
  assert.equal((await state(adminStorageKey)).plan,undefined)
  await click('基线评估')
  await page.getByText(goals[1],{exact:true}).first().click()
  await page.mouse.move(0,0)
  await snap('focus-admin')
  await enter('A','switch')
  await page.getByRole('heading',{name:tasks.switch.title}).waitFor()
  await page.locator('.task-heading select').selectOption('search')
  await click('退出评估')
  await page.reload()
  await click('继续评估')
  await page.getByRole('heading',{name:tasks.search.title}).waitFor()
  await click('退出评估')
  await click('另开一次初测')
  for(let i=1;i<=2;i++){
    await enter('A')
    await snap('rules')
    for(const id of ids)await task(id,'A')
    await page.getByText('全程顺利',{exact:true}).click()
    await click('查看报告')
    await see('第 '+i+' 次初测')
    if(i===1)await click('再测一次')
  }
  const history=page.getByLabel('测试记录')
  assert.equal(await history.locator('option').count(),2)
  await history.selectOption('0')
  await see('第 1 次初测')
  await click('退出管理模式')
  adminActive=false
  await click('基线评估')
  assert.deepEqual(await state(),user)
  await click('继续评估')
  await see('已完成 1 / 6 项')
  await click('另开一轮补测')
  await page.getByRole('heading',{name:tasks.flanker.title}).waitFor()
  console.log('Admin: six activities, repeat attempts, isolated storage, resume passed')
}
try {
  await checkLoading()
  await page.clock.install({time:new Date('2026-12-14T09:00:00+08:00')})
  await page.clock.pauseAt(new Date('2026-12-14T09:01:00+08:00'))
  await page.goto(url)
  await snap('home')
  const strokes=page.locator('.brand .handwriting path')
  assert.deepEqual(await strokes.evaluateAll(xs=>xs.map(x=>getComputedStyle(x).animationDelay)),['0s','1s'])
  const card=page.locator('.goal').first()
  assert.equal(await page.locator('.outline,.task-tile').count(),0)
  assert.equal(await page.locator('.focus-choices .goal').count(),6)
  for(const [i,id] of ids.entries()){
    const choice=page.locator('.goal').nth(i)
    assert.equal(await choice.locator('strong').innerText(),goals[i])
    assert.equal(await choice.locator('.focus-task>label').evaluate(el=>el.firstChild.data),tasks[id].title)
    assert.equal(await choice.locator('input').getAttribute('value'),id)
  }
  const top=(await card.boundingBox()).y
  await card.hover()
  await page.waitForFunction(y=>document.querySelector('.goal').getBoundingClientRect().y===y-4,top,{polling:50})
  await page.locator('.focus-task>label').nth(4).click()
  assert.equal(await page.locator('.goal input:checked').getAttribute('value'),'switch')
  await card.locator('strong').click()
  assert.equal(await card.locator('input').isChecked(),true)
  assert.equal(await card.locator('.tick').evaluate(el=>getComputedStyle(el,'::after').transitionDuration),'0.2s')
  assert.equal(await page.locator('.task-done').count(),0)
  await pReduceMotion(true)
  assert.equal(await card.locator('.tick').evaluate(el=>getComputedStyle(el,'::after').transitionDuration),'0s')
  assert.equal((await card.boundingBox()).y,top)
  await page.mouse.move(0,0)
  await click('切换到浅米黄')
  await page.reload()
  assert.equal(await page.locator('html').getAttribute('data-theme'),'cream')
  assert.equal(await page.locator('html').evaluate(el=>getComputedStyle(el).backgroundImage),'none')
  await snap('cream')
  await click('切换到浅灰蓝')
  await pReduceMotion(false)
  await page.setViewportSize({width:390,height:844})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await snap('home-phone')
  await page.setViewportSize({width:1366,height:820})
  await page.locator('.goal>label').nth(1).click()
  for(const id of ids){
    await page.locator('.focus-task button').nth(ids.indexOf(id)).click()
    assert.equal(await page.locator('dialog h2').innerText(),tasks[id].title)
    await page.locator('dialog .primary').click()
    if(id==='reading')await read('practice')
    else await timed(id,'practice',id==='sart'?'normal':'wrong')
    await see('练习完成')
    if(id==='sart')await see('练习全部答对了。')
    else if(id!=='reading')await see('再看一下这 1 题')
    await click('返回首页')
    assert.equal(await page.locator('.focus-task .tried').count(),ids.indexOf(id)+1)
    assert.equal(await page.locator('.completed').count(),0)
    assert.equal(await page.locator('.goal input:checked').getAttribute('value'),'flanker')
  }
  assert.equal(await state(),null)
  await enter('A')
  await task('sart','A')
  await page.clock.fastForward((await session()).deadline-(await page.evaluate(()=>Date.now()))-4000)
  await click('开始正式作答')
  await run(4150)
  await see('已完成 1 / 6 项')
  assert.deepEqual(Object.keys((await session()).results),['sart'])
  await page.reload()
  await click('继续评估')
  await see('已完成 1 / 6 项')
  await click('另开一轮补测')
  await page.getByRole('heading',{name:tasks.flanker.title}).waitFor()
  await click('退出评估')
  await checkAdmin()
  await page.evaluate(k=>localStorage.removeItem(k),storageKey)
  await page.reload()
  for (const form of forms) {
    if(form==='B'||form==='D'){
      await click('基线评估')
      assert.equal(await button('开始评估').count(),0)
      assert.equal(await page.locator('.outline .completed').count(),6)
      await page.clock.fastForward(86400000)
      await page.reload()
    }
    const order=form==='B'?['reading','two_back','switch','flanker','sart','search']:ids
    const focus=form==='C'?5:1
    await enter(form,order[0],focus)
    for(const [i,id] of order.entries()) await task(id,form,form==='A',order[i+1])
    if(form==='A'){
      await page.getByText('规则没理解',{exact:true}).click()
      await page.locator('.affected label').nth(4).click()
      await click('保存并重测')
      assert.equal(Object.keys((await session()).results).length,5)
      await task('switch',form)
    }
    await page.getByText('全程顺利',{exact:true}).click()
    await run(4500)
    await click('查看报告')
    await page.locator('.metric').first().waitFor()
    const highlight=await page.locator('.highlights p').first().innerText()
    assert.ok(highlight.includes(goals[focus])&&highlight.includes(tasks[ids[focus]].title))
    if(form==='C')assert.equal((await state()).plan.goal,0)
    assert.equal(await page.locator('.metric h3').count(),7)
    assert.equal(await page.locator('.breakdown').count(),7)
    assert.equal(await page.locator('.bar-track').count(),11)
    assert.doesNotMatch(await readout(),/只与自己的历史记录比较|四套题本的题量/)
    const s=await session()
    console.log('simulated elapsed including survey + breaks + report review (seconds)',(s.completed-s.start)/1000)
    assert.ok(s.completed-s.start<420000)
    if(form==='A'){
      await snap('report-a')
      assert.ok((await readout()).includes('该按时跟上了 24 / 24 次。'))
      assert.equal((await session()).results.sart.data.length,36)
    }
    if(form==='B'){
      await click('选择训练')
      await snap('train')
      await alternateTraining()
      await page.locator('.goal').nth(0).click()
      await click('选定并开始')
      for(let i=0;i<3;i++){
        for(let t=0;t<20;t++)await run(1010)
        await click('走神后回来了')
      }
      await click('结束本轮训练')
      await click('结束本轮')
      await page.clock.fastForward(28*86400000)
    }
    if(form==='C')await see('初步观察')
    if(form==='D'){
      await snap('report-d')
      await page.locator('.metric').nth(2).getByRole('button',{name:'数据明细'}).click()
      await page.locator('.metric').nth(2).locator('table').waitFor()
      assert.equal(await page.locator('.metric').nth(2).locator('tbody tr').nth(1).locator('td').last().textContent(),'11 / 14')
      await page.pdf({path:folder+'/report.pdf',preferCSSPageSize:true})
      await page.setViewportSize({width:390,height:844})
      await snap('report-phone')
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    }
    assert.deepEqual(errors,[])
  }
  await checkTouch()
  console.log('A/B/C/D + retests + training + touch passed')
} catch(e){
  console.log((await readout()).slice(0,400))
  await snap('failure')
  throw e
} finally {await browser.close()}

async function pReduceMotion(enabled){
  await page.emulateMedia({reducedMotion:enabled?'reduce':'no-preference'})
  const styles=await page.locator('.brand .handwriting path').evaluateAll(xs=>xs.map(el=>getComputedStyle(el).animationName))
  assert.deepEqual(styles,enabled?['none','none']:['write','write'])
}
