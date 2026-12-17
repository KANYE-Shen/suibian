import {setTimeout as delay} from 'node:timers/promises'
import {sealRoute,openRoute} from '../src/classRoute.ts'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {readFile,writeFile} from 'node:fs/promises'
import {watchFile,unwatchFile,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {userFolder,invitationLifetime} from './invitations.mjs'
import {demoUrl,reportPath,verifyInvitation} from '../src/invitation.ts'
import key from '../src/invite-public.json' with {type:'json'}

const link=(await readFile(join(userFolder,'invite.txt'),'utf8')).trim()
const current=link.startsWith(demoUrl+'#invite=')&&await verifyInvitation(new URL(link).hash.slice(8),key)
if(!current||current.expires-Date.now()>invitationLifetime)throw Error('No active invitation')
const site=new URL(demoUrl).origin
const gateway='http://127.0.0.1:8788'
const stop=join(userFolder,'stop')
const started=Date.now()
const check=async(origin=gateway)=>{try{
  const response=await fetch(origin+reportPath,{method:'POST',signal:AbortSignal.timeout(3000),redirect:'error',
    headers:{Origin:site,'X-Focus-Invite':current.proof,'Content-Type':'application/json'},body:'{}'})
  return response.status===400&&(await response.json()).error==='input'
}catch{return false}}
if(!await check())throw Error('Current gateway not available')
const protocol=process.argv.includes('--http2')?['--protocol','http2']:[]
const tunnel=spawn('cloudflared',['tunnel','--no-autoupdate',...protocol,'--url',gateway],{
  windowsHide:true,stdio:['ignore','ignore','pipe'],
  env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,USERPROFILE:process.env.USERPROFILE,
       HOME:process.env.HOME,TEMP:process.env.TEMP,TMP:process.env.TMP}
})
let registered=false,host,closed=false
const shutdown=()=>{closed=true;if(tunnel.pid&&tunnel.exitCode===null)tunnel.kill()}
// A staged connection can survive a single in-place gateway handoff.
const staged=process.argv.includes('--stage')
const handoff=()=>staged&&readFileSync(stop,'utf8').trim()==='upgrade '+current.expires
watchFile(stop,{interval:1000},s=>{
  if(s.mtimeMs<started)return
  try{if(handoff())return}catch{}
  shutdown()
})
const expiry=setTimeout(shutdown,current.expires-Date.now())
const monitor=setInterval(async()=>{
  if(!await check()&&(!staged||!await delay(5000).then(()=>check())))shutdown()
},30000)
const startLimit=setTimeout(()=>{console.error('备用通道未能通过连接检查');shutdown()},600000)
process.on('SIGINT',shutdown)
process.on('SIGTERM',shutdown)
tunnel.on('error',()=>{console.error('无法运行 cloudflared');shutdown()})
tunnel.on('close',()=>{closed=true;clearTimeout(expiry);clearInterval(monitor);clearTimeout(startLimit);unwatchFile(stop);console.log('备用通道已关闭')})
createInterface({input:tunnel.stderr}).on('line',async line=>{
  // Never log the signed origin, tunnel name or headers.
  if(!registered&&/\bERR\b/.test(line)){
    const reason=/timeout|deadline exceeded/i.test(line)?'连接超时':/resolve|lookup/i.test(line)?'域名解析失败':
      /reset|closed|EOF/i.test(line)?'连接断开':'连接失败'
    console.error((host?'网关注册':'临时域名申请')+' · '+reason)
  }
  host??=line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/)?.[0]
  if(registered||!host||!line.includes('Registered tunnel connection'))return
  registered=true
  console.log('正在验证备用通道')
  while(!closed){
    await delay(5000,undefined,{ref:false})
    if(closed||!await check(host))continue
    try{
      const route=await sealRoute(current,host)
      const file=new URL('../src/invite-recovery.json',import.meta.url)
      const previous=JSON.parse(await readFile(file,'utf8'))
      // Keep one verified fallback for the same gateway. Do not carry it across a handoff.
      if(!staged){
        for(const candidate of [previous,previous.standby]){
          const priorHost=await openRoute(current,candidate)
          if(!priorHost||priorHost===host||!await check(priorHost))continue
          const {expires,iv,data}=candidate
          route.standby={expires,iv,data}
          break
        }
      }
      if(closed)return
      await writeFile(file,JSON.stringify(route,null,2)+'\n')
      clearTimeout(startLimit)
      console.log('备用通道可用。保持窗口打开，将 src/invite-recovery.json 发布到演示站根目录。新版页面能自动读取。')
    }catch{
      console.error('未能保存备用通道配置')
      shutdown()
    }
    break
  }
})
