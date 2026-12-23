import {sendPayosPopupIntent} from '@/infra/payment/payosPopupIntent.mjs';
import {ZALO_SHELL_ORIGIN} from '@/infra/payment/payosShellWake.js';
import {subscribePayosShellWake} from '@/infra/payment/payosShellWake.js';
import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {financial} from '@/stores/auth/financial.mjs';
import useAuthStore from '@/stores/auth/authStore';

import {PAYOS_FRONTEND_RELEASE as PAYOS_BASE_RELEASE,readIntent,startWallet,fetchStatus,acknowledgeWallet} from '@/infra/payment/payosClient.js';

const PAYOS_FRONTEND_RELEASE = PAYOS_BASE_RELEASE;
const WALLET_INTAKE = false;
const WALLET_PRESENTATION = false;

const labels={LINK_NOT_STARTED:'Chưa xác nhận được phiên thanh toán.',LINK_OUTCOME_UNKNOWN:'Chưa xác định được kết quả tạo link.',AWAITING_PAYMENT:'Đang chờ thanh toán.',WALLET_CREDITED:'Đã cộng tiền vào Cing Wallet.',EXPIRED_UNCONFIRMED:'Link đã hết hạn. Nếu đã chuyển tiền, không nạp lại.',REVIEW_REQUIRED:'Giao dịch cần đối soát. Không nạp lại.',PAYMENT_PAUSED:'Phương thức đang tạm ngừng.'};
const profileOwner=s=>s.authenticated?s.profile?.id||'':'';
export function usePayosWallet({legacyBusy,refreshOverview}){
 const id=useAuthStore(profileOwner);
 const generation=useSyncExternalStore(financial.subscribe,()=>financial.version(id));
 const owner=generation===null?'':id;
 const ownerNow=()=>profileOwner(useAuthStore.getState())===owner&&financial.version(owner)===generation?owner:'';
 const scopedApi=()=>financial.wallet(owner,ownerNow);
 const [view,setView]=useState(null), [busy,setBusy]=useState(false);const inFlight=useRef(false);const live=useRef(true);const last=useRef(null);
 const current=view?.owner===owner&&view.generation===generation?view:null;
 useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
 function update(v){if(live.current&&ownerNow()===owner)setView({...v,owner,generation});}
 async function read(){
  if(!owner||inFlight.current)return;inFlight.current=true;
  try{const intent=readIntent(window.localStorage,owner,'wallet_topup');if(!intent){last.current=null;update({intent:null,status:null});return;}
   update({intent,status:null,checking:true});
   try{const prior=last.current?.owner===owner&&last.current?.requestId===intent.requestId?last.current.status:null;const status=await fetchStatus(scopedApi(),intent,prior);if(ownerNow()===owner)last.current={owner,requestId:intent.requestId,status};update({intent,status});if(status.state==='WALLET_CREDITED'&&live.current&&ownerNow()===owner){try{await refreshOverview?.({silent:true,force:true});}catch{}}}
   catch{update({intent,status:null,error:'Chưa thể kiểm tra giao dịch. Không nạp lại.'});}
  }catch{update({blocked:true,error:'Không thể đọc phiên nạp đã lưu. Vui lòng liên hệ hỗ trợ.'});}finally{inFlight.current=false;}
 }
 useEffect(()=>{if(!owner||!PAYOS_FRONTEND_RELEASE)return;const run=()=>{if(document.visibilityState==='visible')void read();};void read();const t=setInterval(run,5000);window.addEventListener('focus',run);document.addEventListener('visibilitychange',run);const stopShell=subscribePayosShellWake({win:window,doc:document,onWake:run,enabled:PAYOS_FRONTEND_RELEASE});return()=>{stopShell();clearInterval(t);window.removeEventListener('focus',run);document.removeEventListener('visibilitychange',run);};},[owner,generation]);
 async function start(amount){if(!PAYOS_FRONTEND_RELEASE||!owner||legacyBusy||inFlight.current||busy||(!WALLET_INTAKE||!WALLET_PRESENTATION||window.parent===window))return;setBusy(true);
  try{await startWallet({api:scopedApi(),storage:window.localStorage,locks:navigator.locks,owner,amount,makeUuid:()=>crypto.randomUUID(),enabled:PAYOS_FRONTEND_RELEASE,checkOwner:()=>ownerNow()===owner});}
  catch{update({error:'Chưa thể xác nhận yêu cầu nạp. Kiểm tra giao dịch trước khi thử lại.'});}
  finally{await read();if(live.current)setBusy(false);}
 }
 async function done(){if(!current?.intent||busy)return;setBusy(true);try{await acknowledgeWallet({api:scopedApi(),storage:window.localStorage,locks:navigator.locks,owner,requestId:current.intent.requestId,checkOwner:()=>ownerNow()===owner});await read();}catch{update({...current,status:null,error:'Chưa thể xác nhận kết quả.'});}finally{if(live.current)setBusy(false);}}
 function present(){
   const intent=current?.intent;
   if(!WALLET_PRESENTATION||busy||legacyBusy||!intent||ownerNow()!==owner||
      current.status?.state!=='AWAITING_PAYMENT'||current.status.expiredAt*1000<=Date.now())return;
   sendPayosPopupIntent({enabled:true,win:window,shellOrigin:ZALO_SHELL_ORIGIN,
     input:{requestId:intent.requestId,purpose:'wallet_topup'},
     readOwnedPending:()=>ownerNow()===owner?readIntent(window.localStorage,owner,'wallet_topup'):null});
 }
 return {present,visible:PAYOS_FRONTEND_RELEASE&&!!owner,blocked:PAYOS_FRONTEND_RELEASE&&!!owner&&(!current||!!current.intent||!!current.blocked||busy),view:current,busy,start,done,read};
}
export default function PayosWalletSection({controller,amount,legacyBusy}){
 if(!controller.visible)return null;const {view,busy,start,done,read,present}=controller;
 const status=view?.status;
 return <section className="cing-wallet-topup" aria-label="Nạp qua ngân hàng">
  <h2>Nạp qua ứng dụng ngân hàng</h2>
  {(!WALLET_INTAKE)&&<p>Phương thức đang chờ nghiệm thu.</p>}
  {view?.intent?<><p role="status">{labels[status?.state]||'Đang kiểm tra yêu cầu nạp. Không nạp lại.'}</p><p>{new Intl.NumberFormat('vi-VN').format(view.intent.amount)}đ</p>
  {status?.state==='AWAITING_PAYMENT'&&<button type="button" disabled={busy||legacyBusy||!WALLET_PRESENTATION} onClick={present}>Mở thanh toán trong Zalo</button>}
  <button type="button" disabled={busy} onClick={read}>Kiểm tra trạng thái</button>
  {status?.state==='WALLET_CREDITED'&&<button type="button" disabled={busy} onClick={done}>Hoàn tất</button>}</>:<button type="button" disabled={busy||legacyBusy||controller.blocked||!WALLET_INTAKE||!WALLET_PRESENTATION||window.parent===window||!Number.isSafeInteger(amount)||amount<=0} onClick={()=>start(amount)}>Nạp qua ngân hàng</button>}
  {view?.error&&<p role="alert">{view.error}</p>}
 </section>;
}
