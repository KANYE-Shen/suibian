import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {createInterface} from 'node:readline/promises'
import {Writable} from 'node:stream'
import {generate,validInput} from './report.mjs'

export function app({html,apiKey,model,request}){
  const page=apiKey?html.replace('<html lang="zh-CN">','<html lang="zh-CN" data-ai="available">'):html
  let inFlight=0
  return createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('X-Frame-Options','DENY')
    const reply=(code,body)=>{
      res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'})
      res.end(JSON.stringify(body))
    }
    const origin='http://127.0.0.1:'+req.socket.localPort
    if(req.headers.host!==origin.slice(7))return reply(403,{error:'origin'})
    if(req.method==='GET'&&(req.url==='/'||req.url==='/index.html')){
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'})
      return res.end(page)
    }
    if(req.method!=='POST'||req.url!=='/api/focus-report')return reply(404,{error:'unknown'})
    if(req.headers.origin!==origin||req.headers['content-type']!=='application/json')return reply(403,{error:'origin'})
    if(!apiKey)return reply(503,{error:'disabled'})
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
      if(!validInput(input))throw Error('input')
    }catch{return reply(400,{error:'input'})}
    if(inFlight>=2)return reply(429,{error:'busy'})
    const disconnected=new AbortController()
    res.on('close',()=>disconnected.abort())
    const signal=AbortSignal.any([AbortSignal.timeout(45000),disconnected.signal])
    inFlight++
    try{
      const report=await generate(input,{apiKey,model,signal,request})
      reply(200,report)
    }catch(e){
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
  const html=await readFile(new URL('../index.html',import.meta.url),'utf8')
  const apiKey=process.env.OPENAI_API_KEY||(process.argv.includes('--prompt')?await promptForKey():undefined)
  const server=app({html,apiKey,model:process.env.OPENAI_MODEL})
  server.listen(Number(process.env.PORT||8787),'127.0.0.1',()=>{
    console.log('一刻专注  http://127.0.0.1:'+server.address().port)
    console.log(apiKey?'已启用 OpenAI 报告服务，每次生成会使用 API 额度。':'未配置 OPENAI_API_KEY，使用本地预览')
    console.log('请在浏览器打开上面的地址，关闭此窗口可停止服务。')
  })
}
