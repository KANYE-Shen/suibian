import {createServer} from 'node:http'
import {timingSafeEqual} from 'node:crypto'
import {demoUrl,reportPath} from '../src/invitation.ts'
import {summarize,validReport} from '../src/ai.ts'
import {validInput} from './report.mjs'
import {invitationLifetime} from './invitations.mjs'

const site=new URL(demoUrl).origin
const local='http://127.0.0.1:8787'
export async function localReady(){
  const res=await fetch(local,{redirect:'error',signal:AbortSignal.timeout(3000)})
  return res.ok&&(await res.text()).includes('<html lang="zh-CN" data-ai="available">')
}

// Only the structured report request crosses the loopback boundary. No client headers are forwarded.
async function localReport(input,signal){
  return fetch(local+reportPath,{method:'POST',signal,redirect:'error',
    headers:{Origin:local,'Content-Type':'application/json'},body:JSON.stringify(input)})
}

export function classroom({limit=100,send=localReport,onUse=()=>{},ready}={}){
  let used=0,pending=0,invite
  if(!Number.isInteger(limit)||limit<1||limit>100)throw Error('内测次数须在 1 到 100 之间。')
  const server=createServer({requestTimeout:15000,headersTimeout:10000},async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    const reply=(status,body)=>{
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'})
      res.end(JSON.stringify(body))
    }
    if(req.url!==reportPath||!['OPTIONS','POST'].includes(req.method))return reply(404,{error:'unknown'})
    if(req.headers.origin!==site)return reply(403,{error:'origin'})
    res.setHeader('Access-Control-Allow-Origin',site)
    res.setHeader('Vary','Origin')
    if(req.method==='OPTIONS'){
      res.setHeader('Access-Control-Allow-Methods','POST')
      res.setHeader('Access-Control-Allow-Headers','Content-Type, X-Focus-Invite')
      res.setHeader('Access-Control-Max-Age','600')
      return reply(204)
    }
    const proof=Buffer.from(req.headers['x-focus-invite']||'')
    if(!invite||proof.length!==invite.proof.length||!timingSafeEqual(proof,invite.proof))
      return reply(403,{error:'expired'})
    if(Date.now()>=invite.expires)return reply(410,{error:'expired'})
    if(req.headers['content-type']!=='application/json')return reply(415,{error:'input'})
    // Fail the browser's empty probe before it sends a user's answers.
    if(ready&&!await ready().catch(()=>false))return reply(503,{error:'offline'})
    let input
    try{
      const chunks=[]
      let bytes=0
      for await(const chunk of req){
        bytes+=chunk.length
        if(bytes>48000)return reply(413,{error:'size'})
        chunks.push(chunk)
      }
      input=JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if(!validInput(input))return reply(400,{error:'input'})
    }catch{return reply(400,{error:'input'})}
    // Reserve atomically before contacting the paid service. A failed call may still incur charges.
    if(Date.now()>=invite.expires)return reply(410,{error:'expired'})
    if(used>=limit)return reply(429,{error:'exhausted'})
    if(pending>=2)return reply(429,{error:'busy'})
    pending++
    used++
    const closed=new AbortController()
    res.on('close',()=>closed.abort())
    const signal=AbortSignal.any([AbortSignal.timeout(47000),closed.signal])
    try{
      onUse(used)
      const upstream=await send(input,signal)
      const body=await upstream.json()
      if(!upstream.ok){
        const error=['format','timeout','incomplete','busy'].includes(body?.error)?body.error:'offline'
        return reply(error==='busy'?429:502,{error})
      }
      if(!validReport(body,summarize(input).anchors))return reply(502,{error:'format'})
      const {scores,style,brief,evidence,portrait}=body
      return reply(200,{scores,style,brief,evidence,portrait})
    }catch{return reply(502,{error:signal.aborted?'timeout':'offline'})}
    finally{pending--}
  })
  function activate({proof,expires},alreadyUsed=0){
    if(invite||!proof||!Number.isSafeInteger(expires)||expires>Date.now()+invitationLifetime)
      throw Error('请检查邀请有效期。')
    if(!Number.isInteger(alreadyUsed)||alreadyUsed<0||alreadyUsed>limit)throw Error('内测次数异常。')
    used=alreadyUsed
    invite={proof:Buffer.from(proof),expires}
  }
  return {server,activate}
}
