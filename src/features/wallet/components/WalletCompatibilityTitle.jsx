import {useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {checkZaloCompatibility} from './cap.mjs'

export default function WalletCompatibilityTitle(){
  const taps=useRef([])
  const flight=useRef(false)
  const [visible,show]=useState(false)
  const [result,setResult]=useState(null)
  function tap(event){
    if(!event.isTrusted || visible || window.parent===window)return
    const time=performance.now()
    taps.current=taps.current.filter(v=>time-v<6000)
    taps.current.push(time)
    if(taps.current.length>=7){
      taps.current=[]
      setResult(null)
      show(true)
    }
  }
  async function run(){
    if(flight.current)return
    flight.current=true
    setResult([])
    try{
      setResult(await checkZaloCompatibility(window,()=>import('zmp-sdk/apis')))
    }catch{setResult(['CHECK UNAVAILABLE'])}
    finally{flight.current=false}
  }
  return <>
    <h1 onClick={tap} style={{touchAction:'manipulation'}}>Cing Wallet</h1>
    {visible&&createPortal(
      <div style={{position:'fixed',inset:0,zIndex:2147483600,background:'#13212199',display:'grid',placeItems:'center',padding:20}}>
        <section role="dialog" aria-modal="true" aria-label="Kiểm tra tương thích Zalo" style={{background:'#fff',color:'#162828',borderRadius:22,width:'100%',maxWidth:360,boxSizing:'border-box',padding:22,maxHeight:'85vh',overflowY:'auto'}}>
          <small> CING WALLET · RC11L </small>
          <h2 style={{fontSize:20,lineHeight:1.25,marginTop:10}}>Kiểm tra tương thích Zalo</h2>
          <p style={{fontSize:14,lineHeight:1.5}}>Kết quả chỉ hiện trên thiết bị này. Không tạo giao dịch hoặc mở ứng dụng ngân hàng.</p>
          <div aria-live="polite" style={{fontFamily:'monospace',whiteSpace:'pre-line',lineHeight:1.6,marginBlock:16}}>{result?.length?result.join('\n'):result?'Đang kiểm tra…':''}</div>
          <div style={{display:'flex',gap:12}}>
            <button type="button" style={{background:'#075e54',color:'#fff',borderRadius:12,padding:'12px 18px',border:0}} disabled={result?.length===0} onClick={run}>Kiểm tra</button>
            <button type="button" style={{color:'#163331',background:'#edf3f3',borderRadius:12,padding:'12px 18px',border:0}} onClick={()=>show(false)}>Đóng</button>
          </div>
        </section>
      </div>,document.body)}
  </>
}
