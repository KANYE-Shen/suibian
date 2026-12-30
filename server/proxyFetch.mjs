import http from 'node:http'
import https from 'node:https'
import tls from 'node:tls'

export function isLoopbackProxy(proxyUrl) {
  try {
    const url = new URL(proxyUrl)
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  } catch {
    return false
  }
}

export function validateProxy(proxyUrl, allowRemote = false) {
  let proxy
  try {
    proxy = new URL(proxyUrl)
  } catch {}
  if (!proxy || proxy.protocol !== 'http:' || proxy.username || proxy.password ||
      proxy.pathname !== '/' || proxy.search || proxy.hash || (!allowRemote && !isLoopbackProxy(proxy))) {
    throw Object.assign(new Error('PROXY_INVALID'), { code: 'PROXY_INVALID' })
  }
  return proxy
}

export function proxyFetch(targetUrl, init = {}, proxyUrl, allowRemote = process.env.ALLOW_NON_LOOPBACK_PROXY === 'true') {
  return new Promise((resolve, reject) => {
    const signal = init.signal
    let connectReq, socket, tlsSocket, upstreamReq
    let finished = false
    function finish(code, response) {
      if (finished) return
      finished = true
      signal?.removeEventListener('abort', abort)
      upstreamReq?.destroy()
      tlsSocket?.destroy()
      socket?.destroy()
      connectReq?.destroy()
      if (code) reject(Object.assign(new Error(code), { code }))
      else resolve(response)
    }
    const abort = () => finish(signal.reason?.name === 'TimeoutError' ? 'PROXY_TIMEOUT' : 'ABORT_ERR')
    const failed = () => finish('PROXY_CONNECT_FAILED')
    const proxy = validateProxy(proxyUrl, allowRemote)
    if (signal?.aborted) return abort()
    signal?.addEventListener('abort', abort, { once: true })
    try {
      const target = new URL(targetUrl)
      const secure = target.protocol === 'https:'
      if ((!secure && target.protocol !== 'http:') || target.username || target.password) return failed()
      const port = target.port || (secure ? 443 : 80)
      const authority = `${target.hostname}:${port}`
      // 只解析代理地址。目标域名原样交给代理，后续请求复用同一个套接字。
      connectReq = http.request(proxy, {
        method: 'CONNECT', path: authority, headers: { Host: authority }, agent: false,
      })
      connectReq.on('error', failed)
      connectReq.once('connect', (response, tunnel, head) => {
        if (finished) return tunnel.destroy()
        socket = tunnel
        socket.on('error', failed)
        if (response.statusCode !== 200) return failed()
        try {
          if (head.length) socket.unshift(head)
          if (secure) {
            tlsSocket = tls.connect({ socket, servername: target.hostname, ALPNProtocols: ['http/1.1'] })
            tlsSocket.on('error', () => finish('UPSTREAM_TLS_ERROR'))
          }
          const transport = secure ? https : http
          upstreamReq = transport.request(target, {
            method: init.method, headers: Object.fromEntries(new Headers(init.headers)),
            createConnection: () => tlsSocket ?? socket,
          }, res => {
            const chunks = []
            res.on('data', chunk => chunks.push(chunk))
            res.on('error', failed)
            res.on('aborted', failed)
            res.once('end', () => {
              try {
                const empty = init.method === 'HEAD' || [204, 205, 304].includes(res.statusCode)
                finish(null, new Response(empty ? null : Buffer.concat(chunks), {
                  status: res.statusCode, statusText: res.statusMessage, headers: res.headers,
                }))
              } catch { failed() }
            })
          })
          upstreamReq.on('error', failed)
          upstreamReq.end(init.body)
        } catch { failed() }
      })
      connectReq.end()
    } catch { failed() }
  })
}
