import test from 'node:test'
import assert from 'node:assert/strict'
import {
  activePass,
  completeAssessment,
  createAccount,
  dailyAccess,
  finishTraining,
  mergeGuest,
  payDemoOrder,
  quotePlan,
  redeem,
  reportTier,
  signIn,
  streak,
} from '../src/commerce.ts'
import { generateGroundedAiReport } from '../src/apiClient.ts'
import { createSessionRecord, scoreV3Task } from '../src/v3Scoring.ts'
import { generateTrials, type TaskId } from '../src/v3Tasks.ts'

const at = new Date(2026, 11, 10, 12).getTime()
const day = 86400000
const guest = createAccount('guest_test')
const tasks: TaskId[] = ['sart', 'flanker', 'search', 'corsi', 'unravel', 'reading']
const session = createSessionRecord({
  startedAt: at - 350000,
  completedAt: at,
  inputMethod: 'touch',
  preSurvey: { sleep: '一般般', speed: '偶尔开 1.25–1.5x' },
  results: tasks.map((id) => {
    const trials = generateTrials(id)
    return scoreV3Task(id, trials, trials.map((t, i) => ({
      value: id === 'unravel' && i % 4 === 1 ? '4' : t.correct,
      quiz: t.quiz?.answer,
      ms: t.kind === 'interrupted' ? 860 : 530,
      inputMethod: t.kind === 'interrupted' ? 'touch' : 'keyboard',
    })))
  }),
})
const saved = completeAssessment(guest, session)
const single = payDemoOrder(saved, 'single', session.id, 690, at)
const weekly = payDemoOrder(single, 'weekly', session.id, 690, at + 1)

test('每天首测免费，再测消耗一张券，重复保存不扣券，会员不限次', () => {
  assert.equal(dailyAccess(guest, at), 'free')
  assert.equal(dailyAccess(saved, at), 'blocked')
  assert.equal(dailyAccess(saved, at + day), 'free')
  const second = { ...session, id: 'second' }
  assert.throws(() => completeAssessment(saved, second), /重测券/)
  const bought = redeem({ ...saved, beans: 150 }, 'retest', at)
  assert.equal(bought.beans, 0)
  assert.equal(dailyAccess(bought, at), 'ticket')
  const twice = completeAssessment(bought, second)
  assert.equal(twice.retestTickets, 0)
  assert.equal(completeAssessment(twice, second), twice)
  assert.equal(dailyAccess(weekly, at + 2), 'pass')
})

test('单次只开本次分析，72 小时内按当时周价补差，逾期按原价', () => {
  assert.equal(single.orders[0].paidCents, 300)
  assert.equal(reportTier(single, session.id, at), 'single')
  assert.equal(reportTier(single, 'other', at), 'free')
  assert.equal(activePass(single, at), undefined)
  assert.equal(quotePlan(single, 'weekly', session.id, 690, at + 1).amountCents, 390)
  assert.equal(quotePlan(single, 'weekly', session.id, 990, at + 1).amountCents, 690)
  assert.equal(quotePlan(single, 'weekly', session.id, 690, at + 3 * day).amountCents, 690)
  assert.equal(quotePlan(single, 'weekly', 'other', 690, at).amountCents, 690)
  assert.equal(weekly.orders[1].upgradeFromOrderId, single.orders[0].id)
  assert.equal(reportTier(weekly, 'other', at + day), 'weekly')
  assert.equal(reportTier(weekly, 'other', at + 8 * day), 'free')
})

test('周卡升季卡抵掉实付周价，改价不影响旧订单，不可重复抵扣', () => {
  for (const user of [weekly, payDemoOrder(saved, 'weekly', session.id, 690, at)]) {
    const quote = quotePlan(user, 'quarterly', session.id, 990, at + day)
    assert.equal(quote.amountCents, 3300)
    const upgraded = payDemoOrder(user, 'quarterly', session.id, 990, at + day)
    assert.equal(activePass(upgraded, at + 89 * day)?.planId, 'quarterly')
    assert.equal(activePass(upgraded, at + 92 * day), undefined)
    assert.equal(quotePlan(user, 'quarterly', session.id, 690, at + 8 * day).amountCents, 3990)
    assert.throws(() => payDemoOrder(upgraded, 'quarterly', session.id, 690, at + day))
  }
})

