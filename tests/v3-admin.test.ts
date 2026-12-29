import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createAdminConfig,
  aiBudgetReached,
  grantMembership,
  mergeEnduranceLessons,
  recordScienceClick,
  setAdminPrice,
  setScienceEnabled,
} from '../src/v3AdminData.ts'
import { activePass, betaQuotaUsedToday, createAccount, isBetaReportUnlocked, mergeGuest, payDemoOrder, quotePlan } from '../src/commerce.ts'
import { games, pickDailyMiniGames } from '../src/v3Training.ts'
import { drawSixTasks, groups } from '../src/v3Tasks.ts'

test('周卡改价会改动单次报告的补差金额', () => {
  const initial = createAdminConfig()
  const single = payDemoOrder(createAccount('user_price'), 'single', 'report-1', initial.prices.weeklyCents, 1000)
  assert.equal(quotePlan(single, 'weekly', 'report-1', initial.prices.weeklyCents, 1001, initial.prices).amountCents, 390)

  const updated = setAdminPrice(initial, 'weeklyCents', 990)
  assert.equal(quotePlan(single, 'weekly', 'report-1', updated.prices.weeklyCents, 1001, updated.prices).amountCents, 690)
})

test('后台添加的文章和视频会并入训练目录', () => {
  const config = createAdminConfig()
  config.lessons.push({ id: 'custom-article', kind: 'article', title: '开会后接回手头任务', body: '先记下正在处理的那一步。', source: '团队练习', videoUrl: '' })
  config.lessons.push({ id: 'custom-video', kind: 'video', title: '原速看一段', body: '看完后复述两个条件。', source: '团队练习', videoUrl: 'https://example.com/focus.mp4' })
  const lessons = mergeEnduranceLessons([], config.lessons)
  assert.deepEqual(lessons.map(item => item.kind), ['article', 'video'])
})

test('精选外链可停用，点击后只增加对应次数', () => {
  const config = recordScienceClick(createAdminConfig(), createAdminConfig().links[0].id)
  assert.equal(config.links[0].clicks, 1)
  const disabled = setScienceEnabled(config, config.links[0].id, false)
  assert.equal(disabled.links[0].enabled, false)
})

test('手动开通会员会写入管理员记录并解锁会员', () => {
  const config = createAdminConfig()
  const user = createAccount('user_grant', '小林')
  const result = grantMembership(config, user, 'weekly', 2000)
  assert.equal(activePass(result.user, 2001)?.planId, 'weekly')
  assert.equal(result.config.audit[0].action, '手动开通周卡')
})

test('关掉题目或小训练后仍保留每组一题和四款兜底', () => {
  const config = createAdminConfig()
  const disabledTasks = Object.fromEntries(Object.keys(config.tasks).map(id => [id, { enabled: false }]))
  const draw = drawSixTasks({ muted: false, settings: disabledTasks })
  assert.equal(draw.length, 6)
  draw.forEach((id, index) => assert.ok(groups[index].ids.includes(id)))
  const oneTaskPerGroup = { ...disabledTasks, sart: { enabled: false }, pvt: { enabled: true } }
  assert.ok(drawSixTasks({ muted: false, settings: oneTaskPerGroup })[0] === 'pvt')

  const disabledGames = Object.fromEntries(games.map(game => [game.id, { enabled: false }]))
  const picked = pickDailyMiniGames('2026-12-23', [], 0, disabledGames)
  assert.equal(picked.length, 4)
  assert.equal(new Set(picked.map(game => game.id)).size, 4)
})

test('达到每日上限或打开体验开关时改用普通文字内容', () => {
  const config = createAdminConfig()
  assert.equal(aiBudgetReached(config), false)
  assert.equal(aiBudgetReached({ ...config, simulateCap: true }), true)
  assert.equal(aiBudgetReached({ ...config, dailyBudgetCny: config.spentTodayCny }), true)
})

test('旧账号兼容内测，合并按首次解锁去重，跨本地午夜刷新额度', () => {
  const now = new Date(2026, 11, 29).getTime()
  const user = createAccount('user_old')
  delete user.betaUnlocks
  assert.deepEqual(createAdminConfig().invites, [])
  assert.equal(betaQuotaUsedToday(user, now), 0)
  assert.equal(isBetaReportUnlocked(user, 'a', now), false)
  const paid = payDemoOrder(user, 'single', 'a', 690, now)
  assert.equal(isBetaReportUnlocked(paid, 'a', now), true)
  paid.betaUnlocks = [{ sessionId: 'b', unlockedAt: now + 1, method: 'quota' }]
  const guest = createAccount('guest_old')
  guest.betaUnlocks = [
    { sessionId: 'd', unlockedAt: now + 2, method: 'quota' },
    { sessionId: 'b', unlockedAt: now - 1, method: 'quota' },
    { sessionId: 'c', unlockedAt: now, method: 'invite', code: 'TEST' },
  ]
  const merged = mergeGuest(paid, guest)
  assert.deepEqual(merged.betaUnlocks?.map(row => row.sessionId), ['b', 'c', 'd'])
  assert.equal(betaQuotaUsedToday(merged, now - 1), 1)
  assert.equal(betaQuotaUsedToday(merged, now + 3), 1)
  assert.equal(isBetaReportUnlocked(merged, 'c', now), true)
})
