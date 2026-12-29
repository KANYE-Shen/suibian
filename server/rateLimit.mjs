const quarterHour = 900_000
const hour = 3600_000

function threshold(value, fallback) {
  const count = Number(value)
  return Number.isSafeInteger(count) && count > 0 ? count : fallback
}

function reject(dimension, remaining) {
  const subject = dimension === 'ip' ? '当前网络' : '当前账号'
  throw Object.assign(new Error(subject + '操作过于频繁，请稍后再试。'), {
    status: 429, code: 'RATE_LIMITED', dimension, retryAfterSec: Math.max(1, Math.ceil(remaining / 1000)),
  })
}

function dualWindow(duration, ipMax, accountMax) {
  const byIp = new Map()
  const byAccount = new Map()
  let nextCleanup = 0

  return (ip, account) => {
    const now = Date.now()
    const cutoff = now - duration
    if (now >= nextCleanup) {
      for (const index of [byIp, byAccount]) {
        for (const [key, times] of index) {
          if (times.at(-1) <= cutoff) index.delete(key)
        }
      }
      nextCleanup = now + 60_000
    }
    const network = (byIp.get(ip) ?? []).filter(at => at > cutoff)
    const personal = (byAccount.get(account) ?? []).filter(at => at > cutoff)
    if (network.length >= ipMax) reject('ip', network[0] - cutoff)
    if (personal.length >= accountMax) reject('account', personal[0] - cutoff)
    network.push(now)
    personal.push(now)
    byIp.set(ip, network)
    byAccount.set(account, personal)
  }
}

export function createRateLimits(env, registrationLimit) {
  const registerMax = registrationLimit ?? threshold(env.RATE_LIMIT_REGISTER_IP_MAX, 5)
  return {
    login: dualWindow(quarterHour, threshold(env.RATE_LIMIT_LOGIN_IP_MAX, 15), threshold(env.RATE_LIMIT_LOGIN_ACCOUNT_MAX, 8)),
    ai: dualWindow(hour, threshold(env.RATE_LIMIT_AI_IP_MAX, 20), threshold(env.RATE_LIMIT_AI_ACCOUNT_MAX, 10)),
    unlock: dualWindow(quarterHour, threshold(env.RATE_LIMIT_UNLOCK_IP_MAX, 20), threshold(env.RATE_LIMIT_UNLOCK_ACCOUNT_MAX, 10)),
    // 沿用已保存的成功注册记录，服务重启不会重置额度。
    register(db, ip, now) {
      const cutoff = now - 24 * hour
      db.registrations = (db.registrations ?? []).filter(row => row.at > cutoff)
      const recent = db.registrations.filter(row => row.ip === ip)
      if (recent.length >= registerMax) {
        const expires = recent[recent.length - registerMax]?.at ?? now
        reject('ip', expires - cutoff)
      }
    },
  }
}
