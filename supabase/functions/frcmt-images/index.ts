
const project = "https://qskhoignhksxjfvceaql.supabase.co";
const key = "sb_publishable_Y-5L6a_8Q4BIXVF9pZ4e4g_eQFrSvYj";
const cors = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"GET,POST,DELETE,OPTIONS"};
const uuid = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const pathPattern = new RegExp("^"+uuid+"/github/"+uuid+"[.](jpg|png|webp|gif|avif)$");
const types: Record<string,string> = {jpg:"image/jpeg",png:"image/png",webp:"image/webp",gif:"image/gif",avif:"image/avif"};
function fetchWithDeadline(input:string, init:RequestInit={}) {
  return fetch(input,{...init,signal:AbortSignal.timeout(20000)});
}
async function removeEventFolder(repoURL:string, gh:Record<string,string>, branch:string, eventId:string) {
  const api=async(path:string, method="GET", body?:unknown)=>{
    const response=await fetchWithDeadline(repoURL+path,{method,headers:{...gh,"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body)});
    if(!response.ok) throw new Error("GitHub "+response.status);
    return response.json();
  };
  const ref="/git/refs/heads/"+branch.split("/").map(encodeURIComponent).join("/");
  const head=await api(ref);
  const commit=await api("/git/commits/"+head.object.sha);
  const root=await api("/git/trees/"+commit.tree.sha);
  const images=root.tree.find((entry:{path:string,type:string})=>entry.path==="images" && entry.type==="tree");
  if(!images) return;
  const folders=await api("/git/trees/"+images.sha);
  if(!folders.tree.some((entry:{path:string,type:string})=>entry.path===eventId && entry.type==="tree")) return;
  const tree=await api("/git/trees","POST",{base_tree:commit.tree.sha,tree:[{path:"images/"+eventId,mode:"040000",type:"tree",sha:null}]});
  const next=await api("/git/commits","POST",{message:"Remover pasta de mídia do evento FRCMT",tree:tree.sha,parents:[head.object.sha]});
  await api(ref,"PATCH",{sha:next.sha,force:false});
}
function json(status:number, body:unknown) {return Response.json(body,{status,headers:cors});}
Deno.serve(async req=>{
  if(req.method==="OPTIONS") return new Response(null,{headers:cors});
  try {
    const caller=req.headers.get("authorization");
    const headers={apikey:key,...(caller?{authorization:caller}:{})};
    const url=new URL(req.url);
    const path=url.searchParams.get("path")??"";
    const connectionCheck=req.method==="POST" && url.searchParams.get("check")==="1";
    const eventFolder=req.method==="DELETE" && url.searchParams.get("scope")==="event" && new RegExp("^"+uuid+"$").test(path);
    if(!connectionCheck && !eventFolder && !pathPattern.test(path)) return json(400,{error:"Caminho de imagem inválido."});
    const extension=path.split(".").pop()!;
    if(req.method==="GET"){
      const query=new URLSearchParams({select:"filename",path:"eq."+path,is_image:"eq.true"});
      const lookup=await fetchWithDeadline(project+"/rest/v1/midia_files?"+query,{headers:{apikey:key}});
      if(!lookup.ok) return json(502,{error:"Falha ao consultar a imagem."});
      const [file]=await lookup.json();
      if(!file) return json(404,{error:"Imagem indisponível."});
      url.searchParams.set("filename",file.filename);
    }else if(req.method==="POST"||req.method==="DELETE"){
      if(!caller || !(await fetchWithDeadline(project+"/auth/v1/user",{headers})).ok) return json(401,{error:"Faça login novamente."});
      const access=await fetchWithDeadline(project+"/rest/v1/midia_admins?select=user_id&limit=1",{headers});
      if(!access.ok || !(await access.json()).length) return json(403,{error:"Apenas administradores podem enviar imagens."});
      if(!connectionCheck){
        const post=await fetchWithDeadline(project+"/rest/v1/midia_posts?select=id&id=eq."+path.split("/")[0],{headers});
        if(!post.ok || !(await post.json()).length) return json(404,{error:"Publicação inexistente."});
      }
    }else return json(405,{error:"Método inválido."});
    const token=Deno.env.get("FRCMT_GITHUB_TOKEN")?.trim();
    const repo=Deno.env.get("FRCMT_GITHUB_IMAGE_REPO")?.trim();
    if(!token || !repo || !/^FRCMT-Repositories\/[\w.-]+$/.test(repo)) return json(503,{error:"O repositório de imagens ainda precisa ser conectado."});
    const gh={Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"};
    const repoURL="https://api.github.com/repos/"+repo;
    const api=repoURL+"/contents/images/"+path;
    if(req.method==="GET"){
      const file=await fetchWithDeadline(api,{headers:{...gh,Accept:"application/vnd.github.raw+json"}});
      if(!file.ok) return json(502,{error:"Não foi possível obter a imagem do GitHub."});
      const responseHeaders=new Headers({...cors,"Content-Type":types[extension],"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"});
      if(url.searchParams.has("download")) responseHeaders.set("Content-Disposition","attachment; filename*=UTF-8''"+encodeURIComponent(url.searchParams.get("filename")??"imagem").replace(/[!'()*]/g,c=>"%"+c.charCodeAt(0).toString(16)));
      return new Response(file.body,{headers:responseHeaders});
    }
    const repoResponse=await fetchWithDeadline(repoURL,{headers:gh});
    if(repoResponse.status===401) return json(503,{error:"O GitHub recusou o token configurado no Supabase."});
    if(repoResponse.status===403 || repoResponse.status===404) return json(503,{error:"O token não conseguiu acessar o repositório de imagens. Confira o nome do repositório e o acesso do token."});
    if(!repoResponse.ok) return json(502,{error:"O GitHub não conseguiu consultar o repositório agora."});
    const repository=await repoResponse.json();
    if(repository.private!==true) return json(503,{error:"O repositório de imagens precisa ser privado."});
    if(connectionCheck) return json(200,{ok:true});
    if(eventFolder){
      try { await removeEventFolder(repoURL,gh,repository.default_branch,path); }
      catch { return json(502,{error:"A pasta do evento não pôde ser removida do GitHub. Confira o acesso de escrita e tente novamente."}); }
      return json(200,{ok:true});
    }
    if(req.method==="DELETE"){
      const current=await fetchWithDeadline(api,{headers:gh});
      if(current.status===404) return json(200,{ok:true});
      if(!current.ok) return json(502,{error:"Falha ao consultar a imagem no GitHub."});
      const {sha}=await current.json();
      const removed=await fetchWithDeadline(api,{method:"DELETE",headers:{...gh,"Content-Type":"application/json"},body:JSON.stringify({message:"Remover imagem FRCMT",sha})});
      return removed.ok?json(200,{ok:true}):json(502,{error:"Falha ao remover a imagem do GitHub."});
    }
    if(req.headers.get("content-type")!==types[extension]) return json(415,{error:"Formato de imagem inválido."});
    const reader=req.body?.getReader();
    if(!reader) return json(400,{error:"Imagem vazia."});
    let size=0;
    const chunks=[];
    for(;;){
      const {done,value}=await reader.read();
      if(done) break;
      size+=value.length;
      if(size>8*1024*1024){await reader.cancel();return json(413,{error:"Limite de 8 MB por imagem."});}
      chunks.push(value);
    }
    if(!size) return json(400,{error:"Imagem vazia."});
    const parts=[];
    for(const chunk of chunks) for(let i=0;i<chunk.length;i+=8192) parts.push(String.fromCharCode(...chunk.subarray(i,i+8192)));
    const uploaded=await fetchWithDeadline(api,{method:"PUT",headers:{...gh,"Content-Type":"application/json"},body:JSON.stringify({message:"Adicionar imagem FRCMT",content:btoa(parts.join(""))})});
    if(uploaded.status===403 || uploaded.status===404) return json(502,{error:"O GitHub recusou a gravação. Confira Contents → Read and write e as regras da branch padrão."});
    return uploaded.ok?json(200,{ok:true}):json(502,{error:"O GitHub recusou a gravação da imagem ("+uploaded.status+")."});
  } catch(error) {
    if(error instanceof DOMException && error.name==="TimeoutError") return json(504,{error:"O serviço de imagens demorou para responder. Verifique a galeria antes de reenviar."});
    return json(500,{error:"Não foi possível processar a imagem."});
  }
});
