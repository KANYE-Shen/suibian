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

export function CursorAura(): JSX.Element | null {
  const ref = useRef<HTMLDivElement>(null)
  const fine = useMedia('(hover: hover) and (pointer: fine)')
  const reduced = useMedia('(prefers-reduced-motion: reduce)')

  useEffect(() => {
    const aura = ref.current
    if (!aura || !fine || reduced) return

    let frame = 0
    let x = 0
    let y = 0
    let target: EventTarget | null = null

    const move = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      x = event.clientX
      y = event.clientY
      target = event.target
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const active = target instanceof Element && target.closest('h1,h2,h3,h4,h5,h6,p,button,.border-trace')
        aura.style.transform = `translate3d(${x}px, ${y}px, 0)`
        aura.style.opacity = active ? '1' : '0.48'
      })
    }

    const hide = () => {
      cancelAnimationFrame(frame)
      frame = 0
      aura.style.opacity = '0'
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
  return <div ref={ref} className="cursor-aura" aria-hidden="true" />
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
