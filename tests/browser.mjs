// Browser-side virtual time only. The shipped HTML has no answer bot or fast mode.
import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { pathToFileURL } from 'node:url'
import { mkdir } from 'node:fs/promises'
import { ids, forms, tasks, texts, trials, goals, meta, durationMs, trialMs } from '../src/bank.ts'
import { storageKey } from '../src/study.ts'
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
const snap = name => page.screenshot({path:folder+'/'+name+'.png',fullPage:true})
const button = name => page.getByRole('button',{name,exact:true})
const click = async name => button(name).click()
const see = async text => page.getByText(text,{exact:true}).first().waitFor()
const state = async () => page.evaluate(k=>JSON.parse(localStorage.getItem(k)),storageKey)
const session = async () => (await state()).series.at(-1)
const run = async ms => page.clock.runFor(ms)
const waitForm = async () => page.locator('.instructions').waitFor()
const readout=async()=>page.locator('body').innerText()

async function alternateTraining(){
  const baseline=await state()
  for(const index of [1,2,3,4,5]){
    await page.locator('.goal').nth(index).click()
    await click('选定并开始')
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
    const log=(await state()).logs.at(-1)
    assert.ok(log.result.includes(['','漏掉 0 / 8，误按 0 / 16','错点 0 次','答对 6 / 6','答对 16 / 16','复述 2 段'][index]))
    console.log('training',index,log.result)
    await page.evaluate(([key,data])=>localStorage.setItem(key,JSON.stringify(data)),[storageKey,baseline])
    await page.reload()
    await page.getByRole('navigation').getByText('日常训练').click()
  }
}

async function enter(form) {
  await see(form+' · '+({A:'初测',B:'确认',C:'复测',D:'确认'})[form])
  await page.getByText(goals[1],{exact:true}).first().click()
  await click('下一步')
  for(const i of [0,1,2,3,...(form==='A'?[]:[4])])
    await page.locator('.segments').nth(i).locator('label').nth(i===4?0:1).click()
  await click('进入第一项')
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
      let delay=id==='sart'?370:id==='two_back'?810:400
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
        if(id==='sart')assert(root.textContent===String(t.digit),'数字')
        if(id==='flanker')assert(root.firstElementChild.getAttribute('aria-label')===t.arrows,'箭头')
        if(id==='search')assert(root.querySelectorAll('svg').length===t.size,'字形个数')
        if(id==='two_back')assert(root.textContent===t.letter+(!t.answer?'只看':''),'字母')
        if(id==='switch')assert(root.innerText.includes(t.rule==='magnitude'?'比大小':'看单双'),'规则')
        send(id==='sart'?'Space':other,true)
      },start+70)
      setTimeout(()=>{
        if(noGo(t)) return
        if(mode==='wrong' && i===(id==='two_back'?2:0))return
        if(id==='sart' || id==='two_back'){
          if(document.querySelector('.arena')?.dataset.phase!=='遮罩')throw Error(id+' missing mask')
        }
        send(actual)
        if(id!=='sart')send(actual==='ArrowLeft'?'ArrowRight':'ArrowLeft')
      },start+delay)
      if(opts.window!==interval)setTimeout(()=>{
        if(document.querySelector('.arena')?.dataset.phase!=='空屏')throw Error(id+' missing blank')
        send('ArrowLeft')
      },start+opts.window+110)
    })
  },params)
  await run(params.duration+params.lead+80)
  if(id==='search' && !practice) await see('中场休息')
  else await waitForm()
  if (errors.length)throw Error(errors[0])
}

