// Customer presentation only. The server remains the financial authority.
export const PAYOS_FRONTEND_RELEASE = false;
const uuid = x => typeof x === 'string' && x.length===36 && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const positive = x => Number.isSafeInteger(x) && x>0;
const purposeOk = x => ['order','wallet_topup'].includes(x);
const ownerOk = x => typeof x==='string' && x.length>0 && x.length<=128 && x===x.trim();
const states = new Set(['LINK_NOT_STARTED','LINK_OUTCOME_UNKNOWN','AWAITING_PAYMENT','PAYMENT_ACCEPTED','ORDER_CREATED_PENDING_POS','WALLET_CREDITED','EXPIRED_UNCONFIRMED','REVIEW_REQUIRED','PAYMENT_PAUSED']);
const fail = code => {throw new Error(code);};
export function safePayosUrl(url) {
 if(typeof url!=='string')return false;
 const m=/^https:\/\/pay\.payos\.vn\/web\/[A-Za-z0-9_-]{1,128}$/.exec(url);
 return !!m && m[0]===url;
}
function key(owner,purpose){if(!ownerOk(owner)||!purposeOk(purpose))fail('PAYOS_CLIENT_SCOPE');return `cing_payos_v1:${encodeURIComponent(owner)}:${purpose}`;}
function validateIntent(v,owner,purpose){
 if(!v||v.owner!==owner||v.purpose!==purpose||!uuid(v.requestId)||!positive(v.createdAt)|| (purpose==='wallet_topup'?!positive(v.amount):v.amount!==null))fail('PAYOS_CLIENT_INTENT_CORRUPT');
 return {owner,purpose,requestId:v.requestId,createdAt:v.createdAt,amount:v.amount};
}
export function readIntent(storage,owner,purpose){const raw=storage.getItem(key(owner,purpose));if(raw===null)return null;try{return validateIntent(JSON.parse(raw),owner,purpose);}catch{fail('PAYOS_CLIENT_INTENT_CORRUPT');}}
// Caller must hold a cross-tab lock. Never issue a POST before durable readback.
export function ensureIntent(storage,{owner,purpose,amount=null,makeUuid,now=Date.now}){
 const previous=readIntent(storage,owner,purpose);
 if(previous){if(previous.amount!==amount)fail('PAYOS_CLIENT_ACTIVE_REQUEST');return previous;}
 const v=validateIntent({owner,purpose,amount,requestId:makeUuid(),createdAt:now()},owner,purpose);
 storage.setItem(key(owner,purpose),JSON.stringify(v));
 const persisted=readIntent(storage,owner,purpose);if(!persisted||persisted.requestId!==v.requestId)fail('PAYOS_CLIENT_STORAGE_FAILED');return persisted;
}
export async function withIntentLock(locks,owner,purpose,fn){
 if(!locks||typeof locks.request!=='function')fail('PAYOS_CLIENT_LOCK_UNAVAILABLE');
 return locks.request(key(owner,purpose),{mode:'exclusive'},fn);
}
export function validateStatus(payload,intent,previous=null){
 const v=payload?.data;
 if(payload?.success!==true||!v||v.requestId!==intent.requestId||v.purpose!==intent.purpose||!states.has(v.state)||!positive(v.amount)||v.currency!=='VND'||!positive(v.expiredAt)||v.expiredAt>2147483647||typeof v.paymentId!=='string'||!(/^[1-9][0-9]{0,18}$/.test(v.paymentId))||!/^[0-9]+$/.test(v.paymentId)||typeof v.transactionCode!=='string'||!/^PAY-[0-9]+-[0-9A-F]{8}$/.test(v.transactionCode)||v.transactionCode.trim()!==v.transactionCode)fail('PAYOS_CLIENT_STATUS_CONTRACT');
 if(intent.purpose==='wallet_topup'&&(v.amount!==intent.amount||['PAYMENT_ACCEPTED','ORDER_CREATED_PENDING_POS'].includes(v.state)))fail('PAYOS_CLIENT_STATUS_CONFLICT');
 if(intent.purpose==='order'&&v.state==='WALLET_CREDITED')fail('PAYOS_CLIENT_STATUS_CONFLICT');
 if(v.paymentUrl!==null)fail('PAYOS_CLIENT_STATUS_CONTRACT');
 if(v.state==='WALLET_CREDITED'?(!Number.isSafeInteger(v.bonusAmount)||v.bonusAmount<0):v.bonusAmount!==null)fail('PAYOS_CLIENT_STATUS_CONTRACT');
 if(previous&&intent.purpose==='order'&&(
   (previous.state==='ORDER_CREATED_PENDING_POS'&&v.state!=='ORDER_CREATED_PENDING_POS')||
   (previous.state==='PAYMENT_ACCEPTED'&&!['PAYMENT_ACCEPTED','ORDER_CREATED_PENDING_POS'].includes(v.state))
 ))fail('PAYOS_CLIENT_STATUS_CONFLICT');
 if(previous&&(previous.purpose!==v.purpose||previous.requestId!==v.requestId||previous.expiredAt!==v.expiredAt||previous.paymentId!==v.paymentId||previous.transactionCode!==v.transactionCode||previous.amount!==v.amount||(previous.state==='WALLET_CREDITED'&&v.state!=='WALLET_CREDITED')))fail('PAYOS_CLIENT_STATUS_CONFLICT');
 return {requestId:v.requestId,purpose:v.purpose,paymentId:v.paymentId,transactionCode:v.transactionCode,amount:v.amount,currency:v.currency,expiredAt:v.expiredAt,state:v.state,paymentUrl:v.paymentUrl,bonusAmount:v.bonusAmount};
}
export async function fetchStatus(api,intent,previous=null){
 const path=intent.purpose==='wallet_topup'?'/wallet/topup/payos/status':'/checkout/payos/status';
 const response=await api.get(path,{params:{request_id:intent.requestId}});
 return validateStatus(response.data,intent,previous);
}
export async function startWallet({api,storage,locks,owner,amount,makeUuid,now,enabled=false,checkOwner}){
 if(enabled!==true)fail('PAYOS_RELEASE_BLOCKED');if(!positive(amount)||typeof checkOwner!=='function')fail('PAYOS_CLIENT_INPUT');
 return withIntentLock(locks,owner,'wallet_topup',async()=>{
  if(!checkOwner())fail('PAYOS_CLIENT_SCOPE');
  const existing=readIntent(storage,owner,'wallet_topup');
  if(existing)fail('PAYOS_CLIENT_ACTIVE_REQUEST');
  const intent=ensureIntent(storage,{owner,purpose:'wallet_topup',amount,makeUuid,now});
  if(!checkOwner())fail('PAYOS_CLIENT_SCOPE');
  // POST once. Even ambiguous failure keeps the intent. Status is separate.
  await api.post('/wallet/topup/payos/session',{amount,request_id:intent.requestId});
  return intent;
 });
}
export async function acknowledgeWallet({api,storage,locks,owner,requestId,checkOwner}){
 return withIntentLock(locks,owner,'wallet_topup',async()=>{
  if(!checkOwner())fail('PAYOS_CLIENT_SCOPE');const intent=readIntent(storage,owner,'wallet_topup');if(!intent||intent.requestId!==requestId)fail('PAYOS_CLIENT_ACTIVE_REQUEST');
  const status=await fetchStatus(api,intent);if(!checkOwner()||status.state!=='WALLET_CREDITED')fail('PAYOS_CLIENT_NOT_CREDITED');
  storage.removeItem(key(owner,'wallet_topup'));return status;
 });
}
export function payableUrl(status,now=Date.now()){
 return status?.state==='AWAITING_PAYMENT'&&positive(status.expiredAt)&&status.expiredAt*1000>now&&safePayosUrl(status.paymentUrl)?status.paymentUrl:null;
}
