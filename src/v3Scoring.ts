import { groups, titles, right, type TaskId, type Answer, type Trial } from './v3Tasks.ts'

export interface V3SessionRecord {
  channel?: string
  id: string
  completedAt: number
  draw: TaskId[]
  results: Result[]
  freeOverview: string
  styleTag: string
  weakestGroups: string[]
  inputMethod: 'touch' | 'keyboard'
  preSurvey: Record<string, string>
  durationSec: number
  focusLosses?: number
}

function median(values: number[]) {
  if (!values.length) return null
  const a = values.slice().sort((x, y) => x - y),
    n = a.length
  return Math.round((a[n >> 1] + a[(n - 1) >> 1]) / 2)
}
function cv(a: number[]) {
  const mean = a.reduce((s, v) => s + v, 0) / a.length
  return mean
    ? Math.round((1000 * Math.sqrt(a.reduce((s, v) => s + (v - mean) ** 2, 0) / a.length)) / mean) / 10
    : null
}
export type Result = {
  id: TaskId
  hits: number
  total: number
  line: string
  metrics: Record<string, number | boolean | null | number[]>
  friction: number
  skipped?: boolean
  conditions?: Condition[]
}

export type Condition = {
  kind: string
  label: string
  hits: number
  errors: number
  timeouts: number
  touchMedianMs: number | null
  keyboardMedianMs: number | null
}

const labels: Record<string, string> = {
  go: '不含 3', stop: '含 3', light: '灯亮后',
  same: '一致', conflict: '不一致', valid: '提示正确', invalid: '提示指反', catch: '没有亮点',
  sparse: '8 个字母', dense: '16 个字母', load2: '跟两个球', load3: '跟三个球',
  match: '相同', diff: '不同', set2: '记两条线', set4: '记四条线',
  len3: '三个位置', len4: '四个位置', len5: '五个位置',
  repeat: '规则没变', switch: '换了规则', pm: '约定词', ongoing: '其他词',
  quiet: '安静等 5 秒', interrupted: '插题回来', immediate: '马上回答', later: '稍后回想',
}

export function skippedResult(id: TaskId): Result {
  return {
    id,
    skipped: true,
    hits: 0,
    total: 0,
    metrics: {},
    line: '这项已跳过，不计入本次结果。',
    friction: 0,
  }
}

