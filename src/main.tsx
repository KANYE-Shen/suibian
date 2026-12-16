import {useContext,useEffect, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Wallet} from 'lucide-react'
import {Export, Footer, Home, ResetNotice, TopBar, type FocusDraft, type Tab} from './ui.tsx'
import {Assessment} from './Assessment.tsx'
import {ReportAccess,useReportAccess} from './reportAccess.ts'
import {Report} from './Report.tsx'
import {useReports} from './useReports.ts'
import {Training} from './Training.tsx'
import {accountOf,beginAssessment,dateKey} from './account.ts'
import {CheckIn,Checkout,UnlockButton,WalletButton} from './AccountUI.tsx'
import {ids,totalMs,type Task} from './bank.ts'
import {adminStorageKey, emptyStudy, ongoing, readStudy, startSession, storageKey, updateSession, type Study} from './study.ts'

function load(key:string){
  try { return readStudy(key) } catch { return null }
}
function App(){
  const access=useReportAccess()
  const [admin,setAdmin]=useState(()=>{
    try {return sessionStorage.getItem(adminStorageKey)==='active'} catch {return false}
  })
  const [tab,view]=useState<Tab>('home')
  function toggle() {
    if(admin)sessionStorage.removeItem(adminStorageKey)
    else sessionStorage.setItem(adminStorageKey,'active')
    setAdmin(!admin)
    window.scrollTo(0,0)
  }
  return <ReportAccess.Provider value={access}>
    <Workspace key={admin?'admin':'user'} admin={admin} toggle={toggle} tab={tab} view={view}/>
  </ReportAccess.Provider>
}
function Workspace({admin,toggle,tab,view}:{admin:boolean;toggle:()=>void;tab:Tab;view:(t:Tab)=>void}){
  const key=admin?adminStorageKey:storageKey
  const [study,setStudy]=useState(()=>load(key))
  const reports=useReports(useContext(ReportAccess),study,save)
  const [practice,setPractice]=useState<{goal:number;guest:boolean;index:number}>()
  const [returnIndex,setReturnIndex]=useState<number>()
  const [guests,showGuests]=useState(false)
  const noticeKey=key+'.signInShown'
  const [panel,open]=useState<'rewards'|'unlock'|'wallet'|undefined>(()=>{
    if(admin||!study||ongoing(study)||study.account?.ticket)return
    const today=dateKey(Date.now())
    if(!accountOf(study).days.includes(today)&&sessionStorage.getItem(noticeKey)!==today)return 'rewards'
  })
  const [error,fail]=useState('')
  const [testing,test]=useState(false)
  const [draft,setDraft]=useState<FocusDraft>()
  const [preview,tryTask]=useState<Task>()
  const [homeKey,resetHome]=useState(0)
  const [backup,setBackup]=useState<{study:Study;tried:Task[];draft?:FocusDraft;tab:Tab}>()
  useEffect(()=>{
    if(!backup)return
    const timer=window.setTimeout(()=>setBackup(undefined),10000)
    return ()=>window.clearTimeout(timer)
  },[backup])
  const practiceKey=key+'.tried'
  const [tried,setTried]=useState(()=>{
    if(!study)return []
    const list=sessionStorage.getItem(practiceKey)?.split(',')??[]
    return ids.filter(id=>list.includes(id))
  })
  function practiced(id:Task) {
    if(tried.includes(id))return
    const list=[...tried,id]
    setTried(list)
    sessionStorage.setItem(practiceKey,list.join(','))
  }
  function go(t:Tab) {
    setPractice(undefined)
    setReturnIndex(undefined)
    showGuests(false)
    setBackup(undefined)
    test(false)
    tryTask(undefined)
    view(t)
    window.scrollTo(0,0)
  }
  useEffect(()=>{
    function changed(e:StorageEvent){
      if(e.key===key)fail('记录已在另一个窗口发生更改。请只保留一个评估窗口，完成后刷新此处。')
    }
    window.addEventListener('storage',changed)
    return ()=>window.removeEventListener('storage',changed)
  },[key])
  if(!study||error) return <main className="wrap centered empty">
    <h1>本机记录暂不可用</h1>
    <p>{error || '无法读取记录。请确认浏览器允许本地存储，再重新打开网页。'}</p>
    {study&&<Export study={study}/>}
    {admin&&<button className="secondary" onClick={toggle}>退出管理模式</button>}
    <button className="secondary" onClick={()=>window.location.reload()}>刷新</button>
  </main>
  const current=ongoing(study)
  const canClear=admin&&!!(study.simulation||study.series.length||study.guests?.length||study.account||study.logs.length||study.plan||tried.length||draft)
  function clearAdmin(){
    if(!canClear||!study)return
    reports.cancel()
    try{
      sessionStorage.removeItem(practiceKey)
      localStorage.removeItem(adminStorageKey)
    }catch{
      fail('未能清除管理员数据，请检查浏览器的存储权限后刷新。')
      return
    }
    go('home')
    setBackup({study,tried,draft,tab})
    setStudy(emptyStudy())
    setTried([])
    setDraft(undefined)
    // Reset the survey's local answers even when already on the home tab.
    resetHome(n=>n+1)
  }
  function undoClear(){
    if(!admin||!backup)return
    try{
      if(backup.study.simulation||backup.study.series.length||backup.study.guests?.length||backup.study.account||backup.study.logs.length||backup.study.plan)
        localStorage.setItem(adminStorageKey,JSON.stringify(backup.study))
      if(backup.tried.length)sessionStorage.setItem(practiceKey,backup.tried.join(','))
    }catch{
      setStudy(backup.study)
      fail('未能恢复管理员数据，请先导出记录。')
      return
    }
    setStudy(backup.study)
    setTried(backup.tried)
    setDraft(backup.draft)
    resetHome(n=>n+1)
    go(backup.tab)
  }
  function save(s:Study) {
    setBackup(undefined)
    setStudy(s)
    try {localStorage.setItem(key,JSON.stringify(s))}
    catch {fail('浏览器未能保存这次记录。请先导出记录，再检查浏览器的存储设置。')}
  }
  if(preview) return <Assessment preview={preview} practiced={practiced} session={startSession('A',0,[],'',false)} save={()=>{}} exit={()=>go('home')}/>
  if(testing && current) return <Assessment session={current} practiced={practiced} save={s=>{
    save(updateSession(study,s))
    if (s.completed) {
      sessionStorage.removeItem(practiceKey)
      setTried([])
      go('report')
      showGuests(s.ticket?.person==='guest')
    }
  }} exit={()=>go('home')}/>
  const account=accountOf(study)
  const unlock=!current&&!account.ticket&&<UnlockButton account={account} open={()=>open('unlock')}/>
  function startUnlocked(){
    open(undefined)
    resetHome(n=>n+1)
    setDraft(undefined)
    go('home')
  }
  return <>
    <TopBar tab={tab} go={go} admin={admin} clearAdmin={canClear?clearAdmin:undefined}
      wallet={admin?<button className="secondary admin-funds" aria-label="模拟钱包" title="模拟充值与消费"
        aria-haspopup="dialog" onClick={()=>open('wallet')}><Wallet/><span>模拟钱包</span></button>:
        <WalletButton account={account} open={()=>open('rewards')}/>}/>
    {panel==='rewards'&&<CheckIn study={study} save={save} close={()=>{
      sessionStorage.setItem(noticeKey,dateKey(Date.now()))
      open(undefined)
    }}/>}
    {(panel==='unlock'||panel==='wallet')&&<Checkout study={study} save={save} admin={admin} wallet={panel==='wallet'}
      close={()=>open(undefined)} start={startUnlocked}/>}
    {tab==='home'?<Home key={homeKey} study={study} go={go} admin={admin} tried={tried} draft={draft}
      rewards={!admin&&<CheckIn inline study={study} save={save} close={()=>open('rewards')}/>}
      unlock={unlock} notice={backup?<ResetNotice undo={undoClear} close={()=>setBackup(undefined)}/>:undefined}
      setDraft={next=>{setBackup(undefined);setDraft(next)}} resume={()=>{
      if(current&&!current.deadline)save(updateSession(study,{...current,deadline:Date.now()+totalMs,restUntil:undefined}))
      test(true)
    }} tryTask={id=>{setBackup(undefined);tryTask(id);window.scrollTo(0,0)}}
      begin={s=>{setDraft(undefined);save(beginAssessment(study,s));test(true);window.scrollTo(0,0)}}/>:
      tab==='report'?<Report key={guests?'guests':'owner'} study={study} reports={reports} go={go} admin={admin}
        initialIndex={returnIndex} train={(goal,index)=>{go('train');setPractice({goal,index,guest:guests})}}
        unlock={unlock} guest={guests} switchGuest={guest=>{setReturnIndex(undefined);showGuests(guest)}}/>:
        <Training key={practice?'practice':'training'} study={study} save={save}
          home={()=>{go(practice?'report':'home');showGuests(!!practice?.guest);setReturnIndex(practice?.index)}} admin={admin} practice={practice}/>}
    <Footer admin={admin} toggle={toggle}/>
  </>
}

createRoot(document.getElementById('app')!).render(<App/>)
