import { buildKdsUiSnapshot, sameBranch } from "./cingKdsUiDataAdapterV1.js";

const HOLD="KDS_OPS_RECOVERY_HOLD";
const authorityError=code=>/^KDS_OPS_(FORBIDDEN|UNAUTHORIZED|SOURCE_STALE|READ_DISABLED|POLICY_REQUIRED|RECOVERY_HOLD)$/.test(code||"");

export function adaptKdsOperationsSnapshotV1(data, branch) {
  if (!data?.success || !sameBranch(data.branch, branch) ||
      !Array.isArray(data.history) || !Array.isArray(data.alerts) || !Array.isArray(data.performance) ||
      !Number.isFinite(Date.parse(data.sampled_at))) throw new Error("KDS_SNAPSHOT_INVALID");
  const response = values => ({success:true,branch:data.branch,data:values});
  const snapshot = buildKdsUiSnapshot({branch,ordersResponse:response(data.preparation),
    servingResponse:response(data.serving),alertsResponse:response(data.alerts),performanceResponse:response(data.performance)});
  const cancellations=data.source_cancellations||[];
  if(!Array.isArray(cancellations)||cancellations.length>50||cancellations.some(row=>!row||typeof row.cup_id!=="string"||typeof row.item_name!=="string"||!["pending","preparing","prepared","served"].includes(row.prior_status)||!Number.isFinite(Date.parse(row.occurred_at))))throw new Error("KDS_CANCELLATIONS_INVALID");
  const enabled = data.capabilities?.transitions_enabled === true;
  const seen=new Set();
  const bills=(data.bills||[]).map(bill=>{
    if(!bill.order_id || !Array.isArray(bill.cups) || !bill.cups.length)throw new Error("KDS_BILL_INVALID");
    for(const cup of bill.cups){
      if(!cup.cup_id || seen.has(cup.cup_id) || !["pending","preparing","prepared","served"].includes(cup.status))throw new Error("KDS_BILL_INVALID");
      seen.add(cup.cup_id);
      const row=[...snapshot.preparation,...snapshot.serving].find(c=>c.cup_id===cup.cup_id);
      if(cup.status!=="served" && (!row || row.order_id!==bill.order_id || row.status!==cup.status || row.version!==cup.version))throw new Error("KDS_BILL_INVALID");
    }
    return bill;
  });
  if(data.bills && [...snapshot.preparation,...snapshot.serving].some(c=>!seen.has(c.cup_id)))throw new Error("KDS_BILL_INVALID");
  const recovered=data.recovered_history===undefined?[]:data.recovered_history;
  if(!Array.isArray(recovered) || (recovered.length && data.capabilities?.can_report!==true))throw new Error("KDS_RECOVERY_HISTORY_INVALID");
  const historyIds=new Set([...data.history.map(r=>r.order_id),...bills.map(b=>b.order_id),...snapshot.preparation.map(c=>c.order_id),...snapshot.serving.map(c=>c.order_id)]);
  for(const row of recovered){
    if(!row || typeof row.order_id!=="string" || !row.order_id || historyIds.has(row.order_id) || !sameBranch(row,branch) ||
      row.completion_basis!=="historical_recovery" || row.duration_minutes!==null || row.sla_severity!==null || row.completed_at!=null ||
      !Number.isSafeInteger(row.cup_count) || !Number.isSafeInteger(row.recovered_cup_count) || row.recovered_cup_count<1 || row.cup_count<row.recovered_cup_count ||
      !Number.isFinite(Date.parse(row.started_at)) || !Number.isFinite(Date.parse(row.recovery_recorded_at)) ||
      Date.parse(row.recovery_recorded_at)<Date.parse(row.started_at) || Date.parse(row.recovery_recorded_at)>Date.parse(data.sampled_at))throw new Error("KDS_RECOVERY_HISTORY_INVALID");
    historyIds.add(row.order_id);
  }
  return {...snapshot,bills,recovered_history:recovered,source_cancellations:cancellations,history_range:data.history_range,duration_filter:data.duration_filter, history:data.history, policy:data.policy, sampled_at:data.sampled_at,
    canReport:data.capabilities?.can_report === true,transitionsEnabled:enabled,
    preparation:snapshot.preparation.map(x=>({...x,transition_ready:enabled && data.capabilities?.can_prepare !== false && x.version !== null})),
    serving:snapshot.serving.map(x=>({...x,transition_ready:enabled && data.capabilities?.can_serve !== false && x.version !== null}))};
}

