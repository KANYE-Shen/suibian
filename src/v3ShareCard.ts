import type { V3SessionRecord } from './v3Scoring.ts'
import { groups } from './v3Tasks.ts'

const dimensions = ['盯住信号', '抗干扰', '找细节', '临时记忆', '打断接回', '抓条件']
const ink = '#26334e'
const purple = '#6d5dfc'
const font = '"PingFang SC", "Microsoft YaHei", sans-serif'

// 兼容还不支持圆角矩形接口的微信内置浏览器。
function fillPanel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
  ctx.fill()
}

function drawSummary(ctx: CanvasRenderingContext2D, summary: string) {
  ctx.font = '34px ' + font
  ctx.fillStyle = '#485671'
  const lines: string[] = []
  let line = ''
  for (const char of summary) {
    if (ctx.measureText(line + char).width > 836 && !'，。、」'.includes(char)) {
      lines.push(line)
      line = ''
    }
    line += char
  }
  lines.push(line)
  if (lines.length > 3) lines[2] = lines[2].slice(0, -1) + '…'
  lines.slice(0, 3).forEach((text, i) => ctx.fillText(text, 540, 325 + i * 49))
}

function drawRadar(ctx: CanvasRenderingContext2D, session: V3SessionRecord) {
  const axes = groups.map((group, index) => {
    const result = session.results.find(row => group.ids.includes(row.id))
    const done = result && !result.skipped && result.total > 0
    const angle = index * Math.PI / 3 - Math.PI / 2
    return {
      name: dimensions[index],
      count: done ? result.hits + '/' + result.total : '已跳过',
      ratio: done ? Math.max(0.12, Math.min(1, result.hits / result.total)) : 0,
      x: Math.cos(angle),
      y: Math.sin(angle),
    }
  })
  ctx.save()
  ctx.translate(540, 822)
  ctx.lineJoin = 'round'
  const radius = 266
  function polygon(scale?: number) {
    ctx.beginPath()
    axes.forEach(({ x, y, ratio }, i) => {
      const distance = radius * (scale ?? ratio)
      if (i === 0) ctx.moveTo(x * distance, y * distance)
      else ctx.lineTo(x * distance, y * distance)
    })
    ctx.closePath()
    ctx.stroke()
  }
  ctx.lineWidth = 2.5
  ctx.strokeStyle = '#aab6cc'
  for (let i = 1; i <= 4; i++) polygon(i / 4)
  for (const { x, y, ratio } of axes) {
    ctx.beginPath()
    ctx.setLineDash(ratio ? [] : [8, 9])
    ctx.moveTo(0, 0)
    ctx.lineTo(x * radius, y * radius)
    ctx.stroke()
  }
  ctx.setLineDash([])
  ctx.lineWidth = 4
  ctx.strokeStyle = purple
  polygon()
  ctx.fillStyle = 'rgba(109, 93, 252, 0.22)'
  ctx.fill()
  for (const { name, count, x, y, ratio } of axes) {
    ctx.beginPath()
    ctx.arc(x * radius * ratio, y * radius * ratio, 9, 0, Math.PI * 2)
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.stroke()
    const labelX = x * 412
    const labelY = y * 324
    ctx.font = '600 34px ' + font
    ctx.fillStyle = ink
    ctx.fillText(name, labelX, labelY - 14)
    ctx.fillStyle = ratio ? '#5544ce' : '#63718a'
    ctx.font = '600 32px ' + font
    ctx.fillText(count, labelX, labelY + 30)
  }
  ctx.restore()
}

export async function makeShareCard(session: V3SessionRecord) {
  await document.fonts?.ready
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1440
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法生成分享长图')
  const background = ctx.createLinearGradient(0, 0, 1080, 1440)
  background.addColorStop(0, '#e0e5ec')
  background.addColorStop(1, '#f4efde')
  ctx.fillStyle = background
  ctx.fillRect(0, 0, 1080, 1440)
  ctx.save()
  ctx.shadowBlur = 36
  ctx.fillStyle = '#eff2f8'
  for (const offset of [-12, 14]) {
    ctx.shadowColor = offset < 0 ? '#ffffff' : 'rgba(47, 60, 90, 0.22)'
    ctx.shadowOffsetX = offset
    ctx.shadowOffsetY = offset
    fillPanel(ctx, 52, 48, 976, 1180, 58)
  }
  ctx.restore()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = ink
  ctx.font = '600 42px ' + font
  ctx.fillText('随便 Lab · 六项日常注意力实测画像', 540, 126)
  ctx.fillStyle = purple
  fillPanel(ctx, 264, 185, 552, 108, 54)
  ctx.font = 'bold 62px ' + font
  ctx.fillStyle = '#ffffff'
  ctx.fillText(session.styleTag, 540, 239, 500)
  drawSummary(ctx, session.freeOverview || '这次没有完成可展示的项目。')
  drawRadar(ctx, session)
  ctx.fillStyle = ink
  ctx.font = 'bold 56px ' + font
  ctx.fillText('suibian.fun', 540, 1300)
  ctx.font = '34px ' + font
  ctx.fillText('浏览器搜 suibian.fun 免费免注册测一轮', 540, 1370)
  return canvas.toDataURL('image/png')
}
