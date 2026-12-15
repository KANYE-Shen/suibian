import {useState} from 'react'
import {ArrowRight, Check, Coins, Wallet, Plus} from 'lucide-react'
import {accountOf,credit,money,passSize,points,price,redeemCost,walletCents,type Destination,type Entry} from './account.ts'
import {dateText,ongoing,type Study} from './study.ts'
import {Modal} from './ui.tsx'

function line(o:Entry){
  switch(o.kind){
    case 'credit':return o.target==='wallet'?['余额充值','+'+money(o.cents)]:['积分充值 · '+money(o.cents),'+'+o.cents+' 积分']
    case 'wallet':return ['专注画像','−'+money(o.cents)]
    case 'points':return ['专注画像','−'+redeemCost+' 积分']
    case 'pass':return ['专注画像','−1 次']
    case 'bundle':return ['模拟开通畅测套餐','+'+passSize+' 次']
    case 'cash':return ['单次模拟支付',price]
  }
}

type Props={study:Study;save:(s:Study)=>void;close:()=>void;spend:()=>void}
export function AdminWallet({study,save,close,spend}:Props){
  const [target,choose]=useState<Destination>('wallet')
  const [amount,setAmount]=useState('5')
  const [receipt,show]=useState('')
  const a=accountOf(study)
  const cents=/^\d{1,4}(\.\d{1,2})?$/.test(amount)?Math.round(Number(amount)*100):0
  const valid=cents>0&&cents<=100000
  function topUp(){
    const next=credit(study,target,cents)
    if(next===study)return
    save(next)
    show(target==='wallet'?money(cents)+' 已到账':cents+' 积分已到账')
  }
  const pending=!!(ongoing(study)||a.ticket)
  return <Modal title="模拟钱包" close={close} className="admin-wallet">
    <p className="small">仅用于管理员测试，不会实际收款。</p>
    <div className="funds" role="group" aria-label="充值到">
      <button aria-pressed={target==='wallet'} onClick={()=>{choose('wallet');show('')}}>
        <span><Wallet/>模拟余额</span><b>{money(walletCents(a))}</b>
      </button>
      <button aria-pressed={target==='points'} onClick={()=>{choose('points');show('')}}>
        <span><Coins/>积分</span><b>{points(a)}</b>
      </button>
    </div>
    <label className="amount-label" htmlFor="fund-amount">充值金额（元）</label>
    <div className="amount-row">
      {[1,3,5,10].map(n=><button key={n} aria-pressed={amount===String(n)}
        onClick={()=>{setAmount(String(n));show('')}}>¥{n}</button>)}
      <input id="fund-amount" type="text" placeholder="自定义" inputMode="decimal" maxLength={7}
        value={amount} onChange={ev=>{setAmount(ev.target.value.trim());show('')}}/>
    </div>
    <div role="status" className={'fund-status'+(receipt?' success':'')}>
      {receipt?<><Check/>{receipt}</>:!valid?'请输入 0.01 至 1000 元，最多两位小数。':
        target==='wallet'?'将存入模拟余额 '+money(cents):'将获得 '+cents+' 积分 · ¥1 = 100 积分'}
    </div>
    <div className="wallet-actions">
      <button className="secondary" disabled={!valid} onClick={topUp}><Plus/>确认模拟充值</button>
      <button className="primary" disabled={pending} onClick={spend}>去消费<ArrowRight/></button>
    </div>
    {pending&&<p className="small">已有一轮评估待完成，完成后可再次消费。</p>}
    <h3>交易流水</h3>
    {a.orders.length?<ol className="ledger" aria-label="交易流水">
      {[...a.orders].reverse().map((o,i)=>{
        const [label,change]=line(o)
        return <li key={a.orders.length-i}>
          <span>{label}<small>{dateText(o.at,true)}</small></span>
          <b className={change.startsWith('+')?'positive':''}>{change}</b>
        </li>
      })}
    </ol>:<p className="small">暂无交易</p>}
  </Modal>
}
