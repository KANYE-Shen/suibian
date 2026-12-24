import { summarizeSession, type Result, type V3SessionRecord } from './v3Scoring.ts'
import { groups, titles, type TaskId } from './v3Tasks.ts'
import type { PlanId } from './commerce.ts'

export interface DetailedReport {
  style_tag: string
  key_moment: string
  mechanism_explain: string
  direction_advice: string
  week_plan?: { title: string; days: string; action: string; task: TaskId }[]
  scene_micro_actions?: { scene: string; action: string }[]
}

const tips: Record<TaskId, [string, string]> = {
  sart: ['连续按了几次，手容易跟着上一次的动作走', '每次都先找一遍 3，确定没有再按'],
  pvt: ['等的时间一变，按熟悉的节奏出手就容易早一步或晚一步', '手指放松地搭在按键上，看见绿色才按'],
  flanker: ['两侧的箭头也在指方向，容易把视线带到旁边', '先看正中间的箭头尖，再选方向'],
  stroop: ['读出字的意思和看清颜色是两件事，先读字容易选成字义', '只看一笔的颜色，默念颜色再选'],
  posner: ['箭头有时会指反，跟着箭头按可能错过真正的亮点', '让视线留在中间，等亮点出现再按'],
  search: ['来回扫同一片字母时，旁边的位置就容易漏掉', '从左上角开始，按行找 T，查完一行再换行'],
  mot: ['几个球靠近时，视线容易跟到旁边的球上', '先记住几个球围成的形状，靠近时再逐个确认'],
  two_back: ['新字母一出现，刚看到的那个容易和前两格的混在一起', '默念最近两个字母，拿新字母和第一个比完再往后移'],
  visual_wm: ['位置和方向需要一起记，只记住其中一个就不容易对上', '沿一个固定方向看，给每条线配上位置和朝向'],
  corsi: ['既要找对格子又要按顺序点，记住位置也可能点乱顺序', '把亮起的格子连成一条路线，沿原路点回去'],
  switch: ['换了规则，上一题的判断方法还很顺手', '每道题先念一遍“大小”或“单双”，再看数字'],
  pm_task: ['忙着给词语分类时，还得留意另一个约定', '每看到一个词，先确认是不是雨伞，再分类'],
  unravel: ['中间做了别的事，回来时容易把刚做完的那一步当成下一步', '停下前说出下一步的名字，回来先核对再动手'],
  reading: ['读到后面，前面出现的时间和顺序容易混在一起', '每读完一段，合上文字说一遍谁先做了什么'],
  listening: ['听明白例子后，换个情境还要记得原来的条件', '听完用“如果……就……”复述一遍，再换个例子试试'],
}

function ranked(results: Result[]) {
  return results.filter(r => !r.skipped && r.total).sort((a, b) => b.friction - a.friction)
}

export function basicSummary(session: V3SessionRecord) {
  const all = ranked(session.results)
  const { freeOverview } = summarizeSession(all, session.inputMethod, session.preSurvey)
  const bumpy = all.filter(r => r.friction > 0).slice(0, 2)
  if (!bumpy.length) return freeOverview + '这次完成的题都答对了。'
  const best = all.filter(r => !bumpy.includes(r)).reverse().slice(0, 3)
  const names = (rows: Result[]) => rows.map(r => '「' + titles[r.id] + '」').join('、')
  const steady = best.filter(r => r.friction <= 0.1)
  const lead = steady.length >= 2 ? names(steady) + '做得比较稳。'
    : best.length ? '这次' + names(best.slice(0, 2)) + '的情况是：' +
      best.slice(0, 2).map(r => r.hits + '/' + r.total).join('、') + ' 次答对。' : ''
  return lead + names(bumpy) + '有点卡，先看看下面哪种情况容易出错。'
}

// 题面先展示步骤 2.2 秒，再等待 3 秒。兼容记录里的旧文案。
export function resultText(result: Result, text = result.line) {
  return result.id === 'unravel' ? text.replace('安静等 5 秒', '安静等 3 秒') : text
}

function taskComparison(rows: Result[]) {
  const scores = (items: Result[]) => items.map(r => `「${titles[r.id]}」${r.hits}/${r.total}`).join('、')
  const correct = rows.filter(r => r.hits === r.total)
  const missed = rows.filter(r => r.hits < r.total)
  return [
    correct.length && `主任务全对：${scores(correct)}。`,
    missed.length && `有答错或超时：${scores(missed)}。`,
  ].filter(Boolean).join('\n')
}

