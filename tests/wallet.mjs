import {chromium} from 'playwright-core'
import {pathToFileURL} from 'node:url'
import {mkdir} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {storageKey, adminStorageKey} from '../src/study.ts'
import {points,walletCents} from '../src/account.ts'
import {sample} from './profile-fixture.ts'

const live=process.argv.includes('--live')
const url=live?'https://kanye-shen.github.io/suibian-demo/':pathToFileURL('index.html').href
const folder=live?'test-results/public':'test-results'
await mkdir(folder,{recursive:true})
const browser=await chromium.launch({channel:process.env.BROWSER||'chrome',args:['--disable-http2','--disable-quic']})
const page=await browser.newPage({viewport:{width:1366,height:820},timezoneId:'Asia/Hong_Kong'})
page.setDefaultTimeout(5000)
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
const btn=name=>page.getByRole('button',{name,exact:true})
const click=name=>btn(name).click()
const state=(key=adminStorageKey)=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key)
const snap=name=>page.screenshot({path:folder+'/'+name+'.png',animations:'disabled'})
async function widths(name){
  for(const width of [320,390,480,750,768,900,1024,1152,1366]){
    await page.setViewportSize({width,height:820})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&
      [...document.querySelectorAll('dialog,.top-inner,.reward-strip')].every(el=>el.scrollWidth<=el.clientWidth)),name+' overflow '+width)
    if(width===390||width===1366)await snap(name+'-'+width)
  }
}
try{
  await page.goto(url,{timeout:30000})
  await click('稍后再说')
  await widths('weekly-home')
  await page.locator('.reward-strip .claim').click()
  await click('今日已签到')
  assert.equal(await page.locator('.check-in strong').innerText(),'80')
  await click('完成')
  const before=await state(storageKey)
  await click('管理员入口')
  await page.locator('input[type=password]').fill('admin')
  await click('进入管理模式')
  assert.equal(await page.locator('.reward-strip').count(),0)
  await widths('admin-home')
  await click('专注画像')
  assert.ok(await btn('余额不足').isDisabled())
  await click('访客')
  await page.getByLabel('备注姓名').fill('访客小叶')
  await click('模拟充值与流水')
  const amount=page.getByLabel('充值金额（元）')
  for(const invalid of ['0','0.001','NaN','1001','-2']){
    await amount.fill(invalid)
    assert.ok(await btn('确认模拟充值').isDisabled())
  }
  await amount.fill('5.00')
  await click('确认模拟充值')
  await page.getByText('¥5.00 已到账').waitFor()
  assert.equal(walletCents((await state()).account),500)
  await page.locator('.funds button').last().click()
  await click('¥3')
  await click('确认模拟充值')
  assert.equal(points((await state()).account),300)
  await click('去消费')
  assert.equal(await page.getByLabel('备注姓名').inputValue(),'访客小叶')
  await click('确认扣款 ¥1.99')
  await page.getByText('已扣除 ¥1.99 · 余额 ¥3.01').waitFor()
  await click('查看流水')
  await widths('wallet')
  assert.ok(await btn('去消费').isDisabled())
  assert.match(await page.locator('.ledger').innerText(),/−¥1.99/)
  const charged=await state()
  assert.equal(charged.account.ticket.person,'guest')
  assert.equal(charged.account.orders.length,3)
  await click('关闭')
  await page.reload()
  assert.deepEqual(await state(),charged)
  await click('一键清除数据')
  assert.equal(await state(),null)
  await click('撤销')
  assert.deepEqual(await state(),charged)
  await click('一键清除数据')
  await click('模拟钱包')
  await page.locator('.funds button').last().click()
  await click('确认模拟充值')
  await click('去消费')
  await page.locator('.payment-choices button').filter({hasText:'积分兑换'}).click()
  await click('确认兑换 300 积分')
  await click('选择评估目标')
  assert.equal(points((await state()).account),200)
  assert.equal((await state()).account.orders.length,2)
  assert.equal(await btn('撤销').count(),0)
  await click('退出管理模式')
  assert.deepEqual(await state(storageKey),before)
  assert.equal(await page.locator('.reward-strip strong').innerText(),'80')
  assert.equal(await btn('模拟钱包').count(),0)
  // Run the documented synthetic example in this disposable test context only.
  const sampleRun=sample()
  delete sampleRun.ticket
  await page.evaluate(({key,study})=>localStorage.setItem(key,JSON.stringify(study)),
    {key:storageKey,study:{...before,series:[sampleRun]}})
  await page.reload()
  await click('个人报告')
  await page.locator('.radar-data').waitFor()
  assert.deepEqual(await page.locator('.radar .rate').allTextContents(),['93','94','77','70','76','67'])
  assert.match(await page.locator('.style-card').innerText(),/稳步巡航型/)
  await click('切换到浅米黄')
  await page.setViewportSize({width:1366,height:1100})
  await snap('sample-report')
  await page.locator('.records-toggle').click()
  assert.match(await page.locator('.context-line').innerText(),/正式作答时失焦 2 次，其他阶段 1 次/)
  assert.match(await page.locator('.context-line').innerText(),/失焦次数不扣分/)
  await page.locator('.axis-explainer summary').click()
  assert.equal(await page.locator('.axis-explainer dt').count(),6)
  await page.setViewportSize({width:390,height:844})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.locator('.style-card').screenshot({path:folder+'/sample-phone.png'})
  assert.deepEqual(errors,[])
  console.log('Check-in, wallet, points, reload, undo, isolation, six indices and sample report passed',url)
}catch(error){
  console.log((await page.locator('body').innerText()).slice(0,700))
  await snap('wallet-failure')
  throw error
}finally{await browser.close()}
