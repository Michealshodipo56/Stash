import { ImageResponse } from "next/og";

export const alt = "Aidex — Give your next goal a plan. Private savings planning.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return new ImageResponse(
    (
      <div style={{ display:"flex", width:"100%", height:"100%", background:"#f5f4ee", color:"#17170f", position:"relative", padding:"58px 66px", flexDirection:"column" }}>
        <div style={{display:"flex",alignItems:"center",fontSize:48,fontWeight:700,letterSpacing:-3}}>
          <span style={{color:"#6fa62f"}}>Aid</span><span>ex</span>
          <span style={{display:"flex",marginLeft:24,fontSize:16,letterSpacing:2.5,color:"#567e26",fontWeight:600}}>PRIVATE SAVINGS PLANNER</span>
        </div>
        <div style={{display:"flex",marginTop:56,flexDirection:"column",fontSize:75,fontWeight:800,letterSpacing:-5,lineHeight:1.02}}>
          <span>Give your next</span><span>goal a plan.</span>
        </div>
        <div style={{display:"flex",flexDirection:"column",fontSize:27,color:"#595b52",marginTop:30,lineHeight:1.35}}>
          <span>Set a target. Choose a date.</span><span>Know what to set aside.</span>
        </div>
        <div style={{display:"flex",position:"absolute",right:66,top:100,width:410,height:425,background:"#e3efc8",borderRadius:32,flexDirection:"column",alignItems:"center",justifyContent:"center",border:"2px solid #d0e8a4"}}>
          <div style={{display:"flex",position:"relative",width:302,height:302,border:"2px solid #a7c46e",borderRadius:151,alignItems:"center",justifyContent:"center"}}>
            <div style={{display:"flex",width:230,height:230,border:"18px solid #c4dfa2",borderTopColor:"#567e26",borderRightColor:"#567e26",borderBottomColor:"#8cc63f",borderRadius:115,alignItems:"center",justifyContent:"center"}}>
              <div style={{display:"flex",width:133,height:133,borderRadius:67,background:"#17170f",alignItems:"center",justifyContent:"center",fontSize:76,fontWeight:700,color:"#d0e8a4"}}>↗</div>
            </div>
          </div>
          <div style={{display:"flex",gap:12,marginTop:24,alignItems:"center",fontSize:18,fontWeight:700,color:"#567e26"}}><span>GOAL</span><span>·</span><span>SCHEDULE</span><span>·</span><span>PLAN</span></div>
        </div>
        <div style={{display:"flex",position:"absolute",left:66,right:66,bottom:47,borderTop:"1px solid #d9d9cf",paddingTop:18,justifyContent:"space-between",fontSize:17,color:"#6b6d62"}}>
          <span>Planning only · No bank linking</span><span>aidex-web.vercel.app</span>
        </div>
      </div>
    ), size,
  );
}
