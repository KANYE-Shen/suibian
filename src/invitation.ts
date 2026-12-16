export const demoUrl='https://kanye-shen.github.io/suibian-demo/'
export const reportPath='/api/focus-report'
export type Invitation={origin:string;expires:number;proof:string}

// Only an invitation signed by the site owner can choose the destination for a report.
export async function verifyInvitation(token:string,publicKey:JsonWebKey,now=Date.now()):Promise<Invitation|null>{
  const parts=/^v1\.([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\.(\d{13})\.([A-Za-z0-9_-]{86})$/.exec(token)
  if(!parts)return null
  const [,host,until,proof]=parts
  const expires=Number(until)
  if(expires<=now)return null
  try{
    const key=await crypto.subtle.importKey('jwk',publicKey,{name:'ECDSA',namedCurve:'P-256'},false,['verify'])
    const signature=Uint8Array.from(atob(proof.replaceAll('-','+').replaceAll('_','/')),v=>v.charCodeAt(0))
    const data=new TextEncoder().encode(demoUrl+'#invite=v1.'+host+'.'+until)
    if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,signature,data))return null
    return {origin:'https://'+host+'.trycloudflare.com',expires,proof}
  }catch{return null}
}
