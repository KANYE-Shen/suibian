import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {readFile,mkdir} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {app} from '../server/server.mjs'
import {storageKey,adminStorageKey} from '../src/study.ts'
import {sample,scenes} from './profile-fixture.ts'
import {profile} from '../src/profile.ts'

const live=process.argv.includes('--live')
const folder=live?'test-results/public':'test-results'
await mkdir(folder,{recursive:true})
const browser=await chromium.launch({channel:process.env.BROWSER||'chrome',args:['--disable-http2','--disable-quic']})
const page=await browser.newPage({viewport:{width:1366,height:900}})
page.setDefaultTimeout(6000)
page.setDefaultNavigationTimeout(45000)
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
const btn=name=>page.getByRole('button',{name,exact:true})
const click=name=>btn(name).click()
const state=(key=adminStorageKey)=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key)
const snap=name=>page.screenshot({path:folder+'/'+name+'.png',animations:'disabled'})
const open=async url=>{
  await page.goto(url,{waitUntil:'domcontentloaded'})
  await click('稍后再说')
}
async function admin(){
  await click('管理员入口')
  await page.locator('input[type=password]').fill('admin')
  await click('进入管理模式')
  await click('个人报告')
}
let server
try{
  await open(live?'https://kanye-shen.github.io/suibian-demo/':pathToFileURL('index.html').href)
  assert.match(await page.locator('footer').innerText(),/2\.1/)
  const art=()=>page.locator('.goal img').evaluateAll(images=>images.map(i=>i.src))
  const initial=await art()
  await click('个人报告')
  assert.equal(await btn('随机生成').count(),0)
  await admin()
  await snap('empty-admin')
  await click('随机生成')
  const first=await state()
  assert.equal(first.series.length,0)
  assert.equal(first.account,undefined)
  assert.ok(first.simulation.completed)
  assert.equal(await page.locator('.radar circle').count(),6)
  await snap('admin-simulation')
  await click('随机生成')
  const another=await state()
  assert.notDeepEqual(first.simulation.results,another.simulation.results)
  assert.equal(await state(storageKey),null)
  assert.match(await page.locator('.style-card').innerText(),/本地预览/)
  assert.equal(await page.locator('[data-advice=local] .scene').count(),3)
  assert.equal(await page.locator('.experiment').count(),1)
  assert.equal(await btn('生成 AI 分析').count(),0)
  await page.locator('.trial-rows summary').click()
  for(const [i,task] of ['sart','flanker','search','two_back','switch','reading'].entries()){
    await page.getByLabel('查看任务').selectOption(task)
    assert.equal(await page.locator('.trial-rows tbody tr').count(),[36,28,16,20,23,6][i])
  }
  await page.setViewportSize({width:390,height:844})
  await page.locator('.style-card').screenshot({path:folder+'/report-rows-mobile.png'})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.setViewportSize({width:1366,height:900})
  await click('返回真实报告')
  await click('上次模拟')
  await click('日常训练')
  const training=await art()
  assert.equal(new Set([...initial,...training]).size,12)
  await snap('training-new')
  await page.reload()
  await click('个人报告')
  await click('上次模拟')
  assert.deepEqual((await state()).simulation,another.simulation)
  await click('一键清除数据')
  assert.equal(await state(),null)
  await click('撤销')
  assert.deepEqual(await state(),another)
  await click('退出管理模式')
  assert.equal(await btn('随机生成').count(),0)
  assert.deepEqual(errors,[])
  console.log('Simulation, isolation, reset, rows, twelve icons and mobile layout passed',page.url())
  if(!live){
    // Inject a deterministic response at the provider boundary. No network to OpenAI.
    let calls=0,fail=true
    const gate=Promise.withResolvers()
    const request=async(url,init)=>{
      calls++
      const sent=JSON.parse(JSON.parse(init.body).input)
      assert.equal(sent.rows.length,129)
      assert.equal(sent.summary.total,124)
      assert.equal(sent.summary.focusLosses,sent.focus.formal+sent.focus.other)
      if(fail)return new Response('{}',{status:429})
      if(calls===3)await gate.promise
      assert.ok(sent.finding.meaning&&sent.experiment)
      return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(scenes)}]}]})
    }
    server=app({html:await readFile('index.html','utf8'),apiKey:'fixture-only',request})
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
    await open('http://127.0.0.1:'+server.address().port+'/')
    const original=sample()
    delete original.ticket
    await page.evaluate(({key,s})=>localStorage.setItem(key,JSON.stringify({series:[s],logs:[]})),{key:storageKey,s:original})
    await page.reload()
    await click('个人报告')
    assert.equal(calls,0)
    await click('生成 AI 分析')
    await btn('重试分析').waitFor()
    assert.match(await page.locator('.style-card [role=alert]').innerText(),/请求较多/)
    assert.equal((await state(storageKey)).series[0].aiReport,undefined)
    fail=false
    await click('重试分析')
    await page.locator('[data-source=openai]').waitFor()
    assert.deepEqual(await page.locator('.radar .rate').allTextContents(),profile(original).axes.map(a=>String(a.score)))
    assert.deepEqual(await page.locator('[data-advice=gpt] .scene p').allTextContents(),
      [scenes.life,scenes.study,scenes.work].map(s=>s.moment+s.action))
    assert.match(await page.locator('.trait').innerText(),/8\/14/)
    await page.locator('.axis-explainer summary').click()
    assert.deepEqual(await page.locator('.axis-explainer dd').allTextContents(),profile(original).axes.map(a=>a.detail))
    assert.doesNotMatch(await page.locator('.style-card').innerText(),/生活｜|学习｜|工作｜/)
    assert.equal((await state(storageKey)).series[0].aiReport.style,'节奏探索型')
    await page.reload()
    await click('个人报告')
    await page.locator('[data-source=openai]').waitFor()
    assert.equal(calls,2)
    await admin()
    await click('随机生成')
    await page.waitForSelector('[aria-label="AI 分析报告"][aria-busy=true]')
    assert.equal(await btn('随机生成').isDisabled(),true)
    gate.resolve()
    await page.locator('[data-source=openai]').waitFor()
    assert.equal(await btn('随机生成').isEnabled(),true)
    assert.equal(calls,3)
    const {simulation}=await state()
    assert.deepEqual(simulation.aiReport.scores,profile(simulation).axes.map(a=>a.score))
    assert.equal(await page.locator('[data-advice=gpt] .scene').count(),3)
    await click('返回真实报告')
    await click('上次模拟')
    await page.locator('[data-source=openai]').waitFor()
    assert.equal(calls,3)
    assert.equal((await state(storageKey)).series[0].aiReport.style,'节奏探索型')
    assert.doesNotMatch(await page.content(),/fixture-only/)
    assert.deepEqual(errors,[])
    console.log('Mocked provider: consent, retry, rule scores, personal scenes, cache and auto-run passed')
  }
}catch(e){
  console.log(errors, (await page.locator('body').innerText()).slice(0,450))
  await snap('ai-error')
  throw e
}finally{server?.close();await browser.close()}
