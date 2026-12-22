import { useState } from 'react'
import { ArrowUpRight, BookOpen, CalendarCheck, Coins } from 'lucide-react'
import { localDay } from './commerce.ts'
import { enabledScienceLinks, recordScienceClick, saveAdminConfig } from './v3AdminData.ts'
import { safeLink, type ApiClient } from './apiClient.ts'

function ScienceShelf({ api }: { api: ApiClient }) {
  const [config, setConfig] = useState(() => api.adminConfig)
  function opened(id: string) {
    if (api.mode === 'live') {
      void api.recordScienceClick(id)
      return
    }
    const next = recordScienceClick(config, id)
    saveAdminConfig(next)
    setConfig(next)
  }
  return (
    <section className="v3-science-shelf" aria-labelledby="v3-science-title">
      <header><div><span>专注科学精选</span><h2 id="v3-science-title">有来源的短读</h2></div><BookOpen/></header>
      <div className="v3-science-grid">
        {enabledScienceLinks(config).map(item => {
          let href = '#'
          try { href = safeLink(item.url) } catch { return null }
          return <a key={item.id} href={href} target="_blank" rel="noopener noreferrer" onClick={() => opened(item.id)}>
            <small>{item.source}</small><strong>{item.title}</strong><span>{item.takeaway}</span><i><ArrowUpRight/>打开原文</i>
          </a>
        })}
      </div>
    </section>
  )
}

function CheckInStrip({ api, refresh, openShop }: { api: ApiClient; refresh: () => void; openShop: () => void }) {
  const [error, setError] = useState('')
  const today = Date.now()
  const signed = api.account.logs.some(log => log.kind === 'checkIn' && localDay(log.at) === localDay(today))
  async function checkIn() {
    try { await api.checkIn(); setError(''); refresh() }
    catch (reason) { setError(reason instanceof Error ? reason.message : '签到没成功，请再试一次。') }
  }
  return <section className="v3-checkin-strip">
    <div><Coins/><span><b>{api.account.beans} 颗能量豆</b><small>{signed ? '今天已签到' : '签到可领 80 颗，训练豆也在这里累积'}</small></span></div>
    <button className="v3-secondary" disabled={signed} onClick={checkIn}><CalendarCheck/>{signed ? '已签到' : '签到领豆'}</button>
    <button className="v3-link" onClick={openShop}>打开兑换屋</button>
    {error && <small role="alert">{error}</small>}
  </section>
}

export function V3HomepageSections({ api, refresh, openShop }: {
  api: ApiClient
  refresh: () => void
  openShop: () => void
}) {
  return <div className="v3-home-sections">
    <CheckInStrip api={api} refresh={refresh} openShop={openShop}/>
    <ScienceShelf api={api}/>
  </div>
}
