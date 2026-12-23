// Candidate only; explicit user action, no financial authority, no automatic retry.
const exact=(x,k)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).sort().join(',')===k.slice().sort().join(',');
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
export function sendPayosPopupIntent({enabled=false,win,shellOrigin,input,readOwnedPending}={}){
 if(enabled!==true||!win||win.parent===win||typeof shellOrigin!=='string'||!/^https:\/\/[A-Za-z0-9.-]+$/.test(shellOrigin)||!exact(input,['requestId','purpose'])||!uuid(input.requestId)||!['order','wallet_topup'].includes(input.purpose)||typeof readOwnedPending!=='function')return false;
 const p=readOwnedPending();if(!p||p.requestId!==input.requestId||p.purpose!==input.purpose)return false;
 win.parent.postMessage({type:'MADU_PAYOS_POPUP_INTENT_V1',requestId:input.requestId,purpose:input.purpose},shellOrigin);return true;
}
