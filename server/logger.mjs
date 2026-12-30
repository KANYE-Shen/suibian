import { appendFileSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const defaultDir = fileURLToPath(new URL('./logs/', import.meta.url))
const logName = /^(?:app|error)-(\d{4}-\d{2}-\d{2})\.log$/
const sensitive = /authorization|cookie|password|api[_-]?key|token|bearer\s|sk-[\w-]+|subscribe|sub[_-]?url|(?:vmess|vless|trojan|ss|ssr|hysteria2):\/\/|uuid|\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b|https?:\/\/[^/\s]+@/i

function calendarDay(date) {
  const pad = value => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function safeText(value) {
  if (typeof value !== 'string') return ''
  return sensitive.test(value) ? '[已隐藏]' : value.slice(0, 512)
}

export function createLogger({ dir, retentionDays, silent = false } = {}) {
  const folder = dir || process.env.LOG_DIR || defaultDir
  const days = Number(retentionDays ?? process.env.LOG_RETENTION_DAYS)
  const keep = Number.isSafeInteger(days) && days > 0 ? days : 14
  let lastDay

  function prune(now) {
    const oldest = new Date(now)
    oldest.setDate(oldest.getDate() - keep + 1)
    const cutoff = calendarDay(oldest)
    for (const name of readdirSync(folder)) {
      const match = logName.exec(name)
      if (match && match[1] < cutoff) unlinkSync(join(folder, name))
    }
  }

  function write(level, event, fields = {}) {
    const now = new Date(Date.now())
    const day = calendarDay(now)
    // 只采集固定字段，拒绝请求头、正文、查询参数和任意嵌套对象。
    const line = JSON.stringify({
      timestamp: now.toISOString(), level, event: safeText(event),
      method: safeText(fields.method), path: safeText(typeof fields.path === 'string' ? fields.path.split('?')[0] : ''),
      status: Number.isInteger(fields.status) ? fields.status : null,
      ms: Number.isFinite(fields.ms) ? fields.ms : null,
      ip: safeText(fields.ip), message: safeText(fields.message),
    }) + '\n'
    try {
      if (lastDay !== day) {
        mkdirSync(folder, { recursive: true, mode: 0o750 })
        lastDay = day
        try {
          prune(now)
        } catch {
          if (!silent) console.error('随便 Lab：清理过期日志失败。')
        }
      }
      for (const prefix of level === 'error' ? ['app', 'error'] : ['app']) {
        appendFileSync(join(folder, `${prefix}-${day}.log`), line, { mode: 0o640 })
      }
    } catch {
      if (!silent) console.error('随便 Lab：日志写入失败，请检查目录权限和剩余空间。')
    }
  }
  return {
    info: (event, fields) => write('info', event, fields),
    warn: (event, fields) => write('warn', event, fields),
    error: (event, fields) => write('error', event, fields),
  }
}
