import {chromium} from 'playwright-core'
import {generateKeyPairSync} from 'node:crypto'
import {readFile,mkdir} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {adminStorageKey,storageKey} from '../src/study.ts'
import {demoUrl,reportPath} from '../src/invitation.ts'
import {sealRoute} from '../src/classRoute.ts'
import {reportInput} from '../src/ai.ts'
import {issueInvitation} from '../server/invitations.mjs'
import {sample,scenes} from './profile-fixture.ts'
import {generate} from '../server/report.mjs'
import {profile} from '../src/profile.ts'
import pub from '../src/invite-public.json' with {type:'json'}

// Exercise the bundled client on the Pages origin with an ephemeral test signing key.
const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'})
const key=publicKey.export({format:'jwk'})
const html=(await readFile('index.html','utf8')).replace(pub.x,key.x).replace(pub.y,key.y)
const target='https://sample-test-only.trycloudflare.com'
const invitation=issueInvitation(privateKey,target,Date.now()+600000)
const replacement='https://updated-class-only.trycloudflare.com'
const sealed=await sealRoute({...invitation,origin:target},replacement)
const unavailable=await sealRoute({...invitation,origin:target},'https://unavailable-class-only.trycloudflare.com')
const record=sample()
delete record.ticket
record.week.push('不应发送的自评')
const report={style:'稳步巡航型',brief:'冲突答对8/14，换方向时先盯住中间的箭头。',scores:[90,85,81,68,70,77],
  evidence:['漏按两次','常规条件反应稳定','该停时仍有误按','冲突下容易出错','匹配时有遗漏','切换规则略慢']}
