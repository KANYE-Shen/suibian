import {useEffect, useState} from 'react'
import {ArrowRight, CalendarCheck, Check, ChevronRight, CircleCheck, Gift, Radar, Sparkles, Star, TicketCheck, UserRound, UsersRound} from 'lucide-react'
import {Modal} from './ui.tsx'
import {dateText, type Study} from './study.ts'
import {accountOf,dateKey,participant,pass,passDays,passSize,points,price,purchase,redeemCost,reward,signIn,week,type Account,type Method,type Person} from './account.ts'

function Coin(){
  return <i className="sun-coin" aria-hidden><Star/></i>
}
export function WalletButton({account,open}:{account:Account;open:()=>void}){
  const balance=points(account)
  const checked=account.days.includes(dateKey(Date.now()))
  return <button className="wallet-button" aria-label="每日签到" aria-haspopup="dialog"
    title={(checked?'今日已签到':'签到领 '+reward+' 积分')+' · 余额 '+balance+' 积分'} onClick={open}>
    <Coin/><span>{balance}</span>{!checked&&<i className="unclaimed"/>}
  </button>
}
export function UnlockButton({account,open}:{account:Account;open:()=>void}){
  const {remaining}=pass(account)
  const hint=remaining?'套餐剩余 '+remaining+' 次 · 本次使用 1 次':'单次 '+price+' 或 '+redeemCost+' 积分'
  return <div className="unlock-wrap">
    <button className="secondary unlock" onClick={open} aria-haspopup="dialog" aria-describedby="unlock-cost">
      <Radar/>专注画像{remaining>0&&<span>{remaining} 次</span>}<ChevronRight/>
    </button>
    <span role="tooltip" id="unlock-cost">{hint}</span>
  </div>
}
type Controls={study:Study;save:(study:Study)=>void;close:()=>void}

export function CheckIn({study,save,close}:Controls){
  const [now,update]=useState(Date.now)
  const [claimed,setClaimed]=useState('')
  const today=dateKey(now)
  const account=accountOf(study)
  const balance=points(account)
  const done=account.days.includes(today)
  const days=week(now)
  const earned=days.filter(d=>account.days.includes(d)).length
  useEffect(()=>{
    const tick=()=>update(Date.now())
    const midnight=new Date(now)
    midnight.setHours(24,0,0,0)
    const timer=setTimeout(tick,Math.max(1,midnight.getTime()-Date.now()))
    window.addEventListener('focus',tick)
    return ()=>{clearTimeout(timer);window.removeEventListener('focus',tick)}
  },[now])
  function claim(){
    const at=Date.now(),next=signIn(study,at)
    update(at)
    if(next===study)return
    save(next)
    setClaimed(dateKey(at))
  }
  return <Modal title="每日签到" close={close} className="check-in">
    <div className="wallet-overview">
      <div><span>我的积分</span><strong><Coin/>{balance}</strong></div>
      <div className="week-count"><CalendarCheck/>本周已签 {earned} / 7 天</div>
    </div>
    <ol className="week" aria-label="本周签到">
      {days.map((day,i)=>{
        const state=account.days.includes(day)?'claimed':day===today?'today':day<today?'missed':'future'
        const status={claimed:'已领',today:'今天',missed:'错过',future:'待领'}[state]
        return <li key={day} data-day={state} aria-current={day===today?'date':undefined}
          aria-label={day+' '+status+' '+reward+' 积分'}>
          <span>{day===today?'今天':'周'+'一二三四五六日'[i]}</span>
          <div className="reward-tile">
            <Coin/><b>+{reward}</b>
            {state==='today'&&<Sparkles className="coin-sparks" aria-hidden/>}
            {state==='claimed'&&<Check className="reward-check" aria-hidden/>}
          </div>
          <time dateTime={day}>{state==='missed'?'错过':state==='claimed'?'已签':day.slice(5).replace('-','/')}</time>
        </li>
      })}
    </ol>
    <div className="redeem-track">
      <div className="between"><span>专注画像 · 每次 {redeemCost} 积分</span>
        <b>{balance<redeemCost?'还差 '+(redeemCost-balance)+' 分':'可兑换 '+Math.floor(balance/redeemCost)+' 次'}</b></div>
      <progress value={Math.min(balance,redeemCost)} max={redeemCost} aria-label="积分兑换进度"/>
    </div>
    <div className="check-actions">
      {done?<><span className="claim-success" role="status"><CircleCheck/>{claimed===today?reward+' 积分已到账':'今日已签到'}</span>
        <button className="primary" onClick={close}>完成<ArrowRight/></button></>:
      <><button className="subtle" onClick={close}>稍后再说</button>
        <button className="primary claim" onClick={claim}><Gift/>签到领 {reward} 积分</button></>}
    </div>
  </Modal>
}

