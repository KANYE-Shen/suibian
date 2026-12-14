import {build,transform} from 'esbuild'
import {readFile, writeFile} from 'node:fs/promises'
const result = await build({
  entryPoints:['src/main.tsx'],bundle:true,write:false,format:'iife',target:'es2022',
  charset:'utf8',minify:true,loader:{'.webp':'dataurl'},legalComments:'inline',
  define:{'process.env.NODE_ENV':'"production"'},
})
const css=await transform(await readFile('src/style.css','utf8'),{loader:'css',minify:true,charset:'utf8'})
const notices=[]
for (const mod of ['react','react-dom','scheduler','lucide-react']){
  notices.push(mod+'\n'+await readFile('node_modules/'+mod+'/LICENSE','utf8'))
}
const html=`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#e0e5ec">
<title>一刻专注 · 专注力基线评估</title>
<style>${css.code}</style>
</head>
<body>
<div id="app"></div>
<noscript>请在电脑浏览器中启用 JavaScript 后打开评估。</noscript>
<script>${result.outputFiles[0].text}</script>
<!-- ${notices.join('\n').replaceAll('--','—')} -->
</body></html>`
await writeFile('index.html',html,'utf8')
console.log('index.html',Math.round(Buffer.byteLength(html)/1024),'KiB')
