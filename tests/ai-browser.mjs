import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {readFile,mkdir} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {app} from '../server/server.mjs'
import {storageKey,adminStorageKey} from '../src/study.ts'
import {sample,scenes,oldScenes,switchSample} from './profile-fixture.ts'
import {ruleReport,settings} from '../src/reportRules.ts'
import {reportInput} from '../src/ai.ts'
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
const seed=async(study,key=storageKey)=>{
  await page.evaluate(({key,study})=>localStorage.setItem(key,JSON.stringify(study)),{key,study})
  await page.reload()
  await click('个人报告')
}
try{
  await open(live?'https://kanye-shen.github.io/suibian-demo/':pathToFileURL('index.html').href)
  assert.match(await page.locator('footer').innerText(),/2\.5/)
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
  assert.equal(first.simulation.reportConsent,undefined)
  assert.equal(await page.locator('.ai-copy h2').innerText(),'本地分析')
  assert.equal(await page.locator('.training-points').getAttribute('data-source'),'local')
  assert.equal(reportInput(first.simulation).rows.length,129)
  assert.equal(await page.locator('.report-title h1').innerText(),'模拟报告')
  assert.deepEqual(await page.locator('.radar .rate').allTextContents(),profile(first.simulation).axes.map(a=>String(a.score)))
  assert.equal(await page.locator('.report .summary').count(),0)
  assert.equal(await page.locator('.training-points li strong').count(),3)
  await snap('admin-simulation')
  await page.setViewportSize({width:390,height:844})
  await snap('admin-simulation-mobile')
  assert.ok(await btn('随机生成').evaluate(e=>parseFloat(getComputedStyle(e).fontSize)>0))
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await click('随机生成')
  const next=await state()
  assert.notDeepEqual(first.simulation.results,next.simulation.results)
  assert.equal(next.series.length,0)
  assert.equal(await state(storageKey),null)
  await page.reload()
  await click('个人报告')
  assert.deepEqual((await state()).simulation,next.simulation)
  await page.setViewportSize({width:1366,height:900})
  const run=sample()
  delete run.ticket
  const prior=ruleReport(reportInput(run))
  const evidence=[]
  settings.forEach(({label,key,indices})=>{
    evidence[indices[0]]=label+'｜'+oldScenes[key].moment
    evidence[indices[1]]=label+'｜'+oldScenes[key].action
  })
  const previous={...run,aiReport:{style:oldScenes.style,brief:prior.brief,scores:prior.axes.map(a=>a.score),evidence}}
  const archived={series:[run],logs:[],simulation:previous}
  await seed(archived,adminStorageKey)
  assert.equal(await page.locator('.radar circle').count(),6)
  assert.equal(await state(storageKey),null)
  assert.match(await page.locator('.style-card').innerText(),/本地分析/)
  assert.equal(await page.locator('[data-advice=local] .scene').count(),3)
  assert.equal(await btn('生成 AI 分析').count(),0)
  assert.equal(await page.locator('.records-toggle').getAttribute('aria-expanded'),'false')
  assert.equal((await page.locator('#report-records').boundingBox()).height,0)
  assert.ok(await page.locator('.style-card').evaluate(e=>e.getBoundingClientRect().bottom<innerHeight))
  await page.locator('.records-toggle').click()
  await page.locator('.trial-rows summary').click()
  for(const [i,task] of ['sart','flanker','search','two_back','switch','reading'].entries()){
    await page.getByLabel('查看任务').selectOption(task)
    assert.equal(await page.locator('.trial-rows tbody tr').count(),[36,28,16,20,23,6][i])
  }
  await page.setViewportSize({width:390,height:844})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.setViewportSize({width:1366,height:900})
  await page.getByLabel('测试记录').selectOption('-1')
  assert.equal(await page.locator('.scene-life p').innerText(),oldScenes.life.moment+oldScenes.life.action)
  assert.match(await page.locator('.training-points').innerText(),/选择性注意.*检票口/)
  assert.equal(await page.locator('.records-toggle').getAttribute('aria-expanded'),'false')
  await click('开始练习过滤无关线索')
  await click('退出练习')
  await click('返回个人报告')
  assert.equal(await page.getByLabel('测试记录').inputValue(),'-1')
  assert.equal(await page.locator('.scene-life p').innerText(),oldScenes.life.moment+oldScenes.life.action)
  await click('日常训练')
  const training=await art()
  assert.equal(new Set([...initial,...training]).size,12)
  await click('个人报告')
  await click('一键清除数据')
  assert.equal(await state(),null)
  await click('撤销')
  assert.deepEqual(await state(),JSON.parse(JSON.stringify(archived)))
  await click('退出管理模式')
  assert.equal(await btn('随机生成').count(),0)
  assert.deepEqual(errors,[])
  console.log('Local, archived simulation, reset, isolation, records, icons and mobile passed')
  if(!live){
    let calls=0
    const gate=Promise.withResolvers(),simulationGate=Promise.withResolvers()
    let simulatedRows
    const request=async(url,init)=>{
      calls++
      const sent=JSON.parse(JSON.parse(init.body).input)
      assert.equal(sent.rows.length,129)
      assert.equal(sent.summary.total,124)
      assert.equal(sent.summary.focusLosses,sent.focus.formal+sent.focus.other)
      if(calls===1)return new Response('{}',{status:429})
      if(calls===3)await gate.promise
      if(calls===4){
        simulatedRows=sent.rows
        await simulationGate.promise
      }
      return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(scenes)}]}]})
    }
    server=app({html:await readFile('index.html','utf8'),apiKey:'fixture-only',request})
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
    await open('http://127.0.0.1:'+server.address().port+'/')
    await seed({series:[run],logs:[]})
    assert.equal(calls,0)
    await seed({series:[{...run,reportConsent:'local'}],logs:[]})
    await btn('重试分析').waitFor()
    assert.match(await page.locator('.style-card [role=alert]').innerText(),/请求较多/)
    await page.reload()
    await click('个人报告')
    await btn('重试分析').waitFor()
    assert.equal(calls,1)
    await click('重试分析')
    await page.locator('[data-source=openai]').waitFor()
    assert.deepEqual(await page.locator('.radar .rate').allTextContents(),profile(run).axes.map(a=>String(a.score)))
    assert.deepEqual(await page.locator('[data-advice=gpt] .scene p').allTextContents(),[scenes.life,scenes.study,scenes.work])
    assert.equal(await page.locator('.trait').innerText(),scenes.style)
    const points=page.locator('.training-points li')
    assert.equal(await points.count(),3)
    assert.deepEqual(await points.locator('strong').allTextContents(),['抗干扰能力','选择性注意','只核对相邻的符号'])
    assert.ok((await points.first().innerText()).includes(scenes.why))
    assert.equal(await page.locator('.training-points').getAttribute('data-source'),'gpt')
    assert.ok((await points.nth(1).innerText()).includes(scenes.science))
    assert.ok((await points.last().innerText()).includes(scenes.how))
    assert.doesNotMatch(await page.locator('.prescription').innerText(),/答对|\/14|按空格/)
    await page.locator('.records-toggle').click()
    assert.match(await page.locator('.training-evidence').innerText(),/8\/14/)
    await page.locator('.axis-explainer summary').click()
    assert.deepEqual(await page.locator('.axis-explainer dd').allTextContents(),profile(run).axes.map(a=>a.detail))
    await page.reload()
    await click('个人报告')
    await page.locator('[data-source=openai]').waitFor()
    assert.equal(calls,2)
    assert.ok((await points.nth(1).innerText()).includes(scenes.science))
    const fresh=switchSample()
    const plan={goal:0,since:Date.now()-5000}
    await seed({series:[{...fresh,reportConsent:'local'}],logs:[],plan})
    await page.waitForSelector('[aria-busy=true]')
    assert.equal(await btn('生成 AI 分析').count(),0)
    assert.deepEqual(await points.locator('strong').allTextContents(),['注意力切换','任务切换成本','先说标准，再做选择'])
    assert.match(await points.first().innerText(),/下一步都能判断准确/)
    assert.match(await points.nth(1).innerText(),/查日期改为查金额/)
    assert.match(await points.last().innerText(),/空心圆/)
    for(const [width,height] of [[1280,720],[390,844]]){
      await page.setViewportSize({width,height})
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
      assert.ok(await page.locator(width===390?'.prescription':'.style-card').evaluate(e=>e.getBoundingClientRect().bottom<=innerHeight))
      await snap('training-points-'+width)
    }
    await page.setViewportSize({width:1366,height:900})
    await click('开始练习看提示分类')
    await page.locator('.training-shape').waitFor()
    gate.resolve()
    await page.waitForFunction(key=>!!JSON.parse(localStorage.getItem(key)).series[0].aiReport,storageKey)
    await click('退出练习')
    await click('返回个人报告')
    await page.locator('[data-source=openai]').waitFor()
    assert.equal(calls,3)
    const stored=await state(storageKey)
    assert.deepEqual(stored.plan,plan)
    assert.equal(stored.series[0].aiReport.style,'快速回稳型')
    await admin()
    const original={series:[run],guests:[sample()],logs:[],account:{orders:[],days:[]},plan}
    await seed(original,adminStorageKey)
    await click('访客报告 · 1')
    await click('随机生成')
    await page.waitForSelector('[aria-busy=true]')
    assert.ok(await btn('随机生成').isDisabled())
    await page.getByLabel('测试记录').selectOption('0')
    assert.equal(await page.locator('.report-title h1').innerText(),'访客报告')
    assert.ok(await btn('随机生成').isDisabled())
    simulationGate.resolve()
    await page.waitForFunction(key=>!!JSON.parse(localStorage.getItem(key)).simulation.aiReport,adminStorageKey)
    const {simulation,...unchanged}=await state()
    assert.deepEqual(unchanged,JSON.parse(JSON.stringify(original)))
    assert.deepEqual(simulatedRows,reportInput(simulation).rows)
    assert.deepEqual(await state(storageKey),stored)
    await click('我的报告')
    await page.getByLabel('测试记录').selectOption('-1')
    await page.locator('[data-source=openai]').waitFor()
    assert.equal(await page.locator('.report-title h1').innerText(),'模拟报告')
    assert.ok(await btn('随机生成').isEnabled())
    assert.equal(calls,4)
    await click('随机生成')
    await page.waitForFunction(key=>!!JSON.parse(localStorage.getItem(key)).simulation.aiReport,adminStorageKey)
    assert.equal(calls,5)
    const latest=await state()
    assert.notDeepEqual(latest.simulation.results,simulation.results)
    assert.deepEqual(latest.series,unchanged.series)
    assert.deepEqual(latest.guests,unchanged.guests)
    await page.reload()
    await click('个人报告')
    await page.getByLabel('测试记录').selectOption('-1')
    await page.locator('[data-source=openai]').waitFor()
    assert.equal(calls,5)
    assert.doesNotMatch(await page.content(),/fixture-only/)
    assert.deepEqual(errors,[])
    console.log('Auto-run, retry, no background resubmits, simulation lock, guest and owner isolation, cache and plan passed')
  }
}catch(e){
  console.log(errors,(await page.locator('body').innerText()).slice(0,450))
  await snap('ai-error')
  throw e
}finally{server?.close();await browser.close()}