// One settled request at a time. Server snapshots replace all local data.
// A failed request clears stale rows and locks mutations. No optimistic update.
export function createKdsOperationsSessionV1({api,branch,onState,
  schedule=(fn,ms)=>setTimeout(fn,ms),cancel=id=>clearTimeout(id),
  actionKey=()=>crypto.randomUUID(),intervalMs=5000}) {
  let streamAbort=null,streamHealthy=false;
  let active=false,epoch=0,timer=null,inflight=null,dirty=false,snapshot=null;
  const mutations=new Map();
  const pendingActions=new Map();
  let failures=0,hold=false,holdGeneration=0,lastSample=-Infinity;
  let historyRange={};
  let state={loading:false,connectionState:"offline",error:"",snapshot:null,busyCupIds:[]};
  function publish(patch) { state={...state,...patch}; if(active) onState(state); }
  function later() { if(active && timer===null) timer=schedule(()=>{timer=null;refresh();},Math.min(30000,intervalMs*(2**Math.min(failures,4)))); }
  function enterHold(){
    hold=true;holdGeneration++;streamHealthy=false;snapshot=null;
    publish({snapshot:null,loading:false,connectionState:"offline",error:HOLD,syncNotice:""});
  }
  function acceptSnapshot(data){
    const next=adaptKdsOperationsSnapshotV1(data,branch);
    const sampled=Date.parse(next.sampled_at);
    if(sampled<lastSample)return false;
    snapshot=next;lastSample=sampled;failures=0;
    publish({snapshot,loading:false,connectionState:"online",error:"",syncNotice:streamHealthy?"":"Đang dùng kết nối dự phòng để duy trì đồng bộ."});
    return true;
  }
  async function refresh() {
    if(!active) return;
    if(timer!==null) {cancel(timer);timer=null;}
    dirty=true;
    if(inflight) return inflight.promise;
    const session=epoch;
    const controller=new AbortController();
    const running=(async()=>{
      do {
        dirty=false;
        if(!snapshot) publish({loading:true});
        const generation=holdGeneration;
        try {
          const data=await api.snapshot(branch,historyRange,controller.signal);
          if(!active || epoch!==session) return;
          if(generation!==holdGeneration)continue;
          if(hold && Date.parse(data.sampled_at)<=lastSample){publish({loading:false});continue;}
          if(acceptSnapshot(data))hold=false;
        } catch(e) {
          if(!active || epoch!==session) return;
          failures++;
          if(generation!==holdGeneration)continue;
          const code=e?.response?.data?.code;
          if(code===HOLD){enterHold();continue;}
          if(hold){publish({snapshot:null,loading:false,connectionState:"offline",error:HOLD,syncNotice:""});continue;}
          const authority=authorityError(code);
          if(authority || !api.events) snapshot=null;
          publish({snapshot,loading:false,connectionState:"offline",syncNotice:snapshot?"Đang nối lại kết nối. Dữ liệu giữ nguyên; thao tác tạm khóa.":"",
            error:snapshot?"":/^KDS_OPS_[A-Z_]+$/.test(code||"")?code:"KDS_OPS_UNAVAILABLE"});
        }
      } while(active && epoch===session && dirty);
    })();
    inflight={promise:running,abort:()=>controller.abort()};
    try {await running;} finally { if(inflight?.promise===running) inflight=null; if(active && epoch===session && (!api.events || !streamHealthy)) later(); }
  }
  async function transition(command) {
    if(!active || hold || state.connectionState!=="online" || mutations.has(command.cup_id) || !snapshot?.transitionsEnabled) throw new Error("KDS_MUTATION_DISABLED");
    const cup=[...snapshot.preparation,...snapshot.serving].find(x=>x.cup_id===command.cup_id);
    const next={pending:"prepared",preparing:"prepared",prepared:"served"};
    if(!cup?.transition_ready || cup.order_id!==command.order_id || next[cup.status]!==command.target_status)
      throw new Error("KDS_MUTATION_DISABLED");
    const previous=pendingActions.get(cup.cup_id);
    const payload=previous || {cup_id:cup.cup_id,expected_version:cup.version,
      target_status:command.target_status,action_key:actionKey()};
    if(payload.target_status!==command.target_status || payload.expected_version!==cup.version) {
      pendingActions.delete(cup.cup_id); await refresh(); throw new Error("KDS_MUTATION_STALE");
    }
    pendingActions.set(cup.cup_id,payload);
    const controller=new AbortController(); mutations.set(cup.cup_id,controller);
    const session=epoch;
    publish({busyCupIds:[...mutations.keys()]});
    try {
      const result=await api.transition(branch,payload,controller.signal);
      if(result?.success!==true) throw new Error("KDS_MUTATION_UNCONFIRMED");
      pendingActions.delete(cup.cup_id);
    } catch(e) {
      if(active && epoch===session && e?.response?.data?.code===HOLD)enterHold();
      if(e?.response?.status && e.response.status<500) pendingActions.delete(cup.cup_id);
      // For an ambiguous timeout, keep exactly the same idempotency key.
      throw e;
    } finally {
      mutations.delete(cup.cup_id);
      if(active && epoch===session) { publish({busyCupIds:[...mutations.keys()]}); await refresh(); }
    }
  }
  async function transitionBill({order_id,target_status}) {
    if(!active || hold || state.connectionState!=="online" || !snapshot?.transitionsEnabled || !api.billTransition)
      throw new Error("KDS_MUTATION_DISABLED");
    const bill=snapshot.bills.find(b=>b.order_id===order_id);
    if(!bill || !bill.cups.length || !["prepared","served"].includes(target_status) ||
      bill.cups.some(c=>mutations.has(c.cup_id)) ||
      (target_status==="served" && bill.cups.some(c=>["pending","preparing"].includes(c.status))))
      throw new Error("KDS_MUTATION_DISABLED");
    const eligible=bill.cups.filter(c=>target_status==="prepared"?["pending","preparing"].includes(c.status):c.status==="prepared");
    if(!eligible.length || eligible.some(c=>![...snapshot.preparation,...snapshot.serving].some(r=>r.cup_id===c.cup_id && r.transition_ready)))
      throw new Error("KDS_MUTATION_DISABLED");
    const key="bill:"+order_id;
    const cups=bill.cups.map(({cup_id,version,status})=>({cup_id,version,status})).sort((a,b)=>a.cup_id.localeCompare(b.cup_id));
    let payload=pendingActions.get(key);
    if(payload && (payload.target_status!==target_status || JSON.stringify(payload.cups)!==JSON.stringify(cups))) {
      pendingActions.delete(key);await refresh();throw new Error("KDS_MUTATION_STALE");
    }
    payload=payload||{order_id,target_status,cups,action_key:actionKey()};pendingActions.set(key,payload);
    const controller=new AbortController(),startedEpoch=epoch;
    for(const c of bill.cups)mutations.set(c.cup_id,controller);
    publish({busyCupIds:[...mutations.keys()]});
    try {
      const result=await api.billTransition(branch,payload,controller.signal);
      if(result?.success!==true)throw new Error("KDS_MUTATION_UNCONFIRMED");
      pendingActions.delete(key);
    } catch(e) {
      if(active && epoch===startedEpoch && e?.response?.data?.code===HOLD)enterHold();
      if(e?.response?.status && e.response.status<500)pendingActions.delete(key);
      throw e;
    } finally {
      for(const c of bill.cups)if(mutations.get(c.cup_id)===controller)mutations.delete(c.cup_id);
      if(active && epoch===startedEpoch){publish({busyCupIds:[...mutations.keys()]});await refresh();}
    }
  }
  return {
    transitionBill,
    start() {if(active)return;active=true;epoch++;
      if(api.events){
        streamAbort=new AbortController();
        const startEpoch=epoch;
        void api.events(branch,()=>historyRange,streamAbort.signal, async(data)=>{
          if(!active || startEpoch!==epoch)return;
          if(hold){if(!inflight && timer===null)void refresh();return;}
          try{streamHealthy=true;if(timer!==null){cancel(timer);timer=null;}
            acceptSnapshot(data);}
          catch{snapshot=null;publish({snapshot:null,loading:false,connectionState:"offline",error:"KDS_OPS_UNAVAILABLE"});throw new Error("KDS_SNAPSHOT_INVALID");}
        },(reason={})=>{
          if(active && startEpoch===epoch){streamHealthy=false;
            if(reason.code==="KDS_OPS_FORBIDDEN")historyRange={};
            if(reason.code===HOLD){const first=!hold;enterHold();if(first)void refresh();else later();return;}
            if(hold){later();return;}
            const authority=authorityError(reason.code);
            if(authority)snapshot=null;
            publish({snapshot,loading:false,connectionState:"offline",error:authority?reason.code:"",
              syncNotice:snapshot?"Đang khôi phục kết nối; dữ liệu được giữ nguyên.":""});
            void refresh();
          }
        });
      }
      if(api.events){publish({snapshot:null,loading:true,connectionState:"offline",error:hold?HOLD:"",busyCupIds:[],syncNotice:""});if(hold)return refresh();return;}
      return refresh();},
    refresh,transition,
    reconnect() {this.stop();return this.start();},
    setHistoryRange(value) {historyRange={...value};
      if(api.events){this.stop();return this.start();}return refresh();},
    disconnect() {streamHealthy=false;streamAbort?.abort();streamAbort=null;epoch++;dirty=false;if(timer!==null)cancel(timer);timer=null;
      inflight?.abort();inflight=null;for(const controller of mutations.values())controller.abort();mutations.clear();snapshot=null;
      publish({snapshot:null,loading:false,connectionState:"offline",error:hold?HOLD:"KDS_OPS_UNAVAILABLE",busyCupIds:[]});},
    stop() {streamHealthy=false;streamAbort?.abort();streamAbort=null;active=false;epoch++;dirty=false; if(timer!==null)cancel(timer);timer=null;
      inflight?.abort();inflight=null;for(const controller of mutations.values())controller.abort();mutations.clear();snapshot=null;},
  };
}
