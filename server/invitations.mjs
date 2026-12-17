import {generateKeyPairSync,createPrivateKey,createPublicKey,sign} from 'node:crypto'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {demoUrl} from '../src/invitation.ts'

// This key signs the class invitation only. No OpenAI credential is used by the sharing process.
export const userFolder=join(process.env.LOCALAPPDATA||homedir(),'.suibian')
export const invitationLifetime=48*60*60*1000
const ownerFile=join(userFolder,'invite-signing.pem')
const publicFile=new URL('../src/invite-public.json',import.meta.url)
export async function ownerKey(){
  const key=createPrivateKey(await readFile(ownerFile))
  const pub=createPublicKey(key).export({format:'jwk'})
  const expected=JSON.parse(await readFile(publicFile,'utf8'))
  if(pub.x!==expected.x||pub.y!==expected.y)throw Error('这台电脑的签名与当前网页不匹配。请在发布网页的电脑上启动。')
  return key
}

export function issueInvitation(key,origin,expires){
  const match=/^https:\/\/([a-z0-9][a-z0-9-]{0,61}[a-z0-9])\.trycloudflare\.com$/.exec(origin)
  if(!match)throw Error('内测地址无效。')
  const prefix=demoUrl+'#invite=v1.'+match[1]+'.'+expires
  const proof=sign('sha256',Buffer.from(prefix),{key,dsaEncoding:'ieee-p1363'}).toString('base64url')
  return {url:prefix+'.'+proof,proof,expires}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  await mkdir(userFolder,{mode:0o700,recursive:true})
  let key
  try{key=createPrivateKey(await readFile(ownerFile))}
  catch(e){
    if(e.code!=='ENOENT')throw e
    key=generateKeyPairSync('ec',{namedCurve:'prime256v1'}).privateKey
    await writeFile(ownerFile,key.export({format:'pem',type:'pkcs8'}),{mode:0o600,flag:'wx'})
  }
  const pub=createPublicKey(key).export({format:'jwk'})
  await writeFile(publicFile,JSON.stringify(pub,null,2)+'\n')
  console.log('已准备内测验签公钥。请构建网页，签名私钥只保留在当前用户目录。')
}
