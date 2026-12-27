import { deleteCareerData } from "@/lib/career-data";
import { cancelSpillVoice } from "@/lib/spill-voice-server";
import { membershipDenial,routeError } from "@/lib/rate-limit";
import { createSupabaseAdminClient,createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(request:Request) {
  try {
    if (process.env.YDY_DEDICATED_DB !== "true") return routeError(null);
    const supabase = await createSupabaseServerClient();
    const {data:{user},error}=await supabase.auth.getUser();
    if(error||!user) return Response.json({error:"Sign in to close your account."},{status:401});
    if(request.headers.get("X-YouDoYou-Owner")!==user.id) {
      return Response.json({error:"The signed-in account changed. Reload and try again."},{status:409});
    }
    const denial=await membershipDenial(user,request,"close");
    if(denial) return denial;
    const admin=createSupabaseAdminClient();
    await cancelSpillVoice(user.id);
    await deleteCareerData(admin,user.id);
    const result=await admin.auth.admin.deleteUser(user.id);
    if(result.error) return Response.json({error:"Your career data was cleared but your login is still active. Retry account deletion."},{status:503});
    await supabase.auth.signOut({scope:"local"}).catch(()=>{});
    return Response.json({ok:true,dataPurged:true,authUserDeleted:true});
  } catch {
    return Response.json({error:"We could not complete account deletion. Please try again."},{status:500});
  }
}
