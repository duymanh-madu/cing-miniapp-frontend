const waitFor = async task => {
  let t
  try {
    return await Promise.race([Promise.resolve().then(task),
      new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('TIMEOUT')),5000)})])
  } finally { clearTimeout(t) }
}
export async function checkZaloCompatibility(win, load){
  const output=[]
  const tag=(k,v)=>output.push(k+' '+v)
  if(win.parent===win || win.parent!==win.top || !win.isSecureContext ||
    win.location.origin!=='https://cinghutangkinhbac.vercel.app')return ['FRAME HOLD']
  const parents=win.location.ancestorOrigins
  let source='UNKNOWN'
  try {
    if(parents?.length)source=parents.length===1?parents[0]:'MULTIPLE'
    else if(win.document.referrer)source=new URL(win.document.referrer).origin
  }catch{return ['FRAME HOLD']}
  if(source!=='https://h5.zdn.vn')return [source==='UNKNOWN'?'FRAME UNKNOWN':'FRAME OTHER']
  tag('FRAME','OK')
  let sdk
  try { sdk=await waitFor(load) } catch {return [...output,'SDK LOAD_FAILED']}
  tag('POPUP',typeof sdk.Payment?.openCheckoutPopup==='function'?'EXPORTED':'ABSENT')
  for(const [name,action,valid] of [
    ['APP',()=>sdk.getAppInfo({}),v=>typeof v?.name==='string'&&v.name.trim().length>0],
    ['SYSTEM',()=>sdk.getSystemInfo(),v=>['android','ios'].includes(String(v?.platform).toLowerCase())&&!!v?.zaloVersion]
  ]){
    try {
      const r=await waitFor(action)
      tag(name,valid(r)?'OK':'UNKNOWN')
    } catch(e) {
      tag(name,e?.message==='TIMEOUT'?'TIMEOUT':Number.isSafeInteger(e?.code)?String(e.code):'UNAVAILABLE')
    }
  }
  return output
}
