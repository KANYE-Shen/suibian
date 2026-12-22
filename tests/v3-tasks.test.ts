import test from 'node:test'
import assert from 'node:assert/strict'
import {
  groups,
  drawSixTasks,
  generateTrials,
  type Trial,
  type Answer,
  type TaskId,
} from '../src/v3Tasks.ts'
import { scoreV3Task, summarizeSession } from '../src/v3Scoring.ts'
import * as scoring from '../src/v3Scoring.ts'
import type { V3SessionRecord } from '../src/v3Scoring.ts'

test('six independent draws, sound optional', () => {
  const seen = new Set<TaskId>()
  for (const muted of [false, true])
    for (let i = 0; i < 100; i++) {
      const draw = drawSixTasks({ muted })
      assert.equal(draw.length, 6)
      draw.forEach((id, j) => {
        assert.ok(groups[j].ids.includes(id))
        if (!muted) seen.add(id)
      })
      if (muted) assert.equal(draw[5], 'reading')
    }
  assert.equal(seen.size, 15)
  assert.equal(
    groups.reduce((n, g) => n * g.ids.length, 1),
    216,
  )
})
const perfect = (t: Trial): Answer => ({ value: t.correct, ms: 400, quiz: t.quiz?.answer })
const counts = [36, 16, 28, 24, 24, 16, 8, 20, 20, 6, 23, 24, 8, 4, 4]
const practices = [6, 3, 4, 3, 4, 4, 2, 5, 3, 1, 4, 3, 2, 1, 1]
const checks = [
  { goHit: 24, stopHeld: 12, cvPercent: 0 },
  { validHits: 16 },
  { sameHit: 14, conflictHit: 14 },
  { sameHit: 12, conflictHit: 12 },
  { validHit: 14, invalidHit: 6, noTargetHeld: 4 },
  { sparseHit: 8, denseHit: 8 },
  { load2Hit: 4, load3Hit: 4 },
  { medianMs: 400 },
  { set2Hit: 10, set4Hit: 10 },
  { exactRounds: 6, len5Exact: 2 },
  { deltaMs: 0 },
  { pmHits: 4, ongoingHits: 20, rememberedTargetWord: true },
  { quietHit: 4, interruptedHit: 4, interruptQuizHit: 4 },
  { immediateHit: 2, delayedHit: 2 },
  { immediateHit: 2, appliedHit: 2 },
]
groups
  .flatMap((g) => g.ids)
  .forEach((id, i) =>
    test(id, () => {
      const ts = generateTrials(id),
        a = ts.map(perfect)
      assert.equal(ts.length, counts[i])
      assert.equal(generateTrials(id, true).length, practices[i])
      const result = scoreV3Task(id, ts, a, '雨伞')
      assert.equal(result.hits, result.total)
      for (const [k, v] of Object.entries(checks[i])) assert.equal(result.metrics[k], v, k)
      const idx = ts.findIndex((t) => !t.watch && t.correct !== '')
      a[idx] = { value: '', ms: 0 }
      assert.equal(scoreV3Task(id, ts, a).hits, result.total - 1)
    }),
  )
