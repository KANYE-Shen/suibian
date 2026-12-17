// Exercise the shipped app, using only a fresh browser profile and its local demo balances.
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
import {mkdir, readFile} from 'node:fs/promises'
import {storageKey} from '../src/study.ts'
import {texts,ids,tasks,trials,feedbackMs} from '../src/bank.ts'
const live=process.argv.includes('--live')
const url=live?'https://kanye-shen.github.io/suibian-demo/':pathToFileURL('index.html').href
const folder=live?'test-results/public':'test-results'
await mkdir(folder,{recursive:true})
const browser=await chromium.launch({channel:process.env.BROWSER||'chrome',args:['--disable-http2','--disable-quic']})
const page=await browser.newPage({viewport:{width:1366,height:820},timezoneId:'Asia/Hong_Kong'})
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
page.setDefaultTimeout(5000)
page.setDefaultNavigationTimeout(45000)
const btn=name=>page.getByRole('button',{name,exact:true})
const click=name=>btn(name).click()
const state=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),storageKey)
const run=ms=>page.clock.runFor(ms)
const snap=name=>page.screenshot({path:folder+'/'+name+'.png',animations:'disabled'})
const option=title=>page.locator('.payment-choices button').filter({hasText:title}).click()
const load=async()=>{
  const response=await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000})
  if(live)assert.equal(response.status(),200)
  assert.match(await page.locator('footer').innerText(),/2\.6/)
}
async function begin(){
  await page.locator('.goal>label').first().click()
  await click('开始评估')
  for(let i=0;i<4;i++)await page.locator('.segments').nth(i).locator('label').nth(1).click()
  await click('进入第一项')
}
async function endRound(guest){
  for(let i=0;i<6;i++){
    if(i===1&&guest){
      // One actual departure can fire both events.
      await page.evaluate(()=>{
        window.dispatchEvent(new Event('blur'))
        window.dispatchEvent(new Event('blur'))
        window.dispatchEvent(new Event('focus'))
      })
    }
    await click('开始正式作答')
    if(i<5){
      if(i===0)await run(61000)
      else{
        const id=ids[i]
        await run(1850)
        for(const [j,t] of trials('A',id).entries()){
          if(j&&t.position===1)await run(tasks.two_back.between_blocks_ms+30)
          if(!t.answer){await run(tasks.two_back.window_ms+20);continue}
          await run(450)
          await page.evaluate(()=>{
            const e=new KeyboardEvent('keydown',{code:'ArrowLeft',bubbles:true})
            Object.defineProperty(e,'timeStamp',{value:performance.now()})
            document.dispatchEvent(e)
          })
          await run(feedbackMs+30)
        }
      }
      await page.locator('.task-summary').waitFor()
      await click(i===2?'开始休息':'进入下一项')
      if(i===2)await click('跳过休息')
    }else{
      await run(2000)
      for(let j=0;j<3;j++){
        await run(1700)
        await click(j===2?'读完了':'下一段')
        if(j>0){
          await run(400)
          await page.locator('.quiz fieldset button').first().click()
        }
      }
      for(const [j,q] of texts('A').questions.entries()){
        await run(500+j*100)
        await page.locator('.quiz fieldset button').nth(guest?0:'ABCD'.indexOf(q.answer)).click()
        await run(350)
      }
    }
  }
  await page.locator('.report .portrait').waitFor()
  assert.equal(await page.locator('.radar .rate').count(),6)
  const study=await state()
  const result=guest?study.guests.at(-1):study.series.at(-1)
  assert.equal(result.focusLosses.length,guest?1:0)
  assert.equal(result.results.reading.data.answerMs.length,6)
  assert.equal(result.results.reading.metrics.correct,guest?1:6)
  assert.match(await page.locator('.portrait-stats').innerText(),guest?/1 次/:/0 次/)
  assert.match(await page.locator('.style-card').innerText(),/有效按键不足/)
  assert.equal(await page.locator('.training-points').count(),0)
  assert.equal(await page.locator('.radar-data').count(),0)
  assert.deepEqual(errors,[])
}
async function download(){
  const event=page.waitForEvent('download')
  await click('导出记录')
  const file=await event
  return JSON.parse(await readFile(await file.path(),'utf8'))
}
async function checkPoints(){
  await page.locator('.check-in').waitFor()
  await click('稍后再说')
  await click('切换到浅米黄')
  await btn('专注画像').hover()
  await page.getByRole('tooltip').waitFor()
  assert.match(await page.getByRole('tooltip').textContent(),/¥1\.99 或 300 积分/)
  await snap('unlock-hover')
  await click('专注画像')
  await btn('本人首次评估免费').waitFor()
  await option('积分兑换')
  assert.ok(await btn('积分不足').isDisabled())
  await click('关闭')
  assert.equal(await state(),null)
  for(let i=0;i<4;i++){
    if(i===0)await click('每日签到')
    else{
      await page.clock.fastForward(86400000)
      await page.reload()
    }
    await page.locator('.check-in').waitFor()
    for(const selector of ['.check-in','.reward-strip']){
      const panel=page.locator(selector)
      assert.equal(await panel.locator('[data-day=claimed]').count(),i)
      assert.equal(await panel.locator('[data-day=today]').count(),1)
      assert.equal(await panel.locator('[data-day=future]').count(),6-i)
      assert.doesNotMatch(await panel.innerText(),/兑换|还差|购买|画像|¥|300 积分/)
    }
    if(i===2)await snap('week')
    await page.locator('.check-in .claim').click()
    await page.getByText('80 积分已到账',{exact:true}).waitFor()
    assert.equal((await state()).account.days.length,i+1)
    await click('完成')
    assert.equal(await page.locator('.reward-strip strong').innerText(),String(80*(i+1)))
    await click('每日签到')
    assert.equal(await btn('签到领 80 积分').count(),0)
    await click('完成')
  }
  await page.reload()
  assert.equal(await page.locator('.check-in').count(),0)
  assert.equal(await page.locator('.wallet-button span').innerText(),'320')
  console.log('Four check-ins, repeat prevention, day rollover, price tooltip passed')
}
try{
  await page.clock.install({time:new Date('2026-12-14T09:00:00+08:00')})
  await page.clock.pauseAt(new Date('2026-12-14T09:01:00+08:00'))
  await load()
  await checkPoints()
  await click('专注画像')
  await click('访客')
  await page.getByLabel('备注姓名').fill('小林')
  await option('积分兑换')
  await snap('purchase')
  await page.setViewportSize({width:360,height:800})
  assert.ok(await page.locator('.checkout').evaluate(el=>el.scrollWidth<=el.clientWidth))
  await snap('purchase-mobile')
  await page.setViewportSize({width:1366,height:820})
  await click('确认兑换 300 积分')
  await page.getByText('已解锁专注画像').waitFor()
  assert.equal((await state()).account.orders.length,1)
  await page.reload()
  await page.locator('.ticket-label').waitFor()
  assert.equal(await page.locator('.wallet-button span').innerText(),'20')
  assert.match(await page.locator('.ticket-label').innerText(),/访客 · 小林/)
  await click('日常训练')
  assert.equal(await page.locator('.training .goal').count(),6)
  await click('基线评估')
  await begin()
  await click('退出评估')
  await page.reload()
  await click('继续评估')
  await endRound(true)
  const guest=await state()
  assert.equal(guest.guests.length,1)
  assert.equal(guest.series.length,0)
  assert.equal(guest.account.orders.length,1)
  assert.match(await page.locator('.report-title').innerText(),/小林/)
  await snap('guest-report')
  await page.setViewportSize({width:390,height:844})
  await snap('guest-mobile')
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.setViewportSize({width:1366,height:820})
  await click('我的报告')
  await page.getByText('完成六项评估后，这里会显示你的专注画像和推荐训练。').waitFor()
  await click('基线评估')
  await begin()
  await endRound(false)
  const before=await state()
  assert.equal(before.series.length,1)
  assert.equal(before.series[0].ticket,undefined)
  assert.deepEqual(before.guests,guest.guests)
  await click('专注画像')
  await page.getByLabel('备注姓名').fill('阿周')
  await click('模拟支付 ¥1.99')
  await click('选择评估目标')
  await begin()
  await endRound(false)
  const latest=await state()
  assert.equal(latest.series.length,2)
  assert.deepEqual(latest.series[0],before.series[0])
  assert.equal(latest.account.orders.length,2)
  assert.equal(latest.series[1].ticket.name,'阿周')
  assert.equal(await page.getByLabel('测试记录').inputValue(),'1')
  assert.match(await page.getByLabel('测试记录').locator('option:checked').innerText(),/阿周/)
  const ownFile=await download()
  assert.equal(ownFile.series.length,2)
  assert.ok(!JSON.stringify(ownFile).includes('小林'))
  assert.ok(!ownFile.account)
  await click('访客报告 · 1')
  const file=await download()
  assert.equal(file.series.length,1)
  assert.ok(!JSON.stringify(file).includes('阿周'))
  assert.deepEqual(file.series[0],guest.guests[0])
  await click('我的报告')
  await click('专注画像')
  await option('畅测套餐')
  await click('模拟开通套餐')
  await page.getByText('套餐已开通，10 次已到账').waitFor()
  await snap('pass')
  await click('关闭')
  await page.reload()
  assert.match(await page.locator('.unlock').innerText(),/10 次/)
  await page.locator('.unlock').click()
  await click('访客')
  await click('使用 1 次')
  await page.getByText('已使用 1 次 · 套餐剩余 9 次').waitFor()
  await click('选择评估目标')
  assert.equal((await state()).account.orders.length,4)
  await begin()
  await click('退出评估')
  await page.reload()
  assert.equal((await state()).account.orders.length,4)
  assert.equal((await state()).guests.length,2)
  assert.deepEqual(errors,[])
  console.log('Paid, free and guest reports; isolated downloads; 10-to-9 pass; resume passed:',url)
}catch(e){
  console.log((await page.locator('body').innerText()).slice(0,700))
  await snap('member-failure')
  throw e
}finally{await browser.close()}
