import { createLogger } from './logger.mjs'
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
  const pageHosts = new Set(['suibian.fun', 'www.suibian.fun', '127.0.0.1'])
  for (const entry of [v3Env.SITE_DOMAIN, ...(v3Env.CORS_ORIGINS || '').split(',')]) {
    if (!entry?.trim()) continue
    const address = entry.includes('://') ? entry.trim() : 'https://' + entry.trim()
    if (URL.canParse(address)) pageHosts.add(new URL(address).hostname)
  }
  const v3Handler=createV3Handler({...v3,env:v3Env,request:v3.request??request??fetch})
  const server = createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('X-Frame-Options','DENY')
    const reply=(code,body)=>{
      res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'})
      res.end(JSON.stringify(body))
    }
    if(req.url?.startsWith('/api/v3/')){
      return v3Handler(req,res)
    }
    const host = req.headers.host?.toLowerCase().replace(/:\d+$/, '')
    if ((publicBeta || pageHosts.has(host)) && (req.method === 'GET' || req.method === 'HEAD')) {
      if (!URL.canParse(req.url || '/', 'http://localhost')) return reply(400, { error: 'url' })
      const pathname = new URL(req.url || '/', 'http://localhost').pathname
      const page = pathname === '/' || pathname === '/index.html'
      if (page || pathname === '/invite-recovery.json') {
        const file = page ? pageFile : new URL('../invite-recovery.json', import.meta.url)
        let content = (page ? html : undefined) ?? await readFile(file, 'utf8').catch(() => null)
        if (!content) return reply(503, { error: 'offline' })
        if (page && apiKey && !publicBeta && req.headers.host === '127.0.0.1:' + req.socket.localPort) {
          content = content.replace('<html lang="zh-CN">', '<html lang="zh-CN" data-ai="available">')
        }
        res.writeHead(200, {
          'Content-Type': page ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8',
          'Content-Length': Buffer.byteLength(content),
        })
        return res.end(req.method === 'HEAD' ? undefined : content)
      }
    }
    const origin='http://127.0.0.1:'+req.socket.localPort
    if(req.headers.host!==origin.slice(7))return reply(403,{error:'origin'})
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
  server.once('close', v3Handler.close)
  return server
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
  const logger = createLogger()
  process.on('uncaughtExceptionMonitor', error => {
    logger.error('未捕获异常', { message: error.name })
  })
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
    v3: { readModelSettings, logger },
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
    logger.info('服务启动', { message: `随便 Lab 端口 ${server.address().port}` })
    console.log(`随便 Lab  http://127.0.0.1:${server.address().port}`)
    console.log(apiKey?'已启用 OpenAI 报告服务，每次生成会使用 API 额度。':'未配置 OPENAI_API_KEY，使用本地预览')
    console.log('请在浏览器打开上面的地址，关闭此窗口可停止服务。')
  })
    server.listen(port,process.env.HOST||'127.0.0.1')
}
