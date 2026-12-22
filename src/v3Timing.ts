import { useEffectEvent, useLayoutEffect, useRef } from 'react'

// 阶段开始时计时。作答、抢按提示等引起的重新渲染不能把截止时间向后推。
export function useAfter(delay: number | null, callback: () => void) {
  const fire = useEffectEvent(callback)
  useLayoutEffect(() => {
    if (delay === null) return
    const timer = window.setTimeout(() => fire(), delay)
    return () => window.clearTimeout(timer)
  }, [delay])
}

export function useElapsed(active = true) {
  const start = useRef(0)
  useLayoutEffect(() => {
    if (active) start.current = performance.now()
  }, [active])
  return () => Math.max(0, Math.round(performance.now() - start.current))
}
