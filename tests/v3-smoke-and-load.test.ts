import assert from 'node:assert/strict'
import { randomInt, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { app } from '../server/server.mjs'
import { createSessionRecord, scoreV3Task, type V3SessionRecord } from '../src/v3Scoring.ts'
import { drawSixTasks, generateTrials } from '../src/v3Tasks.ts'

function completeAssessment() {
  const results = drawSixTasks({ muted: false }).map(id => {
    const trials = generateTrials(id)
    const answers = trials.map(trial => ({ value: trial.correct, ms: 400, quiz: trial.quiz?.answer }))
    return scoreV3Task(id, trials, answers, '雨伞')
  })
  assert.equal(new Set(results.map(row => row.id)).size, 6)
  return createSessionRecord({ results, startedAt: Date.now() - 180000, inputMethod: 'touch', preSurvey: {} })
}

function mockReport(session: V3SessionRecord) {
  return {
    style_tag: session.styleTag,
    key_moment: session.results.map(row => row.line).join('；'),
    mechanism_explain: '这次练习中，先看清提示再按键，有助于保持节奏。',
    direction_advice: '下次先求准确，再比较作答用时。',
    week_plan: [
      { days: '第 1–2 天', title: '观察节奏', action: '做一轮，记下容易抢答的题。' },
      { days: '第 3–5 天', title: '练习停顿', action: '看完提示再按键，留意错题数。' },
      { days: '第 6–7 天', title: '回顾变化', action: '再练一轮，比较两次的作答节奏。' },
    ].map((stage, index) => ({ ...stage, task: session.results[index].id })),
    scene_micro_actions: [
      { scene: '工作', action: '接电话前写下手头工作的下一步。' },
      { scene: '学习', action: '读题时圈出限制条件。' },
      { scene: '日常', action: '用原速看完一段短视频。' },
    ],
  }
}

async function start(t: TestContext, env: Record<string, string>) {
  const dir = await mkdtemp(join(tmpdir(), 'suibian-v3-'))
  const dataFile = join(dir, 'store.json')
  const admin = { username: '管理员', password: 'Aa9!' + randomUUID() }
  let calls = 0
  const server = app({
    v3: {
      dataFile,
      env: {
        ADMIN_USERNAME: admin.username,
        ADMIN_PASSWORD: admin.password,
        TRUST_PROXY: 'true',
        BETA_FREE: 'true',
        V3_BACKUP_DIR: join(dir, 'backups'),
        OPENAI_BASE_URL: 'https://mock.invalid/v1',
        OPENAI_API_KEY: '仅供模拟请求使用',
        ...env,
      },
      async request(_url: string, init: RequestInit) {
        calls++
        const { messages } = JSON.parse(String(init.body))
        const { session } = JSON.parse(messages[1].content)
        await delay(randomInt(5, 21))
        return Response.json({ choices: [{ message: { content: JSON.stringify(mockReport(session)) } }] })
      },
    },
  })
  t.after(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()))
    await rm(dir, { recursive: true, force: true })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = `http://127.0.0.1:${server.address().port}/api/v3/`

  function client(ip: string, channel = '') {
    const cookies = new Map<string, string>()
    async function call(path: string, body?: unknown, expected = [200]) {
      const response = await fetch(base + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Real-IP': ip,
          'X-Channel': channel,
          Cookie: Array.from(cookies, ([name, value]) => `${name}=${value}`).join('; '),
        },
        body: JSON.stringify(body),
      })
      for (const header of response.headers.getSetCookie()) {
        const [name, value] = header.split(';')[0].split('=')
        if (value) cookies.set(name, value)
        else cookies.delete(name)
      }
      const data = await response.json()
      assert.ok(expected.includes(response.status), `${ip} ${path}：${response.status} ${data.message ?? ''}`)
      return { status: response.status, data }
    }
    return { call, cookies }
  }
  return { client, admin, dir, calls: () => calls, readStore: async () => JSON.parse(await readFile(dataFile, 'utf8')) }
}

