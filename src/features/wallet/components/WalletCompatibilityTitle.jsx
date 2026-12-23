import {useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {arm} from './cap.mjs'
const until=1798013632299
const hash='8983326411f1f2be2c56414c7122a99b0f252f5ebaccef2cb119de8802bd7a5a'
export default function WalletCompatibilityTitle(){
  const taps=useRef([]), action=useRef(null), seq=useRef(0)
  const [visible,show]=useState(false), [phase,setPhase]=useState(''), [pin,setPin]=useState('')
  function tap(e){
    if(!e.isTrusted||visible||window.parent===window||Date.now()>=until)return
    const t=performance.now()
    taps.current=taps.current.filter(v=>t-v<6000)
    taps.current.push(t)
    if(taps.current.length>=7){taps.current=[];show(true);setPhase('');setPin('')}
  }
  async function prepare(){
    const s=++seq.current
    setPin('');setPhase('LOAD')
    const timer=setTimeout(()=>{if(seq.current===s){seq.current++;setPhase('LOAD_TIMEOUT')}},12000)
    try{
      const launch=await arm(window,pin,hash,until,()=>import('zmp-sdk/apis'))
      if(seq.current===s){action.current=launch;setPhase('READY')}
    }catch(e){if(seq.current===s)setPhase(e?.message==='NO_EXPORT'?'NO_EXPORT':'HOLD')}
    finally{clearTimeout(timer)}
  }
  function run(e){
    const launch=action.current
    if(!launch)return
    action.current=null
    const s=++seq.current
    const pending=launch(e.nativeEvent)
    setPhase('WAIT')
    pending.then(r=>{if(seq.current===s)setPhase(r)},()=>{if(seq.current===s)setPhase('UNKNOWN')})
  }
  const btn={border:0,padding:'13px 16px',borderRadius:12,background:'#075e54',color:'#fff'}
  return <>
    <h1 onClick={tap} style={{touchAction:'manipulation'}}>Cing Wallet</h1>
    {visible&&createPortal(<div style={{position:'fixed',inset:0,zIndex:2147483600,background:'#13212199',display:'grid',placeItems:'center',padding:18}}>
     <section role="dialog" aria-modal="true" aria-label="Thử popup Zalo" style={{background:'#fff',color:'#162828',borderRadius:22,width:'100%',maxWidth:370,boxSizing:'border-box',padding:22,maxHeight:'85vh',overflowY:'auto'}}>
       <small>CING WALLET · RC11M</small>
       <h2 style={{fontSize:20}}>Thử popup Zalo</h2>
       <p style={{lineHeight:1.5}}>Dữ liệu thử không có người nhận. Nếu thấy 10.000đ, chỉ đóng popup. Không chọn ngân hàng hoặc xác nhận chuyển tiền.</p>
       {(!phase||phase==='HOLD')&&<input aria-label="Mã thử" type="password" autoComplete="off" inputMode="numeric" placeholder="Mã thử 8 số trên Mac" style={{fontSize:16,width:'100%',boxSizing:'border-box',padding:12,border:'1px solid #999',borderRadius:10}} value={pin} maxLength={8} onChange={e=>setPin(e.target.value.replace(/\D/g,''))}/>}
       <p role="status">{phase&&'POPUP '+phase}</p>
       <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
        {(!phase||phase==='HOLD')&&<button type="button" style={btn} disabled={pin.length!==8} onClick={prepare}>Chuẩn bị</button>}
        {phase==='READY'&&<button type="button" style={btn} onClick={run}>Thử mở popup</button>}
        <button type="button" style={{...btn,color:'#163331',background:'#edf3f3'}} onClick={()=>{seq.current++;action.current=null;setPin('');show(false)}}>Đóng</button>
       </div>
     </section>
    </div>,document.body)}
  </>
}
