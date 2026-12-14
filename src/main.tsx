import {useEffect, useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Export, Footer, Home, TopBar, type Tab} from './ui.tsx'
import {Assessment} from './Assessment.tsx'
import {Report} from './Report.tsx'
import {Training} from './Training.tsx'
import {ongoing, readStudy, storageKey, updateSession, type Study} from './study.ts'

function load(){
  try { return readStudy() } catch { return null }
}
function App(){
  const [study,setStudy]=useState(load)
  const [error,fail]=useState('')
  const [tab,view]=useState<Tab>('home')
  const [testing,test]=useState(false)
  function go(t:Tab) {
    test(false)
    view(t)
    window.scrollTo(0,0)
  }
  useEffect(()=>{
    function changed(e:StorageEvent){
      if(e.key===storageKey)fail('记录已在另一个窗口发生更改。请只保留一个评估窗口，完成后刷新此处。')
    }
    window.addEventListener('storage',changed)
    return ()=>window.removeEventListener('storage',changed)
  },[])
  if(!study||error) return <main className="wrap centered empty">
    <h1>本机记录暂不可用</h1>
    <p>{error || '无法读取记录。请确认浏览器允许本地存储，再重新打开网页。'}</p>
    {study&&<Export study={study}/>}
    <button className="secondary" onClick={()=>window.location.reload()}>刷新</button>
  </main>
  const current=ongoing(study)
  function save(s:Study) {
    setStudy(s)
    try {localStorage.setItem(storageKey,JSON.stringify(s))}
    catch {fail('浏览器未能保存这次记录。请先导出记录，再检查浏览器的存储设置。')}
  }
  if(testing && current) return <Assessment session={current} save={s=>{
    save(updateSession(study,s))
    if (s.completed) go('report')
  }} exit={()=>go('home')}/>
  return <>
    <TopBar tab={tab} go={go}/>
    {tab==='home'?<Home study={study} go={go} resume={()=>test(true)}
      begin={s=>{save(updateSession(study,s));test(true);window.scrollTo(0,0)}}/>:
      tab==='report'?<Report study={study} go={go}/>:<Training study={study} save={save} home={()=>go('home')}/>}
    <Footer/>
  </>
}

createRoot(document.getElementById('app')!).render(<App/>)
