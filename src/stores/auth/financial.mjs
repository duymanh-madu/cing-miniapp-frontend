import {financialTransport} from '../../infra/payment/financialTransport.mjs'
// Memory only. Never use the ordinary Axios interceptor or cached identity.
export function financialClient(enabled=false, transport=financialTransport) {
  const listeners=new Set()
  function publish(){for(const notify of listeners) notify()}
  let epoch=0, pair=null, tail=Promise.resolve()
  async function post(action,token,eventProof) {
    const response=await transport('/api/auth/financial/'+action,{
      method:'POST',redirect:'error',credentials:'omit',cache:'no-store',
      headers:{'Content-Type':'application/json',...(eventProof?{'X-Financial-Event':eventProof}:{})},body:JSON.stringify({token})
    })
    if(action==='logout' && response.status===401) return {success:false}
    if(!response.ok) throw Error('FINANCIAL_HOLD')
    return response.json()
  }
  function enqueue(work) {
    const result=tail.then(work,work)
    tail=result.catch(()=>{})
    return result
  }
  const pending=new Set()
  async function reconnect(){
    return enqueue(async()=>{
      for(const refresh of pending) await revoke(refresh)
    })
  }
  if(enabled && globalThis.addEventListener){
    globalThis.addEventListener('online',()=>void reconnect().catch(()=>{}))
    globalThis.addEventListener('offline',()=>void clear().catch(()=>{}))
  }
  async function revoke(refresh){
    pending.add(refresh)
    const result=await conditionalLogout(refresh)
    pending.delete(refresh)
    return result
  }
  async function conditionalLogout(refresh){
    // A lost response may hide a commit. Only retry this conditional revoke.
    try{return await post('logout',refresh)}
    catch{return post('logout',refresh)}
  }
  function clear() {
    epoch++
    const old=pair
    pair=null
    publish()
    return enqueue(()=>old && revoke(old.refresh))
  }
  function exchange(action,token,customerId,eventProof) {
    if(!enabled || !['login','recover','refresh'].includes(action)) throw Error('FINANCIAL_HOLD')
    if(action!=='refresh'&&(typeof eventProof!=='string'||!/^[\x21-\x7e]{16,4096}$/.test(eventProof)||eventProof.includes(',')||eventProof===token)) throw Error('FINANCIAL_HOLD')
    if(action==='refresh'&&eventProof!==undefined)throw Error('FINANCIAL_HOLD')
    const version=epoch
    return enqueue(async()=>{
      if(version!==epoch || !customerId) throw Error('FINANCIAL_HOLD')
      const old=pair
      pair=null
      publish()
      if(action==='refresh'){
        if(old?.customerId!==customerId) throw Error('FINANCIAL_HOLD')
        token=old.refresh
      }else if(old) await revoke(old.refresh)
      const next=await post(action,token,eventProof)
      if(version!==epoch || next.customerId!==customerId){
        await revoke(next.refresh)
        throw Error('FINANCIAL_HOLD')
      }
      pair=next
      publish()
    })
  }
  function headers(customerId) {
    if(!enabled || !pair || pair.customerId!==customerId) throw Error('FINANCIAL_HOLD')
    return {Authorization:'Bearer '+pair.access}
  }
  function snapshot(owner){
    return enabled && owner && pair?.customerId===owner ? pair : null
  }
  function scoped(owner,currentOwner,order){
    const session=snapshot(owner)
    function guard(){
      if(!session || session!==snapshot(owner) || currentOwner()!==owner ||
         !Number.isSafeInteger(session.generation) || !/^fa_[a-f0-9]{64}$/.test(session.access))
        throw Error('FINANCIAL_HOLD')
    }
    guard()
    async function send(method,path,body){
      guard()
      const response=await transport('/api'+path,{
        method,redirect:'error',credentials:'omit',cache:'no-store',
        headers:{...headers(owner),'Content-Type':'application/json'},
        body:body && JSON.stringify(body)
      })
      guard()
      if(!response.ok) throw Error('FINANCIAL_HOLD')
      const data=await response.json()
      guard()
      return {data}
    }
    const root=order?'/checkout/payos/':'/wallet/topup/payos/'
    return {
      get(path,{params}){
        if(path!==root+'status') throw Error('FINANCIAL_HOLD')
        return send('GET',path+'?request_id='+encodeURIComponent(params.request_id))
      },
      post(path,body){
        if(order){
          if(path!=='/checkout/create'||body?.payment_method!=='payos'||body.payment_provider!=='payos')
            throw Error('FINANCIAL_HOLD')
          return send('POST',root+'session',body)
        }
        if(path!==root+'session') throw Error('FINANCIAL_HOLD')
        return send('POST',path,body)
      }
    }
  }
  const wallet=(owner,currentOwner)=>scoped(owner,currentOwner,false)
  const order=(owner,currentOwner)=>scoped(owner,currentOwner,true)
  return {exchange,clear,reconnect,headers,wallet,order,version:owner=>snapshot(owner)?.generation??null,
    subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn)}}
}
export const financial=financialClient(false)
