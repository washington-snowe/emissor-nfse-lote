import {after,NextResponse} from 'next/server';
import {validWorkerAuthorization} from '@/lib/worker-auth';
export const runtime='nodejs';
export const maxDuration=60;
export const dynamic='force-dynamic';
export async function POST(request:Request){
 if(!validWorkerAuthorization(request.headers.get('authorization'),process.env.EMAIL_WORKER_SECRET))return new NextResponse(null,{status:401});
 if(request.headers.get('x-rexnotas-monitor')==='1'){
  after(async()=>{try{const {monitorOperations}=await import('@/lib/operational-monitor');await monitorOperations();}catch{console.warn(JSON.stringify({event:'operational_monitor',outcome:'unavailable'}));}});
  return NextResponse.json({accepted:true},{status:202,headers:{'Cache-Control':'no-store'}});
 }
 const noticeDeadline=request.headers.get('x-rexnotas-shopee-deadline');
 if(noticeDeadline!==null){
  const user=request.headers.get('x-rexnotas-notice-user');
  if(!user||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user))return new NextResponse(null,{status:400});
  try{
   const {dispatchApprovedShopeeNotice}=await import('@/lib/email/shopee-deadline-worker');
   const result=await dispatchApprovedShopeeNotice(noticeDeadline,user);
   return NextResponse.json(result,{headers:{'Cache-Control':'no-store'}});
  }catch{
   return NextResponse.json({error:'Notice unavailable'},{status:503,headers:{'Cache-Control':'no-store'}});
  }
 }
 after(async()=>{try{const {processQueuedWork}=await import("@/lib/queue-runner");await processQueuedWork();}catch{/* Durable metadata and leases recover without logging XML or addresses. */}});
 return NextResponse.json({accepted:true},{status:202,headers:{'Cache-Control':'no-store'}});
}