test('随便 Lab：小红书访客完成六项测试，用邀请码解锁，注册后保留报告和渠道记录', async t => {
  const service = await start(t, { BETA_DAILY_REPORT_LIMIT: '0' })
  const { call, cookies } = service.client('101.80.10.1', 'xhs')
  const { data: visit } = await call('session?from=xhs')
  assert.equal(visit.betaFree, true)
  assert.equal(cookies.get('suibian_guest_id'), visit.account.id)
  assert.match(visit.account.id, /^guest_/)
  assert.equal((await call('assessments/start', {})).data.ok, true)

  const session = completeAssessment()
  const input = { sessionId: session.id }
  const { data: submitted } = await call('assessments', { sessions: [session] })
  const [saved] = submitted.account.assessments
  assert.equal(saved.channel, 'xhs')
  assert.equal(saved.styleTag, session.styleTag)
  assert.equal(saved.freeOverview, session.freeOverview)
  assert.ok(saved.styleTag && saved.freeOverview)
  assert.deepEqual(saved.results, JSON.parse(JSON.stringify(session.results)))
  await call('reports', input, [403])
  assert.equal(service.calls(), 0)

  const admin = service.client('101.80.10.2')
  await admin.call('admin/login', service.admin)
  const { data: issued } = await admin.call('admin/invites', { maxUses: 5, note: '小红书内测冒烟' })
  const [{ code }] = issued.invites
  assert.ok(code)
  const { data: unlocked } = await call('beta/unlock', { ...input, method: 'invite', code })
  assert.equal(unlocked.unlocked, true)
  const [unlock] = unlocked.account.betaUnlocks
  assert.equal(unlock.method, 'invite')
  assert.equal(unlock.code, code)
  const { data: report } = await call('reports', input)
  assert.deepEqual(report, { ...mockReport(session), fallback: false })
  assert.equal(service.calls(), 1)

  assert.equal((await call('check-in', {})).data.account.beans, 80)
  const { data: { account } } = await call('auth/register', { username: '小红书访客', password: randomUUID() })
  assert.match(account.id, /^user_/)
  assert.deepEqual(account.assessments, [saved])
  assert.deepEqual(account.betaUnlocks, [unlock])
  assert.equal(account.beans, 80)
  const db = await service.readStore()
  assert.equal(db.users[account.id].channel, 'xhs')
  assert.deepEqual(account.mergedGuests, [visit.account.id])
  assert.equal(db.guests[visit.account.id].mergedTo, account.id)
  assert.deepEqual((await call('reports', input)).data, report)
  assert.equal(service.calls(), 1)

  const { config } = (await admin.call('admin/state')).data
  assert.deepEqual(config.channelFunnels.xhs, { visits: 1, started: 1, completed: 1, unlocked: 1, registered: 1 })
  const [invite] = config.invites
  assert.equal(invite.code, code)
  assert.equal(invite.usedCount, 1)
  // 后台保留兑换时的身份，沿合并记录核对这次使用最终归属的账号。
  const [usage] = invite.usages
  const ownerId = db.guests[usage.accountId]?.mergedTo ?? usage.accountId
  assert.equal(ownerId, account.id)
  const original = usage.accountId === account.id ? account : visit.account
  assert.deepEqual(invite.usages, [{
    accountId: original.id,
    accountName: original.name || '访客 ' + original.id.slice(-6),
    sessionId: session.id,
    usedAt: unlock.unlockedAt,
  }])
})

test('随便 Lab：50 名访客并发请求报告，共享地址限流不影响其他访客和数据落盘', async t => {
  const service = await start(t, {
    BETA_DAILY_REPORT_LIMIT: '1',
    RATE_LIMIT_AI_IP_MAX: '5',
    RATE_LIMIT_AI_ACCOUNT_MAX: '3',
  })
  const users = await Promise.all(Array.from({ length: 50 }, async (_, i) => {
    const shared = i >= 35
    const { call } = service.client(shared ? '10.0.9.99' : `10.0.1.${i}`)
    const { account } = (await call('session')).data
    const session = completeAssessment()
    await call('assessments', { sessions: [session] })
    const { data } = await call('beta/unlock', { sessionId: session.id, method: 'quota' })
    assert.equal(data.unlocked, true)
    assert.equal(data.account.betaUnlocks[0].method, 'quota')
    return { call, shared, session, guestId: account.id }
  }))
  assert.equal(new Set(users.map(user => user.guestId)).size, 50)

  // 等所有访客都已解锁，再同时请求报告，避免准备时间分散突发流量。
  const responses = await Promise.all(users.map(({ call, session, shared }) =>
    call('reports', { sessionId: session.id }, shared ? [200, 429] : [200]),
  ))
  assert.equal((await service.client('127.0.0.1').call('health')).data.ok, true)
  const db = await service.readStore()
  let limited = 0
  for (const [i, { status, data }] of responses.entries()) {
    const { guestId, session } = users[i]
    const { account } = db.guests[guestId]
    assert.equal(account.id, guestId)
    assert.deepEqual(account.assessments[0].results, JSON.parse(JSON.stringify(session.results)))
    assert.equal(account.assessments[0].id, session.id)
    const cached = db.aiReports[`${session.id}:weekly`]
    if (status === 429) {
      limited++
      assert.equal(data.code, 'RATE_LIMITED')
      assert.equal(data.dimension, 'ip')
      assert.match(data.message, /当前网络操作过于频繁，请稍后再试/)
      assert.equal(cached, undefined)
    } else {
      assert.deepEqual(data, { ...mockReport(session), fallback: false })
      assert.deepEqual(cached, { accountId: guestId, report: data })
    }
  }
  assert.equal(limited, 10)
  assert.equal(service.calls(), 40)
  const files = await readdir(service.dir, { recursive: true })
  assert.deepEqual(files.filter(file => file.endsWith('.tmp')), [])
})