test('specific errors and paired response times', () => {
  function run(id: TaskId, edit: (t: Trial, a: Answer, i: number) => void) {
    const ts = generateTrials(id)
    return scoreV3Task(
      id,
      ts,
      ts.map((t, i) => {
        const a = perfect(t)
        edit(t, a, i)
        return a
      }),
    ).metrics
  }
  assert.equal(
    run('pvt', (_, a, i) => {
      if (!i) a.early = 1
    }).falseStarts,
    1,
  )
  assert.equal(
    run('posner', (t, a) => {
      if (!t.correct) a.value = ' '
    }).falseAlarm,
    4,
  )
  assert.equal(
    run('unravel', (t, a) => {
      if (t.quiz) a.value = String(((+t.correct + 2) % 4) + 1)
    }).repeatedPrevStep,
    4,
  )
  assert.equal(
    run('pm_task', (t, a, i) => {
      if (i === 4) {
        assert.equal(t.text, '雨伞')
        a.value = 'ArrowRight'
      }
    }).pmHits,
    3,
  )
  assert.equal(
    run('stroop', (t, a) => {
      if (t.kind === 'conflict') a.ms += 170
    }).deltaMs,
    170,
  )
  assert.equal(
    run('corsi', (t, a, i) => {
      if (!i) a.value = t.correct[1] + t.correct[0] + t.correct[2]
    }).orderSwaps,
    1,
  )
})
test('overview keeps habits and excludes skipped tasks', () => {
  const results = drawSixTasks({ muted: false }).map((id) => {
    const ts = generateTrials(id)
    return scoreV3Task(id, ts, ts.map(perfect), '雨伞')
  })
  const r = summarizeSession(results, 'touch', { sleep: '睡得好' })
  assert.deepEqual(r.weakestGroups, [])
  assert.match(r.styleTag, /^.{3,6}型$/)
  assert.equal(r.preSurvey.sleep, '睡得好')
  assert.ok(!('score' in r))
})

test('跳过跟球仍保留这一项，既不算失误，也不算擅长', () => {
  const skipped = scoring.skippedResult('mot')
  assert.equal(skipped.skipped, true)
  assert.equal(skipped.total, 0)
  assert.equal(skipped.hits, 0)
  assert.equal(skipped.friction, 0)
  assert.match(skipped.line, /跳过/)
  const trials = generateTrials('sart')
  const steady = scoreV3Task('sart', trials, trials.map(perfect))
  for (const friction of [0, 1]) {
    const results = [steady, { ...skipped, friction }]
    const summary = summarizeSession(results, 'keyboard', {})
    assert.deepEqual(summary.results, results)
    assert.deepEqual(summary.weakestGroups, [])
    assert.doesNotMatch(summary.freeOverview, /跟住小球/)
    assert.match(summary.freeOverview, /含 3 不按/)
  }
})

test('六项记录保留实际题目、作答方式和近况，只用正式完成的题目概括表现', () => {
  const draw: TaskId[] = ['pvt', 'flanker', 'mot', 'corsi', 'pm_task', 'reading']
  const results = draw.map((id) => {
    if (id === 'mot') return scoring.skippedResult(id)
    const trials = generateTrials(id)
    const answers = trials.map(perfect)
    if (id === 'flanker')
      answers.forEach((a) => {
        a.value = ''
      })
    return scoreV3Task(id, trials, answers, '雨伞')
  })
  const preSurvey = { sleep: '一般般', shortVideo: '很少刷', speed: '习惯 1.0x 原速' }
  const session: V3SessionRecord = scoring.createSessionRecord({
    results,
    inputMethod: 'touch',
    preSurvey,
    startedAt: 1000,
    completedAt: 367000,
  })
  assert.ok(session.id)
  assert.equal(session.completedAt, 367000)
  assert.equal(session.durationSec, 366)
  assert.deepEqual(session.draw, draw)
  assert.deepEqual(session.results, results)
  assert.deepEqual(session.preSurvey, preSurvey)
  assert.equal(session.inputMethod, 'touch')
  assert.deepEqual(session.weakestGroups, [groups[1].name])
  assert.equal(session.styleTag, '看清再选型')
  assert.match(session.freeOverview, /只看中间/)
  assert.doesNotMatch(session.freeOverview, /跟住小球/)
  assert.ok(!('score' in session))
})

test('含 3 时按空格是误按，不按其他数字是漏按', () => {
  const trials = generateTrials('sart')
  const answers = trials.map(perfect)
  answers[trials.findIndex((t) => t.kind === 'stop')].value = ' '
  answers[trials.findIndex((t) => t.kind === 'go')].value = ''
  const { metrics } = scoreV3Task('sart', trials, answers)
  assert.equal(metrics.commission, 1)
  assert.equal(metrics.omission, 1)
})
