// Diagnostic only. No payment method, recipient, payOS request or customer data.
function frame(win){
  if(!win.isSecureContext || win.parent===win || win.parent!==win.top ||
     win.location.origin!=='https://cinghutangkinhbac.vercel.app' ||
     win.document.visibilityState!=='visible')return false
  const a=win.location.ancestorOrigins
  try{
    return (a?.length?a.length===1&&a[0]==='https://h5.zdn.vn':
      new URL(win.document.referrer).origin==='https://h5.zdn.vn')
  }catch{return false}
}
const safeError=e=>{
  const code=e?.code
  if(Number.isSafeInteger(code)&&Math.abs(code)<=999999)return String(code)
  if(typeof code==='string'&&/^-?\d{1,6}$/.test(code))return code
  return 'UNKNOWN'
}
let used=false
export async function arm(win,pin,hash,expires,load){
  if(used||!frame(win)||!/^\d{8}$/.test(pin)||Date.now()>=expires)throw Error('HOLD')
  const digest=await win.crypto.subtle.digest('SHA-256',new TextEncoder().encode(pin))
  if(Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')!==hash)throw Error('HOLD')
  const sdk=await load()
  if(typeof sdk?.Payment?.openCheckoutPopup!=='function')throw Error('NO_EXPORT')
  return function launch(event){
    if(used||event?.isTrusted!==true||!frame(win)||Date.now()>=expires)return Promise.resolve('HOLD')
    used=true
    let response
    try{
      response=sdk.Payment.openCheckoutPopup({
        amount:10000,
        orderDescription:'KIEM TRA - KHONG THANH TOAN',
        qrContent:'INVALID_QR_NO_RECIPIENT'
      })
    }catch(e){return Promise.resolve('SYNC '+safeError(e))}
    if(!response||typeof response.then!=='function')return Promise.resolve('NO_PROMISE')
    let timer
    return Promise.race([
      Promise.resolve(response).then(r=>r?.status==='close'?'CLOSE':r?.status==='pay'?'PAY_STOP':'UNKNOWN_RESULT',
        e=>'REJECT '+safeError(e)),
      new Promise(resolve=>{timer=setTimeout(()=>resolve('TIMEOUT'),30000)})
    ]).finally(()=>clearTimeout(timer))
  }
}
