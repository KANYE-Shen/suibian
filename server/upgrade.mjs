// Transfer a live 2.5 invitation to the current gateway. Never issue a new invitation.
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {readFile,stat,writeFile} from 'node:fs/promises'
import {watchFile,unwatchFile,writeFileSync} from 'node:fs'
import {userFolder,invitationLifetime} from './invitations.mjs'
import {classroom,localReady} from './classroom.mjs'
import {demoUrl,reportPath,verifyInvitation} from '../src/invitation.ts'
import {openRoute} from '../src/classRoute.ts'
import key from '../src/invite-public.json' with {type:'json'}
import route from '../src/invite-recovery.json' with {type:'json'}

const log=join(userFolder,'class-status.txt')
const stop=join(userFolder,'stop')
const time=ms=>new Date(ms).toLocaleString('zh-CN',{timeZone:'Asia/Hong_Kong',hour12:false})
const line=(state,used,expires)=>state+' · 已提交 '+used+' / 100 次 · 北京时间 '+time(expires)+' 结束'
const stopped='已手动停止内测。'
export function readUsage(text,expires,state){
  const used=Number(/已提交 (\d+) /.exec(text)?.[1])
  if(!(used>=0&&used<=100)||text.trim()!==line(state,used,expires))throw Error('无法确认原邀请的状态和次数。')
  return used
}

async function main(){
  const link=(await readFile(join(userFolder,'invite.txt'),'utf8')).trim()
  const invite=link.startsWith(demoUrl+'#invite=')&&await verifyInvitation(new URL(link).hash.slice(8),key)
  if(!invite||invite.expires-Date.now()>invitationLifetime)throw Error('邀请未生效或已到期。')
  const {expires,proof}=invite
  const gateway='http://127.0.0.1:8788'
  const marker='upgrade '+expires
  const usage=async state=>readUsage(await readFile(log,'utf8'),expires,state)
  if(!await localReady())throw Error('本机 AI 尚未准备好。')
  const check=async origin=>{
    const res=await fetch(origin+reportPath,{method:'POST',redirect:'error',signal:AbortSignal.timeout(6000),
      headers:{Origin:new URL(demoUrl).origin,'Content-Type':'application/json','X-Focus-Invite':proof},body:'{}'})
    if(res.status!==400||(await res.json()).error!=='input')throw Error('网关未就绪。')
  }
  let used=0,closing=false
  const status=state=>writeFileSync(log,line(state,used,expires)+'\n','utf8')
  const {server,activate}=classroom({ready:localReady,onUse:n=>{used=n;status('内测中')}})
  if(!process.argv.includes('--resume')){
    const replacement=await openRoute(invite,route)
    if(!replacement)throw Error('先准备已验签的备用通道。')
    await check(gateway)
    await check(replacement)
    used=await usage('内测中')
    if(Date.now()-(await stat(log)).mtimeMs<55000)throw Error('最近有同学提交，请在网关空闲后升级。')
    if(process.argv.includes('--check'))return console.log('原邀请、本机服务及备用通道可用，已提交',used)
    if(!process.argv.includes('--handoff'))throw Error('需要明确指定 --handoff。')
    // The old process flushes its final counter as it closes the listener.
    await writeFile(stop,marker+'\n')
  }
  let final
  for(let i=0;i<45;i++){
    await delay(100)
    try{final=await usage(stopped);break}catch{}
  }
  if(final===undefined||final<used||(await readFile(stop,'utf8')).trim()!==marker)throw Error('未取得原网关最终次数，停止接管。')
  server.listen(8788,'127.0.0.1')
  await once(server,'listening')
  let expiry
  const shutdown=state=>{
    if(closing)return
    closing=true
    unwatchFile(stop)
    clearTimeout(expiry)
    server.close()
    server.closeAllConnections()
    status(state)
  }
  used=final
  try{
    if((await readFile(stop,'utf8')).trim()!==marker||Date.now()>=expires)throw Error('内测已经停止。')
    activate(invite,used)
    status('内测中')
    watchFile(stop,{interval:1000},()=>shutdown(stopped))
    process.on('SIGINT',()=>shutdown(stopped))
    process.on('SIGTERM',()=>shutdown(stopped))
    expiry=setTimeout(()=>shutdown('内测已到期。'),expires-Date.now())
    console.log(line('已接管',used,expires))
  }catch(e){shutdown(stopped);throw e}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  main().catch(e=>{console.error(e.message);process.exitCode=1})
}