function observations(result: Result) {
  const rows = (result.conditions ?? []).map(c => ({
    ...c,
    label: resultText(result, c.label),
    total: c.hits + c.errors + c.timeouts,
  })).sort((a, b) => a.hits / a.total - b.hits / b.total || b.total - a.total)
  const worst = rows[0]
  const name = '「' + titles[result.id] + '」'
  function speeds(condition: NonNullable<Result['conditions']>[number]) {
    return [
      condition.touchMedianMs !== null && `触屏答对通常用了 ${condition.touchMedianMs} 毫秒`,
      condition.keyboardMedianMs !== null && `键盘答对通常用了 ${condition.keyboardMedianMs} 毫秒`,
    ].filter(Boolean)
  }
  if (!worst || worst.hits === worst.total) {
    const timing = rows.flatMap(condition => {
      const byMethod = speeds(condition)
      return byMethod.length ? [condition.label + '时，' + byMethod.join('；')] : []
    })
    return name + '：' + resultText(result) + (timing.length ? '分开来看，' + timing.join('；') + '。' : '')
  }
  const best = rows.at(-1)!
  let text = `${name}里，${worst.label}时，${worst.total} 次答对 ${worst.hits} 次`
  if (worst.errors) text += `，答错 ${worst.errors} 次`
  if (worst.timeouts) text += `，超时 ${worst.timeouts} 次`
  if (best !== worst) text += `；${best.label}时，${best.total} 次答对 ${best.hits} 次`
  const timing = speeds(worst)
  if (timing.length) text += `。“${worst.label}”时，` + timing.join('；')
  return text + '。'
}

export function generateGroundedAiReport(session: V3SessionRecord, tier: PlanId): DetailedReport {
  const rows = ranked(session.results)
  const target = rows[0]
  const { styleTag } = summarizeSession(rows, session.inputMethod, session.preSurvey)
  const { sleep, speed, shortVideo } = session.preSurvey
  const habits = [
    sleep && '昨晚睡眠「' + sleep + '」',
    shortVideo && '刷短视频「' + shortVideo + '」',
    speed && '看视频或听课「' + speed + '」',
  ].filter(Boolean)
  const method = session.inputMethod === 'touch' ? '触屏' : '键盘'
  const [reason, tip] = tips[target.id]
  const moments = [observations(target)]
  if (rows[1]?.friction) moments.push(observations(rows[1]))
  if (session.focusLosses) {
    moments.push(`这轮离开页面 ${session.focusLosses} 次。下次可以先关掉通知，看看漏答的次数有没有变化。`)
  }

  let explanation = `做「${titles[target.id]}」时，${reason}。`
  if (!target.friction) {
    explanation = '这轮没有明显失误。下次换一组题，看看能不能继续用同样的办法答对。'
  } else if (target.id === 'unravel' && target.hits === target.total) {
    explanation = '你每次都接对了装箱步骤，失分在插播小题。下次先默念要接的那一步，再看清小题问的是不是单数。'
  } else if (target.id === 'unravel' && !target.metrics.repeatedPrevStep) {
    explanation = target.metrics.skippedStep
      ? `这轮跳步 ${target.metrics.skippedStep} 次。记住最后做完的步骤后，只往前数一格。比如停在「4 贴签」，下一步就是「1 取盒」。`
      : '这轮有题没来得及选。停下时先想好下一步的编号，回来后再按循环顺序核对一次。'
  }
  if (habits.length) {
    explanation += `\n测试前的自评：${habits.join('，')}。复测时也记下当天的情况，看看哪些失误会反复出现。`
  }

  const detail: DetailedReport = {
    style_tag: `${styleTag}\n${taskComparison(rows)}`,
    key_moment: moments.join('\n\n'),
    mechanism_explain: explanation,
    direction_advice: `再做「${titles[target.id]}」时，${tip}。\n` +
      `下次仍用${method}做这一项，先比答对的比例，再比同类题答对时花了多久。触屏和键盘的用时分开看。`,
  }
  if (tier === 'single') return detail

  const group = groups.find(g => g.ids.includes(target.id))!
  const other = group.ids.find(id => id !== target.id) ?? target.id
  return {
    ...detail,
    week_plan: [
      {
        title: '先记下平时的表现',
        days: '第 1–2 天',
        task: target.id,
        action: `第 1 天用${method}做一轮「${titles[target.id]}」，记下试做时在哪一步犹豫了。\n` +
          `第 2 天再做一轮。试试这个办法：${tip}。留意昨天拿不准的地方，今天能不能顺利做完。`,
      },
      {
        title: '换一项练习，试着用上提示',
        days: '第 3–5 天',
        task: other,
        action: `第 3 天换成「${titles[other]}」。${tips[other][1]}。\n` +
          '第 4 天挑一道拿不准的题，说说自己是怎么判断的。第 5 天不看提示再做一轮，看看能不能记住这个办法。',
      },
      {
        title: '回到原题型，看看变化',
        days: '第 6–7 天',
        task: target.id,
        action: `第 6 天用${method}再做「${titles[target.id]}」，试做时留意第 1 天犹豫的地方，这次能不能一次做对。\n` +
          '第 7 天在相近的时段再做一轮。做完写下一条最管用的提醒，明天在学习或工作中试一次。',
      },
    ],
    scene_micro_actions: [
      { scene: '工作', action: target.id === 'unravel' ? '回消息前，在草稿末尾写下回来先做哪一步。' : '发文件前，只核对收件人、附件和日期。' },
      { scene: '学习', action: speed?.includes('2.0') ? '挑一小段课用原速听，关掉画面复述条件。' : '每看完一页，合上书说出一个要点。' },
      { scene: '日常', action: shortVideo?.includes('停不下来') ? '打开短视频前先定个结束提醒，响了就放下手机。' : '出门前按固定顺序摸一遍钥匙、手机和卡。' },
    ],
  }
}
