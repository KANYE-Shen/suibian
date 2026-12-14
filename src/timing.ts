import { tasks, trialMs, type Trial, type Timed } from './bank.ts'
import type { Response, Press } from './scoring.ts'

export const prepareMs = 1100
export const beginMs = 650
export const maxGap = 250

export interface Frame {
  at: number
  phase: '准备' | '开始' | '题目' | '遮罩' | '空屏' | '重新开始记'
  index: number
}
export function sequence(id: Timed, list: Trial[]) {
  const events: Frame[] = [
    {at: 0, phase:'准备', index:-1}, {at:prepareMs, phase:'开始', index:-1},
  ]
  let at = prepareMs + beginMs
  list.forEach((t, index) => {
    if ('position' in t && t.position === 1 && index !== 0) {
      events.push({at,phase:'重新开始记',index})
      at += tasks.two_back.between_blocks_ms
    }
    events.push({at,phase:'题目',index})
    if (id === 'sart' || id === 'two_back') {
      const ms = id === 'sart' ? tasks.sart.digit_ms : tasks.two_back.letter_ms
      events.push({at:at+ms,phase:'遮罩',index})
    } else {
      events.push({at:at+tasks[id].window_ms,phase:'空屏',index})
    }
    at += trialMs(id)
  })
  return {events, end:at}
}
export function keyFor(id: Timed, code: string) : Press | undefined {
  if (id === 'sart') return code === 'Space' ? 'press' : undefined
  if (code === 'ArrowLeft') return 'left'
  if (code === 'ArrowRight') return 'right'
}

// Schedule against one clock so that rounding to a refresh never accumulates.
export function runClock(id: Timed, list: Trial[], paint: (frame: Frame) => void,
    finish: (data: Response[]) => void, lag: () => void, feedback: (data: Response[]) => void) {
  const timeline = sequence(id, list)
  const data: Response[] = Array(list.length).fill(null)
  let cursor = 0, index = -1, onset = 0, close = 0
  let origin: number | undefined, last: number | undefined, handle: number
  let stopped = false
  function onKey(e: KeyboardEvent) {
    if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing) return
    const key = keyFor(id,e.code)
    if (!key) return
    e.preventDefault()
    if (e.repeat || stopped || index < 0 || data[index] || list[index].answer === null) return
    const at = e.timeStamp
    if (at >= onset && at < close) {
      data[index] = {key,ms:at-onset}
      feedback(data.slice(0,index+1))
    }
  }
  function dispose() {
    stopped = true
    cancelAnimationFrame(handle)
    document.removeEventListener('keydown',onKey)
  }
  function settle() {
    if(index>=0 && !data[index])feedback(data.slice(0,index+1))
    index=-1
  }
  function tick() {
    if (stopped) return
    const now = performance.now()
    origin ??= now
    if (last !== undefined && now - last > maxGap) { dispose(); lag(); return }
    last = now
    if (now - origin >= timeline.end) { settle(); dispose(); finish(data); return }
    const step = timeline.events[cursor]
    if (step && now - origin >= step.at) {
      cursor++
      if (step.phase!=='遮罩')settle()
      paint(step)
      if (step.phase === '题目') {
        index = step.index
        onset = performance.now()
        close = onset + tasks[id].window_ms
      }
    }
    handle = requestAnimationFrame(tick)
  }
  handle = requestAnimationFrame(tick)
  document.addEventListener('keydown',onKey)
  return dispose
}
