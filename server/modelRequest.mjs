import {request as httpsRequest} from 'node:https'

// A reset during the TLS handshake is common on the temporary classroom network.
// Credentials and the body only go onto the first authenticated connection.
// Once transmission begins there is no retry, even if the connection closes.
export function modelRequest(url,{method,headers,body,signal},open=httpsRequest){
  return new Promise((resolve,reject)=>{
    const connect=attempt=>{
      if(signal?.aborted)return reject(signal.reason)
      const req=open(url,{method,agent:false,signal,family:attempt===1?4:0})
      let sent=false
      const timer=setTimeout(()=>req.destroy(Object.assign(new Error('TLS timeout'),{code:'ETIMEDOUT'})),4000)
      req.once('error',error=>{
        clearTimeout(timer)
        if(!sent&&!signal?.aborted&&attempt<3&&['ECONNRESET','ETIMEDOUT','EAI_AGAIN','ENETUNREACH'].includes(error.code)){
          return connect(attempt+1)
        }
        reject(error)
      })
      req.once('socket',socket=>{
        socket.once('secureConnect',()=>{
          clearTimeout(timer)
          if(req.destroyed||signal?.aborted)return
          if(!socket.authorized)return req.destroy(new Error('TLS authentication failed'))
          sent=true
          for(const [key,value] of Object.entries(headers))req.setHeader(key,value)
          req.setHeader('Content-Length',Buffer.byteLength(body))
          req.end(body)
        })
      })
      req.once('response',res=>resolve(new Response(res,{status:res.statusCode})))
    }
    connect(1)
  })
}
