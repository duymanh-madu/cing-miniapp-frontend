import {createExistingFinancialAuth} from '@/infra/payment/financialExistingAuth.mjs';
import {PAYOS_FRONTEND_RELEASE} from '@/infra/payment/payosClient.js';
import useAuthStore from '@/stores/auth/authStore';
import {useEffect,useRef,useState} from 'react';

let authEpoch=0;
if(PAYOS_FRONTEND_RELEASE) useAuthStore.subscribe((next,prev)=>{
  if(next.profile!==prev.profile || next.authenticated!==prev.authenticated ||
     next.accessToken!==prev.accessToken) authEpoch++;
});
let client;
export default function PayosAccess({active,legacyBusy}){
  const id=useAuthStore(s=>s.authenticated&&s.accessToken?s.profile?.id:null);
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  const live=useRef(false);
  useEffect(()=>{live.current=true;return()=>{live.current=false}},[]);
  useEffect(()=>{setFailed(false)},[id]);
  if(!PAYOS_FRONTEND_RELEASE||active||!id||window.parent===window)return null;
  async function open(){
    if(busy||legacyBusy||id!==useAuthStore.getState().profile?.id)return;
    const before=authEpoch;
    setBusy(true);setFailed(false);
    try{
      client??=createExistingFinancialAuth({enabled:true,win:window,auth:useAuthStore,currentEpoch:()=>authEpoch});
      await client.open('login');
    }catch{
      if(live.current&&authEpoch===before)setFailed(true);
    }finally{if(live.current)setBusy(false)}
  }
  return <section className="cing-wallet-topup" aria-label="Xác thực nạp tiền">
    <button type="button" disabled={busy||legacyBusy} onClick={open}>{busy?'Đang xác thực…':'Xác thực với Zalo để nạp qua ngân hàng'}</button>
    {failed&&<p role="alert">Chưa xác thực được với Zalo. Vui lòng thử lại.</p>}
  </section>;
}
