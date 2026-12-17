// Browser-side virtual time only. The shipped HTML has no answer bot or fast mode.
import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { pathToFileURL } from 'node:url'
import { mkdir, readFile } from 'node:fs/promises'
import { ids, forms, tasks, texts, trials, goals, feedbackMs } from '../src/bank.ts'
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
const readout=async()=>page.locator('body').innerText()

async function alternateTraining(admin=false){
  for(const index of [1,2,3,4,5]){
    await page.locator('.goal').nth(index).click()
    await click(admin?'开始练习':'选定并开始')
    assert.equal(await page.locator('.sweep-timer').count(),0)
    if(index===1){
      for(let row=0;row<24;row++){
        const field=await page.locator('.symbols').innerText()
        if(field.includes('★ ●')){
          await run(180)
          await page.keyboard.press('Space')
        }else await run(1800)
        await run(feedbackMs)
      }
    }else if(index===2){
      for(let i=1;i<=16;i++){
        await run(180)
        await click(String(i))
        await run(feedbackMs)
      }
    }else if(index===3){
      for(let i=0;i<6;i++){
        for(let k=0;k<3;k++)await run(950)
        const answer=await page.locator('.digit').innerText()
        for(let k=0;k<2;k++)await run(950)
        await run(180)
        await click(answer)
        await run(feedbackMs)
      }
    }else if(index===4){
      for(let i=0;i<16;i++){
        await run(180)
        const attrs=await page.locator('.training-shape').getAttribute('class')
        const cue=await page.locator('.exercise h2').innerText()
        await click(cue==='看形状'?(attrs.includes('round')?'圆形':'方形'):(attrs.includes('solid')?'实心':'空心'))
        await run(feedbackMs)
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
    await click('结束本轮训练')
    await click('结束本轮')
  }
}

async function enter(first='sart',focus=1) {
  await page.getByText(goals[focus],{exact:true}).first().click()
  assert.match(await page.locator('.focus-summary').innerText(),new RegExp(tasks[ids[focus]].title))
  await click('开始评估')
  await page.clock.fastForward(480000)
  assert.equal(await page.locator('.budget').count(),0)
  assert.equal(await page.locator('.segments').count(),4)
  for(const i of [0,1,2,3])await page.locator('.segments').nth(i).locator('label').nth(1).click()
  await page.locator('.measure select').selectOption(first)
  if(first==='switch')await snap('survey')
  await click('进入第一项')
  assert.equal((await session()).goal,focus)
  assert.equal((await session()).selected,first)
}

// Seek the real CSS animation independently of the virtual task clock.
async function checkEffect(verdict,name) {
  const samples=await page.evaluate(verdict=>{
    const html=document.documentElement
    const ink=document.querySelector('.question-ink')
    const target=verdict==='correct'?html:ink
    const type=verdict==='correct'?'grass':'nudge'
    const animation=target.getAnimations().find(a=>a.animationName===type)
    if(!animation)throw Error('Missing feedback animation: '+type)
    animation.pause()
    return [0,77,192,309,55].map(ms=>{
      animation.currentTime=ms
      return {bg:getComputedStyle(html).backgroundColor,ink:getComputedStyle(ink).color,
        offset:getComputedStyle(ink).translate}
    })
  },verdict)
  const base=await page.locator('html').getAttribute('data-theme')==='cream'?'rgb(244, 239, 222)':'rgb(224, 229, 236)'
  assert.equal(samples[0].bg,base)
  if(verdict==='correct'){
    assert.equal(samples[1].bg,'rgb(164, 223, 120)')
    const channels=c=>c.match(/\d+/g).map(Number)
    const middle=channels(samples[2].bg)
    const start=channels(base)
    channels(samples[1].bg).forEach((n,i)=>assert.ok(Math.abs(middle[i]-(n+start[i])/2)<2))
    assert.equal(samples[3].bg,base)
  }else{
    assert.ok(samples.every(s=>s.bg===base && s.ink==='rgb(196, 37, 54)'))
    assert.notEqual(samples[1].offset,samples[2].offset)
  }
  await page.screenshot({path:folder+'/'+name+'.png'})
}

async function timed(id,form,mode='normal') {
  const list=trials(form,id)
  const cfg=tasks[id]
  const practice=form==='practice'
  const arena=page.locator('.arena')
  await arena.waitFor()
  // Synthetic timestamps use the same clock as the app. No changes to production code.
  await page.evaluate(()=>{
    const root=document.querySelector('.arena')
    const observer=new MutationObserver(()=>{
      if(root.dataset.phase==='题目')window.onset=performance.now()
    })
    observer.observe(root,{attributes:true,attributeFilter:['data-phase']})
    window.sendKey=(code,flags={})=>{
      const event=new KeyboardEvent('keydown',{code,key:code,bubbles:true,cancelable:true,...flags})
      Object.defineProperty(event,'timeStamp',{value:performance.now()})
      document.dispatchEvent(event)
    }
  })
  const send=code=>page.evaluate(code=>window.sendKey(code),code)
  const waitUntil=async ms=>{
    const age=await page.evaluate(()=>performance.now()-window.onset)
    assert.ok(Number.isFinite(age)&&age<=ms,id+' onset '+age+' ms, expected by '+ms)
    await run(Math.round(ms-age))
  }
  await run(prepareMs+beginMs+60)
  let mistakes=0
  for(const [i,t] of list.entries()){
    if(i>0 && t.position===1){
      assert.equal(await arena.getAttribute('data-phase'),'重新开始记')
      await run(tasks.two_back.between_blocks_ms)
    }
    const number=await arena.evaluate((root,{id,t,i})=>{
      const check=(cond,msg)=>{if(!cond)throw Error(id+' '+i+' '+msg)}
      check(root.dataset.phase==='题目','未显示题目：'+root.dataset.phase)
      check(!document.querySelector('.arena .sweep-timer,.test-bar .budget'),'题目和整轮均无倒计时')
      check(!root.querySelector('.scoreline,.verdict,[data-feedback]'),'不显示旧反馈')
      check(!/已完成|剩余|答对|答错|第.*题|\//.test(root.querySelector('.live-feedback').innerText),'只保留按键和进度')
      check(root.querySelector('progress').value===i,'题目进度')
      check(getComputedStyle(document.documentElement).animationName==='none','绿底未复原')
      if(id==='sart'){
        const number=Number(root.querySelector('.digit').textContent)
        check(number>0,'数字')
        check(!root.querySelector('.sart-guide')&&!/按一次|不按，等下一个/.test(root.innerText),'不得提示操作')
        check(parseFloat(getComputedStyle(root.querySelector('.digit')).fontSize)>=76,'数字字号')
        return number
      }
      if(id==='flanker')check(root.querySelector('.arrows').getAttribute('aria-label')===t.arrows,'箭头')
      if(id==='search')check(root.querySelectorAll('.search-grid svg').length===t.size,'字形个数')
      if(id==='two_back')check(root.querySelector('.digit').textContent===t.letter,'字母')
      if(id==='switch'){
        check(root.innerText.includes(t.rule==='magnitude'?'比大小':'看单双'),'规则')
        check([...root.querySelectorAll('.rule>span')].every(el=>el.offsetHeight<parseFloat(getComputedStyle(el).fontSize)*2),'左右提示不换行')
      }
    },{id,t,i})
    if(id==='sart')t.answer=String(number).includes('3')?'hold':'press'
    const key=id==='sart'?'Space':t.answer==='left'?'ArrowLeft':'ArrowRight'
    const other=key==='ArrowLeft'?'ArrowRight':'ArrowLeft'
    const bad=mode==='wrong' && i===(id==='two_back'?2:id==='switch'?1:0)
    let actual=mode==='same'?'ArrowLeft':key
    if(bad||(id==='flanker'&&!practice&&t.condition==='opposite'&&mistakes<6)){
      actual=other
      mistakes++
    }
    // Too early, repeated, modified and too closely spaced keystrokes are all ignored.
    await send(key)
    await waitUntil(125)
    await send(key)
    await waitUntil(315)
    await page.evaluate(key=>{
      window.sendKey(key,{repeat:true})
      window.sendKey(key,{ctrlKey:true})
    },key)
    assert.equal(await arena.getAttribute('data-phase'),'题目')
    if(practice && !i)await snap('live-'+id)
    if(!t.answer || t.answer==='hold'){
      if(!t.answer)await send(key)
      await waitUntil(Math.floor(cfg.window_ms*.75))
      assert.equal(await arena.getAttribute('data-phase'),'遮罩')
      await waitUntil(cfg.window_ms+36)
      if(!t.answer)continue
    }else{
      const delay=id==='sart'?(practice&&i===0?380:615):id==='two_back'?810:
        400+(t.condition==='opposite'?90:0)+(t.size===16?155:0)+(t.transition==='switch'?50:0)
      await waitUntil(delay)
      if(id==='sart'&&delay>=cfg.digit_ms)assert.equal(await arena.getAttribute('data-phase'),'遮罩')
      if(id!=='sart'&&i===(id==='two_back'?2:0)){
        const before=await arena.locator('.stimulus').innerHTML()
        await page.clock.fastForward(620000)
        assert.equal(await arena.getAttribute('data-phase'),'题目')
        assert.equal(await arena.locator('progress').getAttribute('value'),String(i))
        assert.equal(await arena.locator('.stimulus').innerHTML(),before)
        if(practice&&id==='two_back')await snap('comparison-waits')
      }
      await send(actual)
      await send(id==='sart'?key:other)
    }
    const verdict=actual!==key?'wrong':'correct'
    assert.equal(await arena.getAttribute('data-phase'),'反馈')
    assert.equal(await arena.locator('.answer-cue').getAttribute('data-feedback'),verdict)
    assert.equal(await arena.locator('.sweep-timer').count(),0)
    assert.equal(await arena.locator('progress').getAttribute('value'),String(i+1))
    if(id==='sart'||id==='two_back')assert.equal(await arena.locator('.digit').innerText(),String(number??t.letter))
    if(practice && (verdict==='wrong'||(id==='sart'&&i===0)))await checkEffect(verdict,id+'-'+verdict)
    if(i===0){
      await run(250)
      await send(key)
      assert.equal(await arena.getAttribute('data-phase'),'反馈')
      await run(feedbackMs-250+(t.answer==='hold'?0:36))
    }else await run(feedbackMs+(t.answer==='hold'?0:36))
  }
  await page.locator('.instructions,.report').first().waitFor()
  if(errors.length)throw Error(errors[0])
}

async function read(form,nearDeadline=false){
  const practice=form==='practice'
  const passage=texts(form)
  await run(1750)
  for(const [i,p] of passage.paragraphs.entries()){
    await see(p)
    await run(8000)
    await click(i===passage.paragraphs.length-1?'读完了':'下一段')
    if(!practice && i>0){
      await see(tasks.reading.probe)
      await run(3200)
      await page.getByText(tasks.reading.options[i],{exact:true}).click()
      assert.equal(await page.locator('[data-feedback]').count(),0)
    }
  }
  for(const [i,q] of passage.questions.entries()){
    await see(q.question)
    const final=nearDeadline && i===passage.questions.length-1
    if(final){
      await page.clock.fastForward(610000)
      await see(q.question)
    }else await run(5200)
    assert.ok(!(await readout()).includes(passage.paragraphs[0]))
    const buttons=page.locator('.quiz fieldset button')
    const index=('ABCD'.indexOf(q.answer)+Number(practice||final))%4
    assert.equal(await button('提交答案').count(),0)
    if(i===2)await snap('quiz')
    await buttons.nth(index).click()
    await buttons.nth((index+1)%4).evaluate(b=>b.click())
    assert.equal(await page.locator('.quiz .chosen b').textContent(),'ABCD'[index])
    const verdict=practice||final?'wrong':'correct'
    assert.equal(await page.locator('.quiz .answer-cue').getAttribute('data-feedback'),verdict)
    if(i===0)await checkEffect(verdict,'reading-'+verdict)
    await run(feedbackMs)
  }
  await page.locator('.instructions,.report').first().waitFor()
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
  const nearDeadline=id==='reading'&&adminActive&&(await state(adminStorageKey)).series.filter(s=>s.completed).length===1
  if(id==='reading')await read(form,nearDeadline)
  else await timed(id,form,check&&id==='switch'?'same':'normal')
  const saved=await session()
  if(Object.keys(saved.results).length===6){
    await page.locator('.report').waitFor()
    assert.ok(saved.completed)
    assert.deepEqual(saved.post,[])
    assert.equal(saved.summary,undefined)
    if(nearDeadline){
      assert.equal(saved.deadline,undefined)
      assert.ok(saved.results.reading.data.answerMs.at(-1)>=610000)
      await page.locator('.records-toggle').click()
      await run(400)
      const details=page.locator('.metric').nth(6)
      await details.getByRole('button',{name:'数据明细'}).click()
      await details.locator('.mistake-list summary').click()
      const row=await details.locator('.mistake-list tbody td').allTextContents()
      assert.equal(row[1],texts(form).questions.at(-1).question)
      assert.equal(row[3],texts(form).questions.at(-1).answer)
    }
  }else{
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
    if(check&&id==='two_back')await snap('next-task')
    await click(Object.keys(next).length===3?'开始休息':'进入下一项')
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
    assert.equal(m.correct,nearDeadline?5:6)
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
    await phone.locator('.check-in').waitFor()
    await phone.screenshot({path:folder+'/check-in-touch.png'})
    await phone.getByRole('button',{name:'稍后再说'}).tap()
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
    for(let i=1;i<=16;i++){
      await phone.waitForTimeout(160)
      await phone.getByRole('button',{name:String(i===1?2:i),exact:true}).tap()
      if(i===1){
        assert.equal(await phone.locator('.answer-cue').getAttribute('data-feedback'),'wrong')
        assert.deepEqual(await phone.locator('.question-ink').evaluate(el=>[getComputedStyle(el).animationName,getComputedStyle(el).color]),['none','rgb(196, 37, 54)'])
        await phone.getByRole('button',{name:'1',exact:true}).tap()
      }
      await phone.waitForTimeout(feedbackMs+25)
    }
    assert.match(await phone.locator('.success').innerText(),/错点 1 次/)
    await phone.reload()
    await phone.locator('nav button').nth(1).tap()
    await cards.nth(2).locator('.trained').waitFor()
    assert.ok(await phone.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await phone.screenshot({path:folder+'/trained-touch.png',fullPage:true})
    const reset=phone.getByRole('button',{name:'一键清除数据'})
    await reset.tap()
    await phone.locator('.reset-notice').waitFor()
    const notice=await phone.locator('.reset-notice').boundingBox()
    assert.ok(notice.y+notice.height<=(await phone.locator('.focus-choices').boundingBox()).y)
    await phone.screenshot({path:folder+'/reset-touch.png'})
    assert.ok(await reset.isDisabled())
    await phone.getByRole('button',{name:'撤销'}).tap()
    await cards.nth(2).locator('.trained').waitFor()
  }finally{await phone.close()}
}
async function checkReset(user){
  const before=await state(adminStorageKey)
  const theme=await page.locator('html').getAttribute('data-theme')
  const reset=button('一键清除数据')
  assert.ok(await reset.isEnabled())
  await snap('reset-report')
  await reset.click()
  await see('管理员数据已清除')
  await see('你最想改善什么？')
  assert.equal(await state(adminStorageKey),null)
  assert.equal(await page.locator('.goal input:checked').count(),0)
  assert.ok(await reset.isDisabled())
  assert.deepEqual(await state(),user)
  assert.equal(await page.locator('html').getAttribute('data-theme'),theme)
  await page.screenshot({path:folder+'/reset.png',animations:'disabled'})
  for(const width of [320,390,768,910]){
    await page.setViewportSize({width,height:820})
    const right=await page.locator('.help').evaluate(el=>el.getBoundingClientRect().right)
    assert.ok(right<=width-8,'管理员顶栏溢出 '+width+': '+right)
  }
  await page.setViewportSize({width:1366,height:820})
  await click('撤销')
  await page.locator('.report').waitFor()
  assert.equal(await page.getByLabel('测试记录').locator('option').count(),2)
  assert.deepEqual(await state(adminStorageKey),before)
  await reset.click()
  await run(10050)
  assert.equal(await button('撤销').count(),0)
  await page.reload()
  await see('管理员')
  assert.equal(await state(adminStorageKey),null)
  await click('个人报告')
  await button('随机生成').waitFor()
  assert.equal(await page.locator('.style-card').count(),0)
  assert.ok(await button('开始初测').isEnabled())
  await click('日常训练')
  assert.equal(await page.locator('.trained,.logitem').count(),0)
  await click('基线评估')
  await enter('search')
  await click('退出评估')
  const current=await state(adminStorageKey)
  assert.equal(current.series.length,1)
  assert.equal(current.series[0].selected,'search')
  assert.deepEqual(current.logs,[])
  await reset.click()
  await page.locator('.focus-task button').first().click()
  await click('试练 6 题')
  await timed('sart','practice')
  await click('返回首页')
  const practice=()=>page.evaluate(k=>sessionStorage.getItem(k+'.tried'),adminStorageKey)
  assert.equal(await practice(),'sart')
  await page.locator('.goal>label').first().click()
  await click('开始评估')
  await page.locator('.segments label').first().click()
  await reset.click()
  assert.equal(await practice(),null)
  assert.equal(await page.locator('.focus-task .tried,.measure').count(),0)
  await click('撤销')
  assert.equal(await practice(),'sart')
  assert.equal(await page.locator('.focus-task .tried').count(),1)
  await reset.click()
  await page.locator('.goal>label').nth(1).click()
  assert.equal(await button('撤销').count(),0)
  await click('开始评估')
  assert.equal(await page.locator('.segments input:checked').count(),0)
  await reset.click()
  await click('关闭提示')
  assert.equal(await state(adminStorageKey),null)
  assert.equal(await practice(),null)
  assert.deepEqual(await state(),user)
  console.log('Admin reset, undo, expiry, fresh start and isolation passed')
}
async function checkAdmin(){
  const user=await state()
  assert.equal(await button('一键清除数据').count(),0)
  await click('日常训练')
  await see('完成一次基线评估后，就能开始日常训练。')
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
  await enter('switch')
  await page.getByRole('heading',{name:tasks.switch.title}).waitFor()
  await page.locator('.task-heading select').selectOption('search')
  await click('退出评估')
  await page.reload()
  await click('继续评估')
  await page.getByRole('heading',{name:tasks.search.title}).waitFor()
  await click('退出评估')
  await click('另开一次初测')
  for(let i=1;i<=2;i++){
    await enter()
    await snap('rules')
    for(const id of ids)await task(id,'A')
    await see('本地分析')
    assert.equal((await state(adminStorageKey)).series.filter(s=>s.completed).length,i)
    if(i===1)await click('再测一次')
  }
  const history=page.getByLabel('测试记录')
  assert.equal(await history.locator('option').count(),2)
  await history.selectOption('0')
  assert.match(await history.locator('option:checked').innerText(),/第 1 次评估/)
  await checkReset(user)
  await click('退出管理模式')
  assert.equal(await button('一键清除数据').count(),0)
  adminActive=false
  await click('基线评估')
  assert.deepEqual(await state(),user)
  await click('继续评估')
  await page.getByRole('heading',{name:tasks.flanker.title}).waitFor()
  console.log('Admin: six activities, repeat attempts, isolated storage, resume passed')
}
try {
  await checkLoading()
  await page.clock.install({time:new Date('2026-12-14T09:00:00+08:00')})
  await page.clock.pauseAt(new Date('2026-12-14T09:01:00+08:00'))
  await page.goto(url)
  await page.locator('.check-in').waitFor()
  await snap('check-in')
  await click('稍后再说')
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
    if(id==='two_back')await click('切换到浅米黄')
    if(id==='switch')await click('切换到浅灰蓝')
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
  await click('切换到浅米黄')
  await enter()
  await task('sart','A')
  assert.equal((await session()).deadline,undefined)
  await page.clock.fastForward(900000)
  assert.deepEqual(Object.keys((await session()).results),['sart'])
  await page.evaluate(key=>{
    const data=JSON.parse(localStorage.getItem(key))
    data.series.at(-1).deadline=Date.now()-5000
    localStorage.setItem(key,JSON.stringify(data))
  },storageKey)
  await page.reload()
  await click('继续评估')
  await page.getByRole('heading',{name:tasks.flanker.title}).waitFor()
  await click('退出评估')
  await checkAdmin()
  await click('退出评估')
  await click('切换到浅灰蓝')
  await page.evaluate(k=>localStorage.removeItem(k),storageKey)
  await page.reload()
  const order=['sart','flanker','reading','switch','two_back','search']
  const focus=1
  await enter(order[0],focus)
  for(const [i,id] of order.entries())await task(id,'A',true,order[i+1])
  await see('本地分析')
  const highlight=await page.locator('.initial-goal').innerText()
  assert.ok(highlight.includes(goals[focus]))
  assert.match(await page.locator('.goal-progress').textContent(),/8\/14/)
  assert.equal(await page.locator('.records-toggle').getAttribute('aria-expanded'),'false')
  assert.equal(await page.locator('.metric h3').count(),7)
  assert.equal(await page.locator('.breakdown').count(),7)
  assert.equal(await page.locator('.bar-track').count(),11)
  assert.doesNotMatch(await readout(),/只与自己的历史记录比较|四套题本的题量|全程顺利|结束确认|A、B|B 确认|复测/)
  const s=await session()
  assert.equal(s.focusLosses.length,1)
  assert.equal(s.results.reading.data.answerMs.length,6)
  assert.equal(await page.locator('.portrait .rate').count(),6)
  console.log('One assessment including survey, interruption and breaks (seconds)',(s.completed-s.start)/1000)
  assert.ok(s.completed-s.start>420000)
  for(const id of ['flanker','search','two_back','switch']){
    const data=s.results[id].data
    assert.ok(data[id==='two_back'?2:0].ms>=620000)
    assert.equal(data.filter(x=>x===null).length,id==='two_back'?4:0)
  }
  await snap('report')
  await page.locator('.records-toggle').click()
  await run(400)
  assert.ok((await readout()).includes('该按时跟上了 24 / 24 次。'))
  assert.equal(s.results.sart.data.length,36)
  await page.locator('.metric').nth(2).getByRole('button',{name:'数据明细'}).click()
  const contrast=page.locator('.metric').nth(2)
  assert.equal(await contrast.locator('.tablebox tbody tr').nth(1).locator('td').last().textContent(),'8 / 14')
  assert.equal(await contrast.locator('.mistake-list tbody tr').count(),6)
  await page.pdf({path:folder+'/report.pdf',preferCSSPageSize:true})
  await page.setViewportSize({width:390,height:844})
  await snap('report-phone')
  await contrast.locator('.mistake-list summary').click()
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.setViewportSize({width:1366,height:820})
  await click('日常训练')
  await snap('train')
  await alternateTraining()
  await page.locator('.goal').nth(0).click()
  await click('选定并开始')
  for(let i=0;i<3;i++){
    await run(20100)
    await click('走神后回来了')
  }
  await click('结束本轮训练')
  await click('结束本轮')
  assert.equal(await page.locator('.goal').count(),6)
  assert.equal((await state()).logs.length,6)
  await page.reload()
  await see('基线评估已完成')
  assert.equal(await button('开始评估').count(),0)
  assert.equal(await page.locator('.outline .completed').count(),6)
  await click('查看个人报告')
  await see('本地分析')
  assert.equal((await state()).series.length,1)
  assert.deepEqual(errors,[])
  await checkTouch()
  console.log('Direct report, automatic answers, input guard, training and touch passed')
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
