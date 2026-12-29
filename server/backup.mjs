import { randomUUID } from 'node:crypto'
import { mkdir, open, readdir, readFile, rename, stat, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const hourly = /^v3-store-hourly-\d{8}-\d{2}\.json$/
const daily = /^v3-store-daily-\d{8}\.json$/

function plain(value) {
  return value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype
}

export function validateStoreData(data) {
  return plain(data) && ['users', 'guests', 'sessions', 'orders', 'config'].every(key => plain(data[key])) &&
    plain(data.config.prices) && plain(data.config.tasks)
}

export async function atomicWrite(file, text) {
  await mkdir(dirname(file), { recursive: true })
  const temp = file + '.' + randomUUID() + '.tmp'
  const handle = await open(temp, 'wx', 0o600)
  try {
    try {
      await handle.writeFile(text, 'utf8')
      await handle.sync()
    } finally {
      await handle.close()
    }
    for (let attempt = 0; ; attempt++) {
      try {
        await rename(temp, file)
        return
      } catch (error) {
        if (attempt >= 4 || !['EPERM', 'EACCES'].includes(error.code)) throw error
        await delay(15 * (attempt + 1))
      }
    }
  } catch (error) {
    await unlink(temp).catch(() => {})
    throw error
  }
}

// 读写权限等异常直接上报，不能把暂时读不到的数据当成损坏数据。
export async function readStore(file) {
  try {
    const data = JSON.parse(await readFile(file, 'utf8'))
    return validateStoreData(data) ? data : null
  } catch (error) {
    if (error.code === 'ENOENT') return undefined
    if (error instanceof SyntaxError) return null
    throw error
  }
}

export async function listBackups(dir) {
  const names = await readdir(dir).catch(error => {
    if (error.code === 'ENOENT') return []
    throw error
  })
  return names.filter(name => hourly.test(name) || daily.test(name))
}

export async function loadStore(file, dir, empty, logger) {
  const data = await readStore(file)
  if (data) return { data, recoveredFrom: null }
  if (data === null) logger.error('主文件损坏')
  const names = await listBackups(dir)
  const backups = await Promise.all(names.map(async name => ({
    name, time: (await stat(join(dir, name))).mtimeMs,
  })))
  backups.sort((a, b) => b.time - a.time || b.name.localeCompare(a.name))
  for (const { name } of backups) {
    const saved = await readStore(join(dir, name))
    if (!saved) continue
    if (data === null) await rename(file, file + '.corrupt-' + Date.now() + '.bak')
    await atomicWrite(file, JSON.stringify(saved))
    logger.warn('已从备份恢复', { message: name })
    return { data: saved, recoveredFrom: name }
  }
  // 不能把无法恢复的旧库当成首次部署，否则下次启动会误用空库。
  if (data === null || backups.length) {
    logger.error('没有有效备份，已停止初始化')
    throw new Error('存档不可读。')
  }
  const initial = empty()
  await atomicWrite(file, JSON.stringify(initial))
  return { data: initial, recoveredFrom: null }
}

export function createRotation(dir) {
  let lastHour
  return async function rotate(data, force = false) {
    const now = new Date(Date.now())
    const pad = n => String(n).padStart(2, '0')
    const day = now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate())
    const hour = day + '-' + pad(now.getHours())
    if (!force && hour === lastHour) return
    if (!validateStoreData(data)) throw new Error('备份数据格式不正确。')
    await mkdir(dir, { recursive: true })
    const names = await readdir(dir)
    let text
    async function snapshot(name, pattern, keep) {
      if (!names.includes(name)) {
        text ??= JSON.stringify(data)
        await atomicWrite(join(dir, name), text)
        names.push(name)
      }
      const expired = names.filter(item => pattern.test(item)).sort().reverse().slice(keep)
      for (const item of expired) await unlink(join(dir, item))
    }
    await snapshot('v3-store-hourly-' + hour + '.json', hourly, 24)
    await snapshot('v3-store-daily-' + day + '.json', daily, 7)
    lastHour = hour
  }
}
