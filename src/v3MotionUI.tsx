import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { JSX, ReactNode } from 'react'
import { X } from 'lucide-react'

function useMedia(query: string) {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia(query).matches
  )

  useEffect(() => {
    const media = window.matchMedia(query)
    const update = () => setMatches(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [query])

  return matches
}

const trailLength = 8

export function CursorAura(): JSX.Element | null {
  const dots = useRef<(HTMLSpanElement | null)[]>([])
  const fine = useMedia('(hover: hover) and (pointer: fine)')
  const reduced = useMedia('(prefers-reduced-motion: reduce)')

  useEffect(() => {
    if (!fine || reduced) return

    const points = dots.current.map((dot, i) => ({
      dot,
      x: 0,
      y: 0,
      scale: (1 - i * 0.09).toFixed(2),
      opacity: ((1 - i / trailLength) * 0.72).toFixed(2),
    }))
    let mouseX = 0
    let mouseY = 0
    let visible = false
    let frame: number | null = null

    function draw() {
      points.forEach((point, i) => {
        const previous = points[i - 1]
        if (!visible || i === 0) {
          point.x = mouseX
          point.y = mouseY
        } else {
          point.x += (previous.x - point.x) * 0.38
          point.y += (previous.y - point.y) * 0.38
        }
        if (!point.dot) return
        point.dot.style.transform = `translate3d(${point.x}px, ${point.y}px, 0) scale(${point.scale})`
        if (!visible) point.dot.style.opacity = point.opacity
      })
      visible = true
      // 鼠标快速折返时，尾点可能比中间的点先回到光标处。
      const settled = points.every(point => Math.hypot(mouseX - point.x, mouseY - point.y) < 0.3)
      frame = settled ? null : requestAnimationFrame(draw)
    }

    function move(event: PointerEvent) {
      if (event.pointerType === 'touch') return
      mouseX = event.clientX
      mouseY = event.clientY
      if (frame === null) frame = requestAnimationFrame(draw)
    }

    function hide() {
      if (frame !== null) cancelAnimationFrame(frame)
      frame = null
      visible = false
      for (const { dot } of points) {
        if (dot) dot.style.opacity = '0'
      }
    }

    window.addEventListener('pointermove', move, { passive: true })
    document.documentElement.addEventListener('pointerleave', hide)
    window.addEventListener('blur', hide)
    return () => {
      hide()
      window.removeEventListener('pointermove', move)
      document.documentElement.removeEventListener('pointerleave', hide)
      window.removeEventListener('blur', hide)
    }
  }, [fine, reduced])

  if (!fine || reduced) return null
  return (
    <div aria-hidden="true" style={{ color: 'var(--primary)', pointerEvents: 'none' }}>
      {Array.from({ length: trailLength }, (_, i) => (
        <span
          key={i}
          ref={dot => { dots.current[i] = dot }}
          className="trail-dot"
          style={{ opacity: 0 }}
        />
      ))}
    </div>
  )
}

export function Annotate({ note, children, arrow = true }: {
  note: string
  children: ReactNode
  arrow?: boolean
}): JSX.Element {
  return (
    <span className="annotate-group">
      <span className="annotate" data-note={note}>{children}</span>
      {arrow && (
        <svg className="annotate-arrow" viewBox="0 0 36 26" aria-hidden="true">
          <path pathLength="1" d="M6 2 Q16 14 26 22 M20 22 L27 23 L25 16" />
        </svg>
      )}
    </span>
  )
}

export function SkeletonBlock({ lines = 3, className = '' }: {
  lines?: number
  className?: string
}): JSX.Element {
  return (
    <div className={`v3-card v3-skeleton ${className}`} role="status" aria-label="正在加载">
      {Array.from({ length: lines }, (_, index) => (
        <span key={index} className="skeleton-pulse" aria-hidden="true" />
      ))}
    </div>
  )
}

export function AnimatedPresenceSheet({
  open,
  onClose,
  label,
  children,
  className = '',
}: {
  open: boolean
  onClose: () => void
  label: string
  children: ReactNode
  className?: string
}): JSX.Element | null {
  const dialog = useRef<HTMLDialogElement>(null)
  const [mounted, setMounted] = useState(open)
  const [requested, setRequested] = useState(false)
  const reduced = useMedia('(prefers-reduced-motion: reduce)')
  const close = useRef(onClose)
  const exiting = !open || requested

  useLayoutEffect(() => {
    close.current = onClose
  }, [onClose])

  useLayoutEffect(() => {
    if (open) setMounted(true)
    else setRequested(false)
  }, [open])

  useLayoutEffect(() => {
    const element = dialog.current
    if (!mounted || !element) return
    element.showModal()
    return () => element.close()
  }, [mounted])

  useEffect(() => {
    if (!mounted || !exiting) return
    const finish = () => {
      setMounted(false)
      setRequested(false)
      if (requested && open) close.current()
    }
    if (reduced) {
      finish()
      return
    }
    const timer = window.setTimeout(finish, 280)
    return () => window.clearTimeout(timer)
  }, [mounted, exiting, requested, open, reduced])

  if (!mounted) return null
  return (
    <dialog
      ref={dialog}
      className="v3-sheet-scrim"
      aria-label={label}
      aria-modal="true"
      data-exiting={exiting}
      onCancel={event => {
        event.preventDefault()
        setRequested(true)
      }}
      onClickCapture={event => {
        const target = event.target
        const closeButton = target instanceof Element && target.closest('button[aria-label="关闭"], [data-sheet-close]')
        if (target === event.currentTarget || closeButton) {
          event.preventDefault()
          event.stopPropagation()
          setRequested(true)
        }
      }}
    >
      <section className={`v3-sheet-card ${className} ${exiting ? 'scale-out' : 'elastic-scale'}`}>
        <button type="button" className="v3-sheet-close" aria-label="关闭"><X /></button>
        {children}
      </section>
    </dialog>
  )
}