export function Checkout({study,save,close,start}:Controls&{start:()=>void}){
  const a=accountOf(study)
  const balance=points(a), {remaining,expires}=pass(a)
  const [person,choose]=useState<Person>('owner')
  const [name,write]=useState('')
  const [method,select]=useState<Method|'bundle'>(remaining?'pass':'cash')
  const [opened,announce]=useState(false)
  const [error,fail]=useState('')
  const ticket=a.ticket
  function confirm(){
    const next=purchase(study,method,{person,name})
    if(next===study){
      fail(method==='pass'?'套餐次数已用完或到期，请重新选择。':'本次未扣费，请检查可用积分。')
      return
    }
    save(next)
    if(method==='bundle'){
      announce(true)
      select('pass')
    }
  }
  if(ticket)return <Modal title="已解锁专注画像" close={start} className="checkout">
    <div className="receipt">
      <CircleCheck/>
      <h3>{participant(ticket)}</h3>
      <p>{ticket.method==='cash'?'模拟支付 '+price:ticket.method==='points'?'已扣除 '+redeemCost+' 积分 · 余额 '+balance+' 积分':'已使用 1 次 · 套餐剩余 '+remaining+' 次'}</p>
      <button className="primary" onClick={start}>选择评估目标<ArrowRight/></button>
    </div>
  </Modal>
  const options:{id:Method|'bundle';title:string;detail:string;amount:string}[]=remaining?[
    {id:'pass',title:'使用套餐次数',detail:dateText(expires,true)+' 到期',amount:'剩 '+remaining+' 次'},
  ]:[
    {id:'cash',title:'单次解锁',detail:'模拟支付，不实际扣款',amount:price},
    {id:'points',title:'积分兑换',detail:'余额 '+balance+' 积分',amount:redeemCost+' 积分'},
    {id:'bundle',title:'畅测套餐',detail:passDays+' 天有效 · 本人、访客共享',amount:'赠 '+passSize+' 次'},
  ]
  const short=method==='points'&&balance<redeemCost
  const action=method==='cash'?'模拟支付 '+price:method==='bundle'?'模拟开通套餐':method==='pass'?'使用 1 次':
    short?'还差 '+(redeemCost-balance)+' 积分':'确认兑换 '+redeemCost+' 积分'
  return <Modal title="专注画像" close={close} className="checkout">
    <p className="small">六项基线评估 · 六维报告 · 长期日常训练</p>
    <div className="identity-choice">
      <div className="switcher" role="group" aria-label="本次评估对象">
        <button aria-pressed={person==='owner'} onClick={()=>choose('owner')}><UserRound/>本人</button>
        <button aria-pressed={person==='guest'} onClick={()=>choose('guest')}><UsersRound/>访客</button>
      </div>
      <input aria-label="备注姓名" placeholder="备注姓名（选填）" maxLength={20} value={name} onChange={e=>write(e.target.value)}/>
    </div>
    {person==='guest'&&<p className="small">单独存入访客报告，不计入本人历史。</p>}
    {person==='owner'&&!study.series.length&&<button className="free-start" onClick={start}>本人首次评估免费<ChevronRight/></button>}
    {opened&&<p className="success" role="status"><Gift/>套餐已开通，{passSize} 次已到账</p>}
    <div className="payment-choices" role="group" aria-label="解锁方式">
      {options.map(o=><button key={o.id} aria-pressed={o.id===method} onClick={()=>{select(o.id);fail('')}}>
        <span className="tick" aria-hidden/>
        <span>{o.title}<small>{o.detail}</small></span><b>{o.amount}</b>
      </button>)}
    </div>
    {error&&<p role="alert">{error}</p>}
    <div className="actions">
      <span className="small">{method==='bundle'?'演示开通，不实际扣款':method==='pass'?'本次消耗 1 次':short?'每天签到 +80 积分':'积分参考：¥1 = 100 积分'}</span>
      <button className="primary" disabled={short} onClick={confirm}><TicketCheck/>{action}</button>
    </div>
  </Modal>
}
