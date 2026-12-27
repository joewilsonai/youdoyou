import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };
export const alt = "YouDoYou. Save the job. Skip the retyping. Try the Chrome extension walkthrough.";
export const contentType = "image/png";

export default function PreviewImage() {
  return new ImageResponse(
    <div style={{
      display:"flex",alignItems:"center",justifyContent:"space-between",
      width:"100%",height:"100%",padding:"66px 84px",fontFamily:"sans-serif",
      color:"white",background:"linear-gradient(123deg, #070e1b 10%, #191b25 72%, #393041)",
    }}>
      <div style={{display:"flex",flexDirection:"column",width:650}}>
        <div style={{display:"flex",alignItems:"center",fontSize:37,fontWeight:700,letterSpacing:-1}}>
          <div style={{display:"flex",alignItems:"center",justifyContent:"center",marginRight:15,width:60,height:60,borderRadius:17,background:"linear-gradient(145deg,#e96a18,#ff9646)",fontSize:23}}>YDY</div>
          YouDoYou
        </div>
        <div style={{display:"flex",flexDirection:"column",marginTop:70,fontSize:72,letterSpacing:-3,lineHeight:1.05,fontWeight:700}}>
          <span>Save the job.</span><span style={{color:"#ffab59"}}>Skip the retyping.</span>
        </div>
        <span style={{fontSize:28,marginTop:34,color:"#e0ecff"}}>Try the Chrome extension walkthrough.</span>
      </div>
      <div style={{display:"flex",flexDirection:"column",width:347,height:422,padding:"40px 34px",background:"#f9fbff",borderRadius:17,transform:"rotate(6deg)",boxShadow:"0 22px 46px #081632"}}>
        <div style={{display:"flex",width:145,height:19,borderRadius:4,background:"#1b345c"}}/>
        {[84,0,42,89,100,78,0,34,100,90,67].map((w,i)=>
          <div key={i} style={{display:"flex",width:w+"%",height:10,borderRadius:4,marginTop:i===2||i===7?28:15,background:w<=42?"#2c68bc":"#c3d1e5"}}/>)}
        <div style={{position:"absolute",display:"flex",bottom:48,left:-49,width:96,height:96,alignItems:"center",justifyContent:"center",borderRadius:48,background:"#ffab59",border:"6px solid #103053"}}>
          <div style={{display:"flex",width:45,height:23,borderLeft:"9px solid #103053",borderBottom:"9px solid #103053",transform:"translateY(-4px) rotate(-45deg)"}} />
        </div>
      </div>
    </div>,size
  );
}