test('游客与已有账号合并，测试、训练、订单和豆子都在，不重复入账', () => {
  const user = signIn(createAccount('user_a', '小林'), at - day)
  const visitor = finishTraining(signIn(weekly, at), 'game', at)
  const merged = mergeGuest(user, visitor)
  assert.equal(merged.id, user.id)
  assert.deepEqual(merged.assessments, [session])
  assert.deepEqual(merged.orders, weekly.orders)
  assert.equal(merged.beans, 190)
  assert.equal(merged.logs.length, 3)
  assert.equal(mergeGuest(merged, visitor), merged)
})

test('隔一天签到自动补签，三天和七天各奖一次，同一天不能重复领', () => {
  let user = redeem({ ...guest, beans: 200 }, 'protection', at)
  user = signIn(signIn(user, at), at + 2 * day)
  assert.equal(user.protectionCards, 0)
  assert.equal(streak(user, at + 2 * day), 3)
  assert.equal(user.beans, 80 * 2 + 60)
  for (let i = 3; i < 7; i++) user = signIn(user, at + day * i)
  assert.equal(user.beans, 6 * 80 + 60 + 150)
  assert.equal(signIn(user, at + 6 * day), user)
  assert.equal(streak(signIn(user, at + 8 * day), at + 8 * day), 1)
  const read = finishTraining(user, 'article', at)
  assert.equal(read.beans, user.beans + 50)
  assert.equal(finishTraining(read, 'article', at), read)
})

test('兑换屋只卖卡券、专题和皮肤，不能兑换报告或会员', () => {
  const forest = redeem({ ...guest, beans: 420 }, 'sage', at)
  assert.equal(forest.theme, 'sage')
  const exams = redeem(forest, 'exam', at)
  assert.deepEqual(exams.packs, ['exam'])
  assert.equal(exams.beans, 0)
  assert.throws(() => redeem(exams, 'retest', at))
  for (const item of ['single', 'weekly', 'quarterly', 'yearly', 'toString']) {
    assert.throws(() => redeem({ ...guest, beans: 9000 }, item as 'sage', at))
  }
})

test('不按也能答对；失误和超时分开算，预览与分析取自同一份记录', () => {
  const trials = [
    { kind: 'stop', correct: '', text: '13', window: 1250 },
    { kind: 'stop', correct: '', text: '34', window: 1250 },
    { kind: 'go', correct: ' ', text: '24', window: 1250 },
  ]
  const r = scoreV3Task('sart', trials, ['', ' ', ''].map(value => ({ value, ms: 900 })))
  assert.deepEqual(r.conditions?.map(c => [c.hits, c.errors, c.timeouts]).sort(),
    [[0, 0, 1], [1, 1, 0]])
  const mixed = scoreV3Task('flanker', [
    { kind: 'same', correct: 'ArrowLeft', text: '', window: 2000 },
    { kind: 'same', correct: 'ArrowRight', text: '', window: 2000 },
  ], [
    { value: 'ArrowLeft', ms: 350, inputMethod: 'touch' },
    { value: 'ArrowRight', ms: 850, inputMethod: 'keyboard' },
  ])
  assert.equal(mixed.conditions?.[0].touchMedianMs, 350)
  assert.equal(mixed.conditions?.[0].keyboardMedianMs, 850)
  const record = { ...session, focusLosses: 2 }
  const analysis = generateGroundedAiReport(record, 'single')
  assert.match(analysis.key_moment, /插题|插了|打断/)
  assert.match(analysis.key_moment, /860|330/)
  assert.match(JSON.stringify(analysis), /一般般/)
  assert.match(JSON.stringify(analysis), /离开.*2 次/)
  assert.ok(!('week_plan' in analysis))
  const plan = generateGroundedAiReport(record, 'weekly')
  assert.equal(plan.week_plan?.length, 3)
  assert.equal(plan.scene_micro_actions?.length, 3)
  assert.deepEqual(generateGroundedAiReport(record, 'weekly'), plan)
})
