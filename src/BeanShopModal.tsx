import { useEffect, useState } from 'react'
import { ArrowRight, CalendarCheck, Gift, ShoppingBag, Sparkles, X } from 'lucide-react'
import { localDay, shop, streak, type Item } from './commerce.ts'
import type { ApiClient } from './apiClient.ts'

export function BeanShopModal({ api, close, sync }: { api: ApiClient; close: () => void; sync: () => void }) {
  const [, update] = useState(0)
  const [error, setError] = useState('')
  const user = api.account
  const today = Date.now()
  const signed = user.logs.some(log => log.kind === 'checkIn' && localDay(log.at) === localDay(today))
  const checked = new Set(user.logs
    .filter(log => log.kind === 'checkIn' || log.kind === 'protected')
    .map(log => localDay(log.at)))
  const weekdays = ['日', '一', '二', '三', '四', '五', '六']
  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [close])
  async function checkIn() {
    try {
      await api.checkIn()
      update(n => n + 1)
      sync()
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '签到没成功，请再试一次。')
    }
  }
  async function buy(item: Item) {
    try {
      await api.buy(item)
      update(n => n + 1)
      sync()
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '兑换没成功，请再试一次。')
    }
  }
  return (
    <div className="v3-sheet-scrim" onMouseDown={event => {
      if (event.target === event.currentTarget) close()
    }}>
      <section className="v3-bean-modal" role="dialog" aria-modal="true" aria-label="专注能量豆兑换屋">
        <header>
          <div><span><Sparkles />专注能量豆</span><button aria-label="关闭" onClick={close}><X /></button></div>
          <h2>你有 {user.beans} 豆</h2>
        </header>
        <div className="v3-signin">
          <div><CalendarCheck /><p><b>{streak(user, today)} 天连续打卡</b><br />每天签到 +80 豆，连续 3 天 +60 豆，连续 7 天 +150 豆</p></div>
          <ol>
            {Array.from({ length: 7 }, (_, i) => {
              const date = new Date(today)
              date.setDate(date.getDate() - 6 + i)
              const value = date.getTime()
              return (
                <li key={value} data-done={checked.has(localDay(value))} data-today={i === 6}
                  title={'周' + weekdays[date.getDay()]}>
                  <small>周{weekdays[date.getDay()]}</small>{date.getDate()}
                </li>
              )
            })}
          </ol>
          <button className="v3-primary" disabled={signed} onClick={checkIn}>
            {signed ? '今天已签到' : '今天签到，领 80 豆'}
          </button>
        </div>
        <h3><ShoppingBag />能量豆兑换屋</h3>
        <ul>
          {(Object.entries(shop) as [Item, typeof shop[Item]][]).map(([id, item]) => (
            <li key={id}>
              <div><b>{item.name}</b><small>{item.price} 豆</small>
                <small>{id === 'protection' ? '断签时自动保护昨天' :
                  id === 'retest' ? '今天多测一回，不开会员也能用' :
                  id === 'exam' || id === 'afternoon' ? '随时打开阅读专题干货' : '马上换上，也可随时换回'}</small>
              </div>
              <button disabled={user.beans < item.price} onClick={() => buy(id)}>{id === 'sage' || id === 'apricot' ? <Gift /> : <ArrowRight />}兑换</button>
            </li>
          ))}
        </ul>
        <p className="v3-cost-note">每日训练里，完成一局小训练 +30 豆，看完干货并复述 +45 豆。豆子只换店里的物品。</p>
        {error && <p className="v3-error" role="alert">{error}</p>}
      </section>
    </div>
  )
}
