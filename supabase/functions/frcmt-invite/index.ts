const base="https://qskhoignhksxjfvceaql.supabase.co";
const key="sb_publishable_Y-5L6a_8Q4BIXVF9pZ4e4g_eQFrSvYj";
const origin="https://frcmt-repositories.github.io";
const cors={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info, x-frcmt-activation","Access-Control-Allow-Methods":"POST,OPTIONS"};
const reply=(status:number,error?:string)=>Response.json(error?{error}:{ok:true},{status,headers:cors});
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response(null,{headers:cors});
 if(req.method!=="POST")return reply(405,"Método inválido.");
 try{
  const authorization=req.headers.get("authorization");
  if(!authorization)return reply(401,"Faça login.");
  const headers={apikey:key,authorization};
  if(!(await fetch(base+"/auth/v1/user",{headers})).ok)return reply(401,"Faça login.");
  const admin=await fetch(base+"/rest/v1/midia_admins?select=user_id&limit=1",{headers});
  if(!admin.ok||!(await admin.json()).length)return reply(403,"Acesso restrito ao administrador.");
  const {id}=await req.json();
  if(typeof id!=="string"||!/^[0-9a-f-]{36}$/.test(id))return reply(400,"Solicitação inválida.");
  const query=new URLSearchParams({select:"email",id:"eq."+id,status:"eq.approved"});
  const lookup=await fetch(base+"/rest/v1/midia_access_requests?"+query,{headers});
  if(!lookup.ok)return reply(502,"Falha ao consultar a solicitação.");
  const [row]=await lookup.json();
  if(!row)return reply(404,"Aprove a solicitação primeiro.");
  const serverKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!serverKey)return reply(503,"Chave interna indisponível.");
  const activation=(req.headers.get("x-frcmt-activation"))==="manual";
  const redirect=origin+"/Documentation/";
  if(activation){
    const generated=await fetch(base+"/auth/v1/admin/generate_link",{method:"POST",headers:{apikey:serverKey,authorization:"Bearer "+serverKey,"Content-Type":"application/json"},body:JSON.stringify({type:"invite",email:row.email})});
    const data=await generated.json().catch(()=>({}));
    if(!generated.ok || typeof data.hashed_token!=="string") return reply(409,"Não foi possível gerar um convite inicial. Se a conta já estiver ativa, use a senha existente ou a recuperação pelo e-mail.");
    const link=redirect+"#frcmt_invite="+encodeURIComponent(data.hashed_token);
    return Response.json({link},{headers:{...cors,"Cache-Control":"no-store"}});
  }
  const invite=await fetch(base+"/auth/v1/invite?redirect_to="+encodeURIComponent(redirect),{method:"POST",headers:{apikey:serverKey,authorization:"Bearer "+serverKey,"Content-Type":"application/json"},body:JSON.stringify({email:row.email})});
  if(!invite.ok){
    const error=await invite.json().catch(()=>({}));
    if(error.error_code==="email_exists"||error.error_code==="user_already_exists")return reply(409,"Já existe uma conta com esse e-mail. Se estiver confirmada, ela pode entrar com a senha existente.");
    return reply(502,"Falha no envio do convite. Confira o serviço de e-mail do Supabase.");
  }
  return reply(200);
 }catch{return reply(500,"Falha ao processar convite.");}
});