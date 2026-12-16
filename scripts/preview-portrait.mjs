// Preview the exact HTTP body offline. No credentials or provider requests.
import {mkdir,writeFile} from 'node:fs/promises'
import {buildModelRequest} from '../server/report.mjs'
import {coaching,trainingCard} from '../src/coaching.ts'
import people from '../src/personas.json' with {type:'json'}
import pair from '../docs/portrait-example.json' with {type:'json'}

const ids=process.argv.length>2?process.argv.slice(2):Object.keys(pair.reports)
for(const id of ids){
  const person=people.find(p=>p.id===id)
  if(!/^[a-z][a-z0-9-]*$/.test(id)||(!person&&id!=='anonymous')){
    throw Error('可用人物 '+[...people.map(p=>p.id),'anonymous'].join(' / '))
  }
  const input={...pair.input,extra:person?{simulationId:id}:null}
  const {analysis,body}=await buildModelRequest(input)
  const context=JSON.parse(body.input)
  const folder=new URL('../test-results/portrait-preview/'+id+'/',import.meta.url)
  await mkdir(folder,{recursive:true})
  const save=(file,data)=>writeFile(new URL(file+'.json',folder),JSON.stringify(data,null,2)+'\n')
  await save('01-browser',input)
  await save('02-model-input',context)
  await save('03-request',body)
  await save('04-local-analysis',analysis)
  const report=pair.reports[id]
  if(report){
    await save('05-saved-report',report)
    await save('06-display',trainingCard(coaching(analysis),1,null,report.portrait,analysis.example))
  }
  console.log(id,context.contextFit,context.finding.topic,context.training.name??'原目标',analysis.axes.map(a=>a.score).join('/'))
}
console.log('已输出到 test-results/portrait-preview。05、06 引用保存的样例，未重新请求 GPT。')
