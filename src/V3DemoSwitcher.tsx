import { Monitor, Smartphone } from 'lucide-react'

export function V3DemoSwitcher({ miniApp, onToggleView }: {
  miniApp: boolean
  onToggleView: () => void
}) {
  const label = miniApp ? '切换电脑网页视图' : '切换手机小程序视图'
  return (
    <button
      className="v3-view-toggle border-trace"
      aria-label={label}
      title={label}
      onClick={onToggleView}
    >
      {miniApp ? <Monitor /> : <Smartphone />}
      <span>{label}</span>
    </button>
  )
}
