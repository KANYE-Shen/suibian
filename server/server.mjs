import {createServer} from 'node:http'
import {readFile,stat} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {createInterface} from 'node:readline/promises'
import {Writable} from 'node:stream'
import { createV3Handler, loadServerEnv } from './v3Server.mjs'

const pageFile=new URL('../index.html',import.meta.url)
const reportFile=new URL('./report.mjs',import.meta.url)
const rulesFile=new URL('../src/reportRules.ts',import.meta.url)

export function app({html,apiKey,model,request,v3={}}){
  let inFlight=0
  const v3Env = {
    ...process.env,
    OPENAI_MODEL: model ?? process.env.OPENAI_MODEL,
    ...v3.env,
  }
  const publicBeta = v3Env.PUBLIC_BETA === 'true'
  const v3Handler=createV3Handler({...v3,env:v3Env,request:v3.request??request??fetch})
  return createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('X-Frame-Options','DENY')
    const reply=(code,body)=>{
      res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'})
      res.end(JSON.stringify(body))
    }
    if(req.url?.startsWith('/api/v3/')){
      const originHeader=req.headers.origin
      const configured=(v3Env.CORS_ORIGINS||'').split(',').map(value=>value.trim()).filter(Boolean)
      const allowed=configured.length?configured.includes(originHeader):[
        'https://kanye-shen.github.io','http://localhost','http://127.0.0.1','http://[::1]',
      ].some(value=>originHeader===value||originHeader?.startsWith(value+':'))
      const sameHost = publicBeta && URL.canParse(originHeader) && new URL(originHeader).host === req.headers.host
      if(originHeader&&!allowed&&!sameHost)return reply(403,{message:'这个网页地址不在允许列表里。'})
      if(originHeader){
        res.setHeader('Access-Control-Allow-Origin',originHeader)
        res.setHeader('Access-Control-Allow-Credentials','true')
        res.setHeader('Vary','Origin')
      }
      if(req.method==='OPTIONS'){
        res.writeHead(204,{
          'Access-Control-Allow-Methods':'GET, POST, PUT, OPTIONS',
          'Access-Control-Allow-Headers':'Content-Type, X-Guest-Id, Authorization',
          'Access-Control-Max-Age':'600',
        })
        return res.end()
      }
      return v3Handler(req,res)
    }
    if (publicBeta && (req.method === 'GET' || req.method === 'HEAD')) {
      if (!URL.canParse(req.url || '/', 'http://localhost')) return reply(400, { error: 'url' })
      const pathname = new URL(req.url || '/', 'http://localhost').pathname
      const page = pathname === '/' || pathname === '/index.html'
      if (page || pathname === '/invite-recovery.json') {
        const file = page ? pageFile : new URL('../invite-recovery.json', import.meta.url)
        const content = (page ? html : undefined) ?? await readFile(file).catch(() => null)
        if (!content) return reply(503, { error: 'offline' })
        res.writeHead(200, {
          'Content-Type': page ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8',
          'Content-Length': Buffer.byteLength(content),
        })
        return res.end(req.method === 'HEAD' ? undefined : content)
      }
    }
    const origin='http://127.0.0.1:'+req.socket.localPort
    if(req.headers.host!==origin.slice(7))return reply(403,{error:'origin'})
    if(req.method==='GET'&&(req.url==='/'||req.url==='/index.html')){
      const source=html??await readFile(pageFile,'utf8').catch(()=>null)
      if(!source)return reply(503,{error:'offline'})
      const page=apiKey?source.replace('<html lang="zh-CN">','<html lang="zh-CN" data-ai="available">'):source
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
      return res.end(page)
    }
    if(req.method!=='POST'||req.url!=='/api/focus-report')return reply(404,{error:'unknown'})
    if(req.headers.origin!==origin||req.headers['content-type']!=='application/json')return reply(403,{error:'origin'})
    if(!apiKey)return reply(503,{error:'disabled'})
    // Pick up prompt updates without re-entering the key or interrupting a report in progress.
    let report
    try{
      const version=(await stat(reportFile)).mtimeMs+'-'+(await stat(rulesFile)).mtimeMs
      report=await import('./report.mjs?version='+version)
    }catch{return reply(503,{error:'offline'})}
    let input
    try{
      const chunks=[]
      let len=0
      for await(const chunk of req){
        len+=chunk.length
        if(len>48000)return reply(413,{error:'size'})
        chunks.push(chunk)
      }
      input=JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if(!report.validInput(input))throw Error('input')
    }catch{return reply(400,{error:'input'})}
    if(inFlight>=2)return reply(429,{error:'busy'})
    const disconnected=new AbortController()
    res.on('close',()=>disconnected.abort())
    const signal=AbortSignal.any([AbortSignal.timeout(45000),disconnected.signal])
    inFlight++
    try{
      const result=await report.generate(input,{apiKey,model,signal,request})
      reply(200,result)
    }catch(e){
      if(e.message==='input')return reply(400,{error:'input'})
      const error=['busy','format','incomplete','auth','quota','model'].includes(e.message)?e.message:signal.aborted?'timeout':'provider'
      reply(error==='busy'?429:502,{error})
    }finally{inFlight--}
  })
}

async function promptForKey(){
  if(!process.stdin.isTTY)throw Error('请在本机终端运行，或配置 OPENAI_API_KEY。')
  const silent=new Writable({write(_chunk,_encoding,next){next()}})
  const reader=createInterface({input:process.stdin,output:silent,terminal:true,historySize:0})
  console.log('粘贴本次使用的 OpenAI API 密钥并按回车，输入会隐藏。直接回车可预览。')
  try{return (await reader.question('')).trim()}
  finally{reader.close()}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const readModelSettings = await loadServerEnv()
  const staged=process.argv.includes('--stage')
  if(staged){
    process.title = '随便 Lab · 新版报告服务'
    console.log('新版报告服务。请在此输入密钥，原内测窗口请先保持打开。')
  }
  const apiKey=process.env.OPENAI_API_KEY||(process.argv.includes('--prompt')?await promptForKey():undefined)
  if(staged&&!apiKey)process.exit(0)
  const options = {
    apiKey,
    model: process.env.OPENAI_MODEL || 'gpt-6.3-astra',
    v3: { readModelSettings },
  }
  const server=app(options)
  const port=Number(process.env.PORT||8787)
  const preview=staged?app(options):null
  if(preview){
    preview.listen(8789,'127.0.0.1',()=>console.log('新版已待命，正在等待原服务释放端口。'))
    server.on('error',err=>{
      if(err.code!=='EADDRINUSE')throw err
      setTimeout(()=>server.listen(port,'127.0.0.1'),1000)
    })
  }
  server.once('listening',()=>{
    preview?.close()
    console.log(`随便 Lab  http://127.0.0.1:${server.address().port}`)
    console.log(apiKey?'已启用 OpenAI 报告服务，每次生成会使用 API 额度。':'未配置 OPENAI_API_KEY，使用本地预览')
    console.log('请在浏览器打开上面的地址，关闭此窗口可停止服务。')
  })
    server.listen(port,process.env.HOST||'127.0.0.1')
}