const browser=await chromium.launch({channel:process.env.BROWSER||'chrome'})
const context=await browser.newContext({viewport:{width:1280,height:920}})
const page=await context.newPage()
await mkdir('test-results',{recursive:true})
const btn=name=>page.getByRole('button',{name,exact:true})
page.setDefaultTimeout(7000)
let calls=0
let checks=0
let simulatedInput
let refreshes=0,rotated=false,recoveredPosts=0,standby=false
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
await page.route('**/*',async route=>{
  const req=route.request()
  if(req.url()===demoUrl)return route.fulfill({contentType:'text/html',body:html})
  if(req.url().split('?')[0]===demoUrl+'invite-recovery.json'){
    refreshes++
    assert.equal(req.method(),'GET')
    assert.equal(req.headers()['x-focus-invite'],undefined)
    assert.equal(req.headers()['referer'],undefined)
    assert.ok(!req.url().includes(invitation.proof))
    return route.fulfill({json:rotated?(standby?{...unavailable,standby:sealed}:sealed):{...sealed,expires:sealed.expires-1}})
  }
  if(req.url().startsWith('https://unavailable-class-only.trycloudflare.com/'))return route.abort('connectionclosed')
  if(![target+reportPath,replacement+reportPath].includes(req.url())){
    errors.push('unexpected URL')
    return route.abort()
  }
  const headers={'Access-Control-Allow-Origin':new URL(demoUrl).origin,'Access-Control-Allow-Methods':'POST',
    'Access-Control-Allow-Headers':'Content-Type, X-Focus-Invite'}
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers})
  assert.equal(req.headers()['x-focus-invite'],invitation.proof)
  assert.equal(req.headers()['referer'],undefined)
  const input=req.postDataJSON()
  if(req.postData()==='{}'){
    if(rotated&&req.url()===target+reportPath)return route.abort('connectionclosed')
    // The first two checks fail without submitting the participant's answers.
    if(++checks<=2)return route.abort('connectionclosed')
    return route.fulfill({status:400,headers,json:{error:'input'}})
  }
  if(rotated){
    assert.equal(req.url(),replacement+reportPath)
    assert.deepEqual(input,reportInput(record))
    recoveredPosts++
    return route.fulfill({status:200,headers,json:report})
  }
  calls++
  if(calls===4)simulatedInput=input
  else assert.deepEqual(input,reportInput(record))
  if(calls===1)return route.fulfill({status:502,headers,json:{error:'offline'}})
  if(calls===2||calls===4){
    const full=await generate(input,{apiKey:'test-only',request:async()=>Response.json({
      status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(scenes)}]}]})})
    return route.fulfill({status:200,headers,json:full})
  }
  return route.fulfill({status:429,headers,json:{error:'exhausted'}})
})
try{
  await page.goto(invitation.url)
  await page.getByText('AI 内测 · 评估前可选择本地报告').waitFor({state:'attached'})
  assert.equal(page.url(),demoUrl)
  await btn('稍后再说').click()
  await page.locator('.goal>label').first().click()
  await btn('开始评估').click()
  for(let i=0;i<4;i++)await page.locator('.segments').nth(i).locator('label').first().click()
  assert.match(await page.locator('.report-choice').innerText(),/邀请者的电脑/)
  const local=page.getByLabel('仅在本机分析')
  await local.check()
  await btn('进入第一项').waitFor()
  await local.uncheck()
  await btn('同意并进入第一项').click()
  const cached=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)).series[0],storageKey)
  const {reportConsent}=await cached()
  assert.equal(reportConsent,invitation.expires)
  assert.equal(calls,0)
  await btn('退出评估').click()
  const setData=async s=>{
    await page.evaluate(({key,s})=>localStorage.setItem(key,JSON.stringify({series:[s],logs:[]})),{key:storageKey,s})
    await page.reload()
    await btn('个人报告').click()
  }
  await setData({...record,aiReport:report})
  const ai=page.locator('.style-card')
  assert.doesNotMatch(await ai.innerText(),/上次短评/)
  assert.match(await page.locator('.old-brief').textContent(),/上次短评/)
  assert.deepEqual(await page.locator('.radar .rate').allTextContents(),report.scores.map(String))
  await setData(record)
  assert.equal(calls,0)
  await setData({...record,reportConsent})
  await btn('重试分析').waitFor()
  assert.match(await ai.innerText(),/未连上内测通道/)
  assert.equal(calls,0)
  assert.equal(refreshes,1)
  await page.screenshot({path:'test-results/channel-unreachable.png'})
  rotated=true
  await btn('重试分析').click()
  await ai.locator('[role=alert]').or(page.locator('[data-source=openai]')).first().waitFor()
  assert.equal(recoveredPosts,1,'旧通道关闭后，应找到同一邀请下的新地址并只提交一次')
  assert.equal(refreshes,2)
  assert.deepEqual((await cached()).results,JSON.parse(JSON.stringify(record.results)))
  await page.reload()
  await btn('个人报告').click()
  await page.locator('[data-source=openai]').waitFor()
  assert.equal(recoveredPosts,1)
  standby=true
  await setData({...record,reportConsent,reportAttempt:'unreachable'})
  await btn('重试分析').click()
  await page.locator('[data-source=openai]').waitFor()
  assert.equal(recoveredPosts,2,'最新主地址不可用时，使用同一邀请下的备用，只提交一次')
  assert.equal(refreshes,3)
  assert.deepEqual((await cached()).results,JSON.parse(JSON.stringify(record.results)))
  await page.screenshot({path:'test-results/channel-recovered.png'})
  rotated=false
  await setData({...record,reportConsent,reportAttempt:'unreachable'})
  await btn('重试分析').click()
  await page.getByText(/暂时连不上/).waitFor()
  assert.match(await ai.innerText(),/暂时连不上/)
  assert.equal(await btn('生成 AI 分析').count(),0)
  await btn('重试分析').click()
  await ai.locator('[data-advice=gpt]').waitFor()
  assert.equal(await ai.locator('.scene-work p').innerText(),scenes.work)
  assert.equal(await ai.locator('.training-points').getAttribute('data-source'),'gpt')
  assert.ok((await ai.locator('.training-points li').nth(1).innerText()).includes(scenes.science))
  assert.deepEqual(await page.locator('.radar .rate').allTextContents(),profile(record).axes.map(a=>String(a.score)))
  assert.equal(calls,2)
  await page.reload()
  await btn('个人报告').click()
  await ai.locator('[data-advice=gpt]').waitFor()
  assert.equal(calls,2)
  const saved=await page.evaluate(()=>JSON.stringify({...localStorage,...sessionStorage}))
  assert.ok(!saved.includes(invitation.proof))
  await page.setViewportSize({width:375,height:812})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await setData({...record,reportConsent})
  await page.getByText(/本轮内测的 AI 次数已用完/).waitFor()
  assert.equal(await btn('重试分析').count(),0)
  assert.equal(await btn('随机生成').count(),0)
  const original=await cached()
  await btn('管理员入口').click()
  await page.locator('input[type=password]').fill('admin')
  await btn('进入管理模式').click()
  const simulate=btn('随机生成')
  assert.match(await simulate.innerText(),/1 次/)
  await simulate.click()
  await ai.locator('[data-advice=gpt]').waitFor()
  const simulation=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).simulation,adminStorageKey)
  assert.ok((await ai.locator('.training-points li').nth(1).innerText()).includes(scenes.science))
  assert.equal(simulation.reportConsent,invitation.expires)
  assert.deepEqual(simulatedInput,reportInput(simulation))
  assert.deepEqual(await cached(),original)
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.screenshot({path:'test-results/simulation-invite-mobile.png'})
  await page.reload()
  await btn('个人报告').click()
  await ai.locator('[data-advice=gpt]').waitFor()
  assert.equal(calls,4)
  await btn('退出管理模式').click()
  await page.goto(invitation.url.replace('sample-test-only','someone-else'))
  await page.getByText('邀请已失效 · 可继续本地评估').waitFor({state:'attached'})
  assert.equal(await btn('生成 AI 分析').count(),0)
  assert.equal(calls,4)
  await btn('管理员入口').click()
  await page.locator('input[type=password]').fill('admin')
  await btn('进入管理模式').click()
  await btn('连接 AI').click()
  const field=page.getByLabel('完整内测邀请链接')
  await field.fill(invitation.url.replace('sample-test-only','invalid-host'))
  await btn('使用邀请').click()
  await page.getByText(/链接不完整/).waitFor()
  assert.equal(page.url(),demoUrl)
  await field.fill(invitation.url)
  await btn('使用邀请').click()
  await page.getByText('AI 内测 · 评估前可选择本地报告').waitFor({state:'attached'})
  assert.match(await btn('随机生成').innerText(),/AI · 1 次/)
  assert.equal(await btn('连接 AI').count(),0)
  assert.equal(page.url(),demoUrl)
  assert.equal(calls,4)
  assert.ok(!await page.evaluate(proof=>JSON.stringify({...localStorage,...sessionStorage}).includes(proof),invitation.proof))
  assert.deepEqual(errors,[])
  console.log('Signed invite: consent, automatic reports, simulation, privacy, cache, failure and quota passed.')
}catch(error){
  console.log(errors,(await page.locator('body').innerText()).slice(0,260))
  throw error
}finally{await browser.close()}
