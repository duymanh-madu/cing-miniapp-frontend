import {readIntent,ensureIntent,withIntentLock} from './payosClient.js';
const fail=code=>{throw Error(code);};
export function checkoutRail(method){if(method==='payos')return {method:'payos',provider:'payos'};if(method==='cing_wallet')return {method:'cing_wallet',provider:'cing_wallet'};if(method==='momo')return {method:'momo',provider:'zalo_checkout'};fail('PAYOS_CLIENT_RAIL');}
export async function startPayosOrder({api,storage,locks,owner,body,makeUuid,now,enabled=false,checkOwner,legacyPending}){
 if(enabled!==true)fail('PAYOS_RELEASE_BLOCKED');
 if(!body||body.payment_method!=='payos'||body.payment_provider!=='payos'||'checkout_request_id' in body||typeof checkOwner!=='function'||typeof legacyPending!=='function')fail('PAYOS_CLIENT_INPUT');
 return withIntentLock(locks,owner,'order',async()=>{
  if(!checkOwner()||legacyPending())fail('PAYOS_CLIENT_SCOPE_OR_LEGACY_PENDING');
  if(readIntent(storage,owner,'order'))fail('PAYOS_CLIENT_ACTIVE_REQUEST');
  const intent=ensureIntent(storage,{owner,purpose:'order',amount:null,makeUuid,now});
  if(!checkOwner()||legacyPending())fail('PAYOS_CLIENT_SCOPE_OR_LEGACY_PENDING');
  await api.post('/checkout/create',{...body,checkout_request_id:intent.requestId});
  return intent;
 });
}
export function legacyWakeMatches(event,transaction,owner){return !!(owner&&transaction&&event?.user_id===owner&&event?.transaction===transaction);}
export function legacyResponseMatches(order,transaction,owner){
 if(!order||!transaction||!owner||order.user_id!==owner||!['paid','success','completed','confirmed'].includes(String(order.payment_status||order.status||order.order_status||'').toLowerCase()))return false;
 const actual=order.transaction_code??order.transaction??order.payment_transaction_code;
 return actual===transaction&&!!(order.order_code||order.code||order.id);
}