export function scoreV3Task(id: TaskId, ts: Trial[], answers: Answer[], recognition?: string): Result {
  const rows = ts
    .map((t, i) => {
      const a = answers[i] ?? { value: '', ms: 0 }
      return { t, a, ok: a.value === t.correct }
    })
    .filter((r) => !r.t.watch)
  const total = rows.length,
    hits = rows.filter((r) => r.ok).length
  const subset = (k?: string) => rows.filter((r) => !k || r.t.kind === k)
  const count = (k: string) => subset(k).length,
    hit = (k: string) => subset(k).filter((r) => r.ok).length
  const times = (k?: string) =>
    subset(k)
      .filter((r) => r.ok && r.a.value)
      .map((r) => r.a.ms)
  const ms = (k?: string) => median(times(k)),
    early = rows.reduce((s, r) => s + (r.a.early ?? 0), 0)
  const metrics: Result['metrics'] = {}
  const conditions: Condition[] = Object.keys(labels).filter(k => count(k)).map(kind => {
    // 该停住时没按算答对；只有该答却没答的题才算超时。
    const timeouts = subset(kind).filter(r => !r.ok && !r.a.value).length
    return {
      kind,
      label: kind === 'later' && id === 'listening' ? '换个例子' : labels[kind],
      hits: hit(kind),
      errors: count(kind) - hit(kind) - timeouts,
      timeouts,
      touchMedianMs: median(subset(kind)
        .filter(r => r.ok && r.a.inputMethod === 'touch').map(r => r.a.ms)),
      keyboardMedianMs: median(subset(kind)
        .filter(r => r.ok && r.a.inputMethod === 'keyboard').map(r => r.a.ms)),
    }
  })
  let line = '',
    extra = 0
  function pair(x: string, y: string, l: string, r: string, timed = true) {
    for (const k of [x, y]) {
      metrics[k + 'Hit'] = hit(k)
      metrics[k + 'Total'] = count(k)
      if (timed) metrics[k + 'Ms'] = ms(k)
    }
    line = `${l}答对 ${hit(x)}/${count(x)} 次，${r}答对 ${hit(y)}/${count(y)} 次`
    if (timed) {
      const a = ms(x),
        b = ms(y)
      metrics.deltaMs = a === null || b === null ? null : b - a
    }
  }
  switch (id) {
    case 'sart': {
      const omission = count('go') - hit('go'),
        commission = count('stop') - hit('stop')
      Object.assign(metrics, {
        goTotal: count('go'),
        goHit: hit('go'),
        omission,
        stopTotal: count('stop'),
        stopHeld: hit('stop'),
        commission,
        medianMs: ms(),
        cvPercent: cv(times()),
      })
      line = `该按的 ${count('go')} 次按对了 ${hit('go')} 次，漏按 ${omission} 次；含 3 的 ${count('stop')} 次里误按了 ${commission} 次`
      break
    }
    case 'pvt':
      Object.assign(metrics, {
        total,
        validHits: hits,
        falseStarts: early,
        misses: total - hits,
        medianMs: ms(),
      })
      line = `亮灯 ${total} 次，及时按了 ${hits} 次，漏按 ${total - hits} 次，灯亮前抢按 ${early} 次`
      extra = early
      break
    case 'flanker':
    case 'stroop':
      pair(
        'same',
        'conflict',
        id === 'stroop' ? '字和颜色一致时' : '箭头同向时',
        id === 'stroop' ? '字和颜色不同时' : '中间箭头反向时',
      )
      break
    case 'posner':
      pair('valid', 'invalid', '提示正确时', '提示指反时')
      Object.assign(metrics, {
        noTargetHeld: hit('catch'),
        noTargetTotal: count('catch'),
        earlyPresses: early,
        falseAlarm: count('catch') - hit('catch'),
      })
      line += `；没亮点的 ${count('catch')} 次里误按 ${metrics.falseAlarm} 次，另外抢按 ${early} 次`
      extra = early
      break
    case 'search':
      pair('sparse', 'dense', '看 8 个字母时', '看 16 个字母时')
      metrics.denseMiss = subset('dense').filter((r) => r.t.correct === right && !r.ok).length
      line += `，其中漏掉了 ${metrics.denseMiss} 个 T`
      break
    case 'mot':
      pair('load2', 'load3', '跟两个球时', '跟三个球时', false)
      metrics.falseAlarms = rows.filter((r) => !r.ok && r.a.value === right).length
      metrics.misses = rows.filter((r) => !r.ok && r.t.correct === right).length
      line += `，认错 ${metrics.falseAlarms} 次，漏认 ${metrics.misses} 次`
      break
    case 'two_back':
      pair('match', 'diff', '字母相同时', '字母不同时', false)
      metrics.medianMs = ms()
      break
    case 'visual_wm':
      pair('set2', 'set4', '记两条线时', '记四条线时', false)
      metrics.missedChanges = rows.filter((r) => !r.ok && r.t.correct === right).length
      metrics.falseChanges = rows.filter((r) => !r.ok && r.a.value === right).length
      line += `，漏掉变化 ${metrics.missedChanges} 次，把没变的看成变了 ${metrics.falseChanges} 次`
      break
    case 'corsi': {
      let orderSwaps = 0,
        wrongCells = 0
      for (const { a, t, ok } of rows) {
        wrongCells += [...a.value].filter((v) => !t.correct.includes(v)).length
        if (!ok && [...a.value].sort().join('') === [...t.correct].sort().join('')) orderSwaps++
      }
      Object.assign(metrics, {
        exactRounds: hits,
        len3Exact: hit('len3'),
        len4Exact: hit('len4'),
        len5Exact: hit('len5'),
        orderSwaps,
        wrongCells,
      })
      line = `${total} 轮里有 ${hits} 轮顺序全对，${orderSwaps} 轮位置对了但顺序不对，点到没亮过的格子 ${wrongCells} 次`
      break
    }
    case 'switch':
      pair('repeat', 'switch', '规则没变时', '换规则后')
      break
    case 'pm_task': {
      const falsePmPresses = subset('ongoing').filter((r) => r.a.value === ' ').length,
        rememberedTargetWord = recognition === '雨伞'
      Object.assign(metrics, {
        pmHits: hit('pm'),
        ongoingHits: hit('ongoing'),
        falsePmPresses,
        rememberedTargetWord,
        ongoingMs: ms('ongoing'),
      })
      line = `看到「雨伞」的 ${count('pm')} 次里，记得按约定词 ${hit('pm')} 次。其他词分对 ${hit('ongoing')}/${count('ongoing')} 次，误按约定词 ${falsePmPresses} 次。最后${rememberedTargetWord ? '选对了' : '没选对'}约定词`
      extra = +!rememberedTargetWord
      break
    }
    case 'unravel': {
      pair('quiet', 'interrupted', '安静等待后', '插题回来后')
      const interruptQuizHit = subset('interrupted').filter(
          (r) => r.a.quiz === r.t.quiz?.answer,
        ).length,
        repeatedPrevStep = rows.filter((r) => +r.a.value === ((+r.t.correct + 2) % 4) + 1).length,
        skippedStep = rows.filter((r) => !r.ok && r.a.value).length - repeatedPrevStep
      Object.assign(metrics, { interruptQuizHit, repeatedPrevStep, skippedStep })
      line = `安静等 5 秒后接对 ${hit('quiet')}/${count('quiet')} 次，插了一道小题回来接对 ${hit('interrupted')}/${count('interrupted')} 次；一共重复上一步 ${repeatedPrevStep} 次，跳步 ${skippedStep} 次，小题答对 ${interruptQuizHit}/${count('interrupted')} 次`
      extra = count('interrupted') - interruptQuizHit
      break
    }
    case 'reading':
    case 'listening': {
      const read = id === 'reading',
        paragraphMs = rows.filter((r) => r.t.source).map((r) => r.a.readMs ?? 0)
      Object.assign(metrics, {
        immediateHit: hit('immediate'),
        [read ? 'delayedHit' : 'appliedHit']: hit('later'),
        totalHit: hits,
        answerMedianMs: ms(),
        ...(read ? { paragraphMs, readMs: paragraphMs.reduce((a, b) => a + b, 0) } : {}),
      })
      line = `每段结束就问的题答对 ${hit('immediate')}/${count('immediate')} 道，${read ? '最后回想细节和顺序' : '换个例子用规则'}答对 ${hit('later')}/${count('later')} 道`
      break
    }
  }
  return { id, hits, total, metrics, conditions, line: line + '。', friction: (total - hits + extra) / total }
}
export function summarizeSession(
  results: Result[],
  inputMethod: 'touch' | 'keyboard',
  preSurvey: Record<string, string>,
) {
  const ranked = results.filter((result) => !result.skipped).sort((a, b) => a.friction - b.friction)
  const solid = ranked.filter((r) => r.friction <= 0.1).slice(0, 3),
    weak = ranked
      .filter((r) => r.friction > 0 && !solid.includes(r))
      .reverse()
      .slice(0, 2)
  const names = (list: Result[]) => list.map((r) => `「${titles[r.id]}」`).join('、')
  const weakestGroups = weak.map((r) => groups.find((g) => g.ids.includes(r.id))!.name)
  const styleTag = weak.length
    ? ['先等一下型', '看清再选型', '细看目标型', '默记顺序型', '停顿接续型', '抓住细节型'][
        groups.findIndex((g) => g.name === weakestGroups[0])
      ]
    : '稳稳作答型'
  const freeOverview =
    (solid.length ? `这次${names(solid)}做得比较稳。` : '') +
    (weak.length ? `下次可以多练练${names(weak)}。` : '')
  return { results, freeOverview, styleTag, weakestGroups, inputMethod, preSurvey }
}

export function createSessionRecord({
  results,
  inputMethod,
  preSurvey,
  startedAt,
  completedAt = Date.now(),
}: Pick<V3SessionRecord, 'results' | 'inputMethod' | 'preSurvey'> & {
  startedAt: number
  completedAt?: number
}): V3SessionRecord {
  return {
    ...summarizeSession(results, inputMethod, preSurvey),
    id: crypto.randomUUID?.() ?? `v3-${completedAt}-${Math.random().toString(36).slice(2)}`,
    completedAt,
    // 按实际完成顺序保存，包含中途改成的阅读题和主动跳过的项目。
    draw: results.map(({ id }) => id),
    durationSec: Math.max(0, Math.round((completedAt - startedAt) / 1000)),
  }
}
