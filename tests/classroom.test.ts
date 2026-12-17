import assert from 'node:assert/strict'
import test from 'node:test'
import {generateKeyPairSync} from 'node:crypto'
import {once} from 'node:events'
import {issueInvitation,invitationLifetime} from '../server/invitations.mjs'
import {classroom} from '../server/classroom.mjs'
import {readUsage} from '../server/upgrade.mjs'
import {reportInput} from '../src/ai.ts'
import {verifyInvitation,demoUrl,reportPath} from '../src/invitation.ts'
import {sealRoute,openRoute} from '../src/classRoute.ts'
import {sample} from './profile-fixture.ts'

const pair=generateKeyPairSync('ec',{namedCurve:'prime256v1'})
const domain='https://an-invited-class.trycloudflare.com'
const origin=new URL(demoUrl).origin
const invite=issueInvitation(pair.privateKey,domain,Date.now()+500000)
const input=reportInput(sample())!
const answer={style:'稳步巡航型',brief:'冲突答对8/14，换方向时先盯住中间的箭头。',scores:[90,85,81,68,70,77],
  evidence:['漏按两次','常规条件反应稳定','该停时仍有误按','冲突下容易出错','匹配时有遗漏','切换规则略慢']}

test('只有签过名的有效邀请才能指定接收作答的地址',async()=>{
  const token=invite.url.split('#invite=')[1]
  const publicKey=pair.publicKey.export({format:'jwk'})
  assert.deepEqual(await verifyInvitation(token,publicKey),{origin:domain,proof:invite.proof,expires:invite.expires})
  for(const t of [token.replace('an-invited-class','changed'),token.replace('an-invited-class','test.com'),
    token.replace(String(invite.expires),String(invite.expires+1)),token+'/',token.slice(0,-1)]){
    assert.equal(await verifyInvitation(t,publicKey),null)
  }
  assert.equal(await verifyInvitation(token,publicKey,invite.expires),null)
  assert.throws(()=>issueInvitation(pair.privateKey,'https://unrelated.example',invite.expires))
})

test('新邀请在 48 小时内有效，网关和网页使用同一到期时间',async()=>{
  const now=Date.now()
  assert.equal(invitationLifetime,48*3600000)
  const next=issueInvitation(pair.privateKey,domain,now+invitationLifetime)
  const token=next.url.split('#invite=')[1]
  const key=pair.publicKey.export({format:'jwk'})
  assert.equal((await verifyInvitation(token,key,next.expires-1))?.expires,next.expires)
  assert.equal(await verifyInvitation(token,key,next.expires),null)
  assert.doesNotThrow(()=>classroom().activate(next))
  assert.throws(()=>classroom().activate({...next,expires:Date.now()+invitationLifetime+60000}))
})

test('内测备用连接仅限原邀请，不能更换来源、期限、域名或篡改密文',async()=>{
  const active={origin:domain,proof:invite.proof,expires:invite.expires}
  const recovery='https://backup-only.trycloudflare.com'
  const sealed=await sealRoute(active,recovery)
  assert.ok(!JSON.stringify(sealed).includes(active.proof))
  assert.equal(await openRoute(active,sealed),recovery)
  assert.equal(await openRoute({...active,origin:recovery},sealed),null)
  assert.equal(await openRoute({...active,expires:invite.expires+1},sealed),null)
  assert.equal(await openRoute({...active,proof:'other'},sealed),null)
  assert.equal(await openRoute(active,{...sealed,data:sealed.data.slice(4)}),null)
  await assert.rejects(sealRoute(active,'https://unrelated.example'),/Invalid/)
})

async function setup(limit:number,send:Function,expires=invite.expires,alreadyUsed=0,ready?:()=>Promise<boolean>){
  const {server,activate}=classroom({limit,send,ready})
  activate({...invite,expires},alreadyUsed)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const url='http://127.0.0.1:'+server.address().port+reportPath
  const headers={origin,'Content-Type':'application/json','X-Focus-Invite':invite.proof}
  const post=(data:unknown=input,patch:Record<string,string>={})=>fetch(url,{method:'POST',headers:{...headers,...patch},body:JSON.stringify(data)})
  return {url,post,server,headers}
}

