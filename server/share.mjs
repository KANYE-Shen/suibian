import {spawn} from 'node:child_process'
import {join} from 'node:path'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {createInterface} from 'node:readline'
import {watchFile,unwatchFile} from 'node:fs'
import {writeFile} from 'node:fs/promises'
import {ownerKey,userFolder,issueInvitation,invitationLifetime} from './invitations.mjs'
import {classroom,localReady} from './classroom.mjs'
import {demoUrl,reportPath} from '../src/invitation.ts'

const link=join(userFolder,'invite.txt')
const stop=join(userFolder,'stop')
const log=join(userFolder,'class-status.txt')
const time=ms=>new Date(ms).toLocaleString('zh-CN',{timeZone:'Asia/Hong_Kong',hour12:false})
const limit=100

async function open(){
  const key=await ownerKey()
  if(!await localReady().catch(()=>false)){
    if(!process.argv.includes('--preconnect'))throw Error('请先启动本机 AI，完成密钥输入，保持 8787 服务运行。')
    console.log('先开通邀请。本机 AI 就绪前暂停报告提交，不占用额度。')
  }
  let end=0,used=0
  function status(state){
    const description=state+' · 已提交 '+used+' / '+limit+' 次'+(end?' · 北京时间 '+time(end)+' 结束':'')
    console.log(description)
    return writeFile(log,description+'\n','utf8')
  }
  const {server,activate}=classroom({limit,ready:localReady,onUse:n=>{used=n;void status('内测中').catch(()=>{})}})
  // Bind before starting the tunnel. A second launch must not replace an active invitation.
  server.listen(8788,'127.0.0.1')
  await once(server,'listening')
  let expiry,stopping=false,origin,checking=false
  const protocol=process.argv.includes('--http2')?['--protocol','http2']:[]
  const tunnel=spawn('cloudflared',['tunnel','--no-autoupdate',...protocol,'--url','http://127.0.0.1:8788'],{
    windowsHide:true,stdio:['ignore','pipe','pipe'],
    env:{PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,USERPROFILE:process.env.USERPROFILE,
      HOME:process.env.HOME,TEMP:process.env.TEMP,TMP:process.env.TMP}
  })
  const startup=setTimeout(()=>shutdown('未能建立内测通道，请检查 Cloudflare 网络连接。',1),30*60*1000)
  function shutdown(reason,exitCode=0){
    if(stopping)return
    stopping=true
    clearTimeout(startup)
    clearTimeout(expiry)
    unwatchFile(stop)
    server.close()
    server.closeAllConnections()
    if(tunnel.pid&&tunnel.exitCode===null)tunnel.kill()
    process.exitCode=exitCode
    void status(reason)
  }
  tunnel.on('error',()=>shutdown('无法启动 cloudflared，请检查安装。',1))
  tunnel.on('exit',()=>shutdown('内测通道已断开。',1))
  process.on('SIGINT',()=>shutdown('已手动停止内测。'))
  process.on('SIGTERM',()=>shutdown('已停止内测。'))
  const start=Date.now()
  watchFile(stop,{interval:1000},stats=>{if(stats.mtimeMs>=start)shutdown('已手动停止内测。')})
  await status('正在连接 Cloudflare')
  async function activateReady(){
    // An edge registration can precede public DNS by several minutes. Keep that same hostname.
    const intervals=[2000,5000,12000,25000,45000]
    while(!stopping){
      await delay(intervals.shift()??60000,undefined,{ref:false})
      if(stopping)return
      try{
        const res=await fetch(origin+reportPath,{method:'POST',redirect:'error',
          headers:{Origin:new URL(demoUrl).origin,'Content-Type':'application/json'},
          body:'{}',signal:AbortSignal.timeout(6000)})
        if(res.status===403&&(await res.json()).error==='expired')return publish()
        console.error('内测接口还在连接，HTTP '+res.status)
      }catch(e){console.error('等待公网解析',e.cause?.code||e.name)}
    }
  }
  const receive=line=>{
    if(/ERR |failed to request|error requesting|not defined|Incorrect Usage/i.test(line)){
      console.error(line.replace(/https?:\/\/[^\s]+/g,'[address]').slice(0,260))
    }
    const addr=line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/)
    if(addr&&!origin)origin=addr[0]
    if(!origin||checking||stopping||!line.includes('Registered tunnel connection'))return
    checking=true
    console.log('正在确认公网地址',line.match(/protocol=\w+/)?.[0]||'',line.match(/location=\w+/)?.[0]||'')
    void activateReady()
  }
  function publish(){
    if(stopping)return
    clearTimeout(startup)
    end=Date.now()+invitationLifetime
    const invitation=issueInvitation(key,origin,end)
    activate(invitation)
    expiry=setTimeout(()=>shutdown('内测已到期。'),end-Date.now())
    writeFile(link,invitation.url+'\n',{mode:0o600}).then(()=>{
      if(stopping)return
      console.log('把这个文件里的完整邀请链接发给同学',link)
      console.log('保持电脑联网。按 Ctrl+C 或双击「停止同学内测」可提前关闭。')
      return status('内测中')
    }).catch(()=>shutdown('无法保存邀请信息。',1))
  }
  for(const input of [tunnel.stdout,tunnel.stderr])createInterface({input}).on('line',receive)
}
if(process.argv.includes('--stop')){
  await writeFile(stop,'stop\n')
  console.log('已通知内测服务停止。本机 AI 仍可使用。')
}else{
  open().catch(e=>{
    console.error(e.code==='EADDRINUSE'?'内测端口已在使用，请勿重复启动。':e.message)
    process.exitCode=1
  })
}
