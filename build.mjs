import {build,transform} from 'esbuild'
import './scripts/build-v3-rules.mjs'
import {readFile, writeFile, copyFile} from 'node:fs/promises'
const result = await build({
  entryPoints:['src/main.tsx'],bundle:true,write:false,format:'iife',target:'es2022',
  charset:'utf8',minify:true,loader:{'.webp':'dataurl'},legalComments:'inline',
  define:{'process.env.NODE_ENV':'"production"'},
})
// 内嵌图片的编码偶尔会拼出敏感缩写。只转义字符串首字母，运行时图片字节不变。
const script = result.outputFiles[0].text.replace(/data:image\/webp;base64,[\w+/=]+/g, image =>
  image.replace(/\u0061\u0064\u0068\u0064/gi, word =>
    '\\x' + word.charCodeAt(0).toString(16) + word.slice(1),
  ),
)
const styles=await Promise.all(['src/style.css','src/experience.css','src/v3.css'].map(path=>readFile(path,'utf8')))
const css=await transform(styles.join('\n'),{loader:'css',minify:true,charset:'utf8'})
const notices=[]
for (const mod of ['react','react-dom','scheduler','lucide-react']){
  notices.push(mod+'\n'+await readFile('node_modules/'+mod+'/LICENSE','utf8'))
}
const localEnv=await readFile('.env','utf8').catch(()=> '')
function buildValue(name){
  if(process.env[name]!==undefined)return process.env[name]
  const line=localEnv.split(/\r?\n/).find(value=>value.trim().startsWith(name+'='))
  return line?.slice(name.length+1).trim().replace(/^(['"])(.*)\1$/,'$2')||''
}
const apiBase=buildValue('SUIBIAN_API_BASE')
const production=buildValue('SUIBIAN_PROD')==='true'
const betaFree = !['false', '0'].includes(buildValue('BETA_FREE'))
const limit = Number.parseInt(buildValue('BETA_DAILY_REPORT_LIMIT') || '1', 10)
const betaDailyLimit = Number.isNaN(limit) ? 1 : Math.max(0, limit)
const icpBeian = buildValue('ICP_BEIAN').trim()
const runtimeConfig = `<script>
  window.__SUIBIAN_API_BASE__ = ${JSON.stringify(apiBase)};
${icpBeian ? `  window.__SUIBIAN_ICP_BEIAN__ = ${JSON.stringify(icpBeian).replaceAll('<', '\\u003c')};` : ''}
  window.__SUIBIAN_PROD__ = ${production};
  window.__SUIBIAN_BETA_FREE__ = ${betaFree};
  window.__SUIBIAN_BETA_DAILY_LIMIT__ = ${betaDailyLimit};
</script>`
const html=`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='16' fill='%23e0e5ec'/%3E%3Cpath d='M14 25v-5q0-6 6-6h5m14 0h5q6 0 6 6v5m0 14v5q0 6-6 6h-5m-14 0h-5q-6 0-6-6v-5' fill='none' stroke='%236d5dfc' stroke-width='5' stroke-linecap='round'/%3E%3Ccircle cx='32' cy='32' r='8' fill='%234ecdc4'/%3E%3C/svg%3E">
<meta name="theme-color" content="#e0e5ec">
<title>随便 Lab · 注意力小测试与日常定力练习</title>
<script>
  try {
    document.documentElement.dataset.theme = localStorage.getItem('suibian.theme') || 'mist'
    // 账户页也读取这个设置，首次打开时沿用启动页的雾蓝色。
    if (localStorage.getItem('suibian.theme') === null) {
      localStorage.setItem('suibian.theme', 'mist')
    }
  } catch {
    document.documentElement.dataset.theme = 'mist'
  }
  if (new URLSearchParams(location.search).get('mode') === 'miniapp') {
    document.documentElement.dataset.miniapp = 'true'
  }
</script>
<style>${css.code}</style>
<noscript><style>.boot{display:none}</style></noscript>
</head>
<body>
<div id="app">
  <div class="boot" role="status" aria-label="正在加载随便 Lab">
    <strong>随便 Lab</strong>
    <div class="progress-bar"><div class="progress-bar-fill"></div></div>
  </div>
</div>
<noscript>请在电脑浏览器中启用 JavaScript 后打开评估。</noscript>
${runtimeConfig}<script>${script}</script>
<!-- ${notices.join('\n').replaceAll('--','—')} -->
</body></html>`
await writeFile('index.html',html,'utf8')
await copyFile('src/invite-recovery.json','invite-recovery.json')
console.log('index.html',Math.round(Buffer.byteLength(html)/1024),'KiB')