test('限报告接口，身份、来源、格式、超大请求均先检查，禁止泄漏上游额外字段',async()=>{
  let count=0
  const {url,post,server,headers}=await setup(2,async(data:unknown)=>{
    count++
    assert.deepEqual(data,input)
    return Response.json({...answer,privateInternal:'should not cross'})
  })
  try{
    assert.equal((await fetch(new URL('/',url))).status,404)
    assert.equal((await fetch(url)).status,404)
    const cors=await fetch(url,{method:'OPTIONS',headers})
    assert.equal(cors.status,204)
    assert.equal(cors.headers.get('Access-Control-Allow-Origin'),origin)
    const foreign=await post(input,{origin:'https://different.example'})
    assert.equal(foreign.status,403)
    assert.equal(foreign.headers.get('Access-Control-Allow-Origin'),null)
    assert.equal((await post(input,{'X-Focus-Invite':'a'.repeat(86)})).status,403)
    assert.equal((await post(input,{'X-Focus-Invite':''})).status,403)
    assert.equal((await post({...input,remark:'私人备注'})).status,400)
    assert.equal((await post('a'.repeat(50000))).status,413)
    assert.equal(count,0)
    assert.deepEqual(await (await post()).json(),answer)
    assert.equal(count,1)
  }finally{server.close()}
})

test('网关交接只认原期限与最终次数，拒绝陌生模拟资料，余额延续',async()=>{
  const when=new Date(invite.expires).toLocaleString('zh-CN',{timeZone:'Asia/Hong_Kong',hour12:false})
  const status='已手动停止内测。 · 已提交 99 / 100 次 · 北京时间 '+when+' 结束'
  const used=readUsage(status,invite.expires,'已手动停止内测。')
  assert.equal(used,99)
  assert.throws(()=>readUsage(status,invite.expires+60000,'已手动停止内测。'))
  assert.throws(()=>readUsage(status,invite.expires,'内测中'))
  assert.throws(()=>classroom().activate(invite,101))
  let calls=0
  const {post,server}=await setup(100,async()=>{calls++;return Response.json(answer)},invite.expires,used)
  try{
    assert.equal((await post({...input,extra:{simulationId:'other'}})).status,400)
    assert.equal((await post({...input,extra:{simulationId:'cs-lecture'}})).status,200)
    assert.equal((await post()).status,429)
    assert.equal(calls,1)
  }finally{server.close()}
})

test('重启后同一链接等本机密钥就绪，等待时拒收作答并保留额度',async()=>{
  let available=false,requests=0
  const {server,post}=await setup(1,async()=>{requests++;return Response.json(answer)},invite.expires,0,async()=>available)
  try{
    assert.equal((await post({})).status,503)
    assert.equal((await post()).status,503)
    assert.equal(requests,0)
    available=true
    assert.equal((await post({})).status,400)
    assert.equal((await post()).status,200)
    assert.equal(requests,1)
    assert.equal((await post()).status,429)
  }finally{server.close()}
})

test('到期拒绝，单轮最多100次，失败也占一次，并发时不超支',async()=>{
  assert.throws(()=>classroom({limit:101}))
  const closed=await setup(1,()=>assert.fail('expired'),Date.now()-300)
  try{assert.equal((await closed.post()).status,410)}finally{closed.server.close()}
  const enter=Promise.withResolvers<void>(),leave=Promise.withResolvers<void>()
  let calls=0
  const {post,server}=await setup(1,async()=>{
    calls++
    enter.resolve()
    await leave.promise
    return Response.json({error:'auth',secret:'sensitive'},{status:502})
  })
  try{
    const first=post()
    await enter.promise
    const next=await post()
    assert.equal(next.status,429)
    assert.deepEqual(await next.json(),{error:'exhausted'})
    leave.resolve()
    assert.deepEqual(await (await first).json(),{error:'offline'})
    assert.equal((await post()).status,429)
    assert.equal(calls,1)
  }finally{leave.resolve();server.close()}
})
