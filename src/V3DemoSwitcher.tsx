import { useState } from 'react'
import { ChevronDown, Monitor, Smartphone, Wrench, X } from 'lucide-react'
import type { ApiClient } from './apiClient.ts'

export function V3DemoSwitcher({
  api, miniApp, onGenerate, onIdentity, onGiveBeans, onUnlockAdmin, onLoginAdmin, onToggleView, onReconnect,
}: {
  api: ApiClient
  miniApp: boolean
  onGenerate: () => void
  onIdentity: (identity: 'visitor' | 'single' | 'weekly') => void
  onGiveBeans: () => void
  onUnlockAdmin: () => void
  onLoginAdmin: () => void
  onToggleView: () => void
  onReconnect: (base: string) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [base, setBase] = useState(() => localStorage.getItem('suibian.apiBase') ?? '')
  const [message, setMessage] = useState('')

  async function reconnect() {
    try {
      await onReconnect(base)
      setMessage(base ? '已切换到新地址' : '已清除后端地址')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '连接失败，请检查地址。')
    }
  }

  return <aside className="v3-demo-switcher">
    {open && <section className="v3-demo-drawer" aria-label="演示台">
      <header><h2>演示台</h2><button aria-label="收起演示台" onClick={() => setOpen(false)}><X/></button></header>
      <button className="v3-demo-wide" onClick={onGenerate}>生成 15 选 6 记录并打开报告</button>
      <fieldset><legend>体验身份</legend>
        <button disabled={api.mode !== 'demo'} onClick={() => onIdentity('visitor')}>未付费新访客</button>
        <button disabled={api.mode !== 'demo'} onClick={() => onIdentity('single')}>已付 3 元 · 看补差价</button>
        <button disabled={api.mode !== 'demo'} onClick={() => onIdentity('weekly')}>已开周卡</button>
        {api.mode !== 'demo' && <small>切换身份只在本机演示模式可用。</small>}
      </fieldset>
      <button className="v3-demo-wide" onClick={onGiveBeans}>送 500 颗能量豆</button>
      <button className="v3-demo-wide" onClick={onUnlockAdmin}>打开五个管理面板</button>
      <button className="v3-demo-wide" onClick={onLoginAdmin}>管理员密码登录</button>
      <button className="v3-demo-wide" onClick={onToggleView}>{miniApp ? <Monitor/> : <Smartphone/>}{miniApp ? '切换电脑网页视图' : '切换手机小程序视图'}</button>
      <label className="v3-demo-api">后端服务器地址<input inputMode="url" placeholder="https://api.example.cn" value={base} onChange={event => setBase(event.target.value)}/></label>
      <button className="v3-secondary" onClick={reconnect}>保存并重新连接</button>
      {message && <p role="status">{message}</p>}
    </section>}
    <button className="v3-demo-pill" aria-expanded={open} onClick={() => setOpen(value => !value)}><Wrench/>{open ? '收起演示台' : '演示台'}<ChevronDown/></button>
  </aside>
}