async function read(form){
  const practice=form==='practice'
  const passage=texts(form)
  await run(2000)
  for(const [i,p] of passage.paragraphs.entries()){
    await see(p)
    await run(2500)
    await click(i===passage.paragraphs.length-1?'读完了':'下一段')
    if(i>0){
      await see(tasks.reading.probe)
      await run(9000)
      await page.getByText(tasks.reading.options[i],{exact:true}).click()
      await click('继续')
    }
  }
  for(const [i,q] of passage.questions.entries()){
    await see(q.question)
    await run(5200)
    assert.ok(!(await readout()).includes(passage.paragraphs[0]))
    await page.locator('.quiz label').nth('ABCD'.indexOf(q.answer)).click()
    await click(i===passage.questions.length-1?'提交':'继续')
  }
  await waitForm()
}
async function task(id,form,check=false){
  await see(tasks[id].title)
  await click('开始练习')
  if(id==='reading')await read('practice')
  else await timed(id,'practice','wrong')
  await see('练习完成')
  if(id!=='reading')await see('再看一下这 1 题')
  if(check && id==='flanker'){
    await snap('review')
    await click('再练一次')
    await timed(id,'practice')
    await see('练习全部答对了。')
  }
  await click('已理解，开始正式测试')
  if(check && id==='flanker'){
    await run(2500)
    await page.evaluate(()=>window.dispatchEvent(new Event('blur')))
    await see('本项已中断')
    await click('退出评估')
    await page.reload()
    const s=await session()
    assert.equal(s.issues.at(-1).reason,'切出页面')
    assert.deepEqual(Object.keys(s.results),['sart'])
    await click('继续评估')
    await click('开始练习')
    await timed(id,'practice')
    await click('已理解，开始正式测试')
  }
  if(id==='reading')await read(form)
  else await timed(id,form,check&&id==='switch'?'same':'normal')
  if(check && id==='switch'){
    await see('这项只使用了一个方向键')
    await click('已理解，保留记录')
  }
  const result=(await session()).results[id]
  assert.ok(result,id+' missing')
  const m=result.metrics
  if(id==='sart')assert.deepEqual([m.omission,m.commission],[0,0])
  if(id==='two_back')assert.equal(m.balanced,100)
  if(id==='switch')assert.equal(m.aHit+m.bHit,check?32:64)
  if(id==='flanker')assert.deepEqual([m.aHit,m.bHit],[32,form==='A'||form==='B'?26:29])
  if(id==='search')assert.deepEqual([m.aHit,m.bHit,m.aFalse,m.bFalse],[16,16,0,0])
  if(id==='reading'){
    assert.equal(m.correct,6)
    assert.ok(m.readMs>7400 && m.readMs<8300,'纯阅读计时 '+m.readMs)
    assert.deepEqual(result.data.probes,tasks.reading.options.slice(1))
  }
  if(id==='search'){
    await see('中场休息')
    assert.ok(await button('进入后半程').isDisabled())
    await run(60300)
    await click('进入后半程')
  }
  console.log(form,id,'ok')
}
try {
  await page.clock.install({time:new Date('2026-12-14T09:00:00+08:00')})
  await page.clock.pauseAt(new Date('2026-12-14T09:01:00+08:00'))
  await page.goto(url)
  for (const form of forms) {
    if(form==='B'||form==='D'){
      await click('基线评估')
      assert.equal(await button('下一步').count(),0)
      await page.clock.fastForward(86400000)
      await page.reload()
    }
    await enter(form)
    for(const id of ids) await task(id,form,form==='A')
    if(form==='A'){
      await page.getByText('规则没理解',{exact:true}).click()
      await page.locator('.affected label').nth(4).click()
      await click('保存并重测')
      assert.equal(Object.keys((await session()).results).length,5)
      await task('switch',form)
    }
    await page.getByText('全程顺利',{exact:true}).click()
    await click('查看报告')
    await page.locator('.metric').first().waitFor()
    assert.equal(await page.locator('.metric h3').count(),7)
    if(form==='A')await snap('report-a')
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
      assert.equal(await page.locator('.metric').nth(2).locator('tbody tr').nth(1).locator('td').last().textContent(),'29 / 32')
      await page.pdf({path:folder+'/report.pdf',preferCSSPageSize:true})
      await page.setViewportSize({width:390,height:844})
      await snap('report-phone')
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    }
    assert.deepEqual(errors,[])
  }
  console.log('A/B/C/D + retests + training passed')
} catch(e){
  console.log((await readout()).slice(0,400))
  await snap('failure')
  throw e
} finally {await browser.close()}
