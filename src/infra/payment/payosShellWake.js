// Trusted shell wake only; no payment success event and no navigation.
export const ZALO_SHELL_ORIGIN='https://h5.zdn.vn';
export function subscribePayosShellWake({win,doc,onWake,enabled=false,now=Date.now}){
 if(enabled!==true||!win||win.parent===win||typeof onWake!=='function')return ()=>{};
 let live=true,last=-Infinity;
 const handler=e=>{if(!live||e.source!==win.parent||e.origin!==ZALO_SHELL_ORIGIN||doc.visibilityState==='hidden')return;
  const d=e.data;if(!d||typeof d!=='object'||Array.isArray(d)||Object.keys(d).length!==1||d.type!=='CING_PAYOS_STATUS_WAKE_V1')return;
  const t=now();if(!Number.isFinite(t)||t-last<1000)return;last=t;onWake();};
 win.addEventListener('message',handler);return ()=>{live=false;win.removeEventListener('message',handler);};
}
