import Fastify from "fastify";
import cors from "@fastify/cors";
import type { HealthResponse } from "@cleo/contracts";

type Provider = "openrouter" | "groq" | "gemini";
type ChatMessage = { role: "user" | "assistant" | "system"; content: string };
type AgentStatus = "waiting" | "running" | "paused" | "complete" | "failed";
type Agent = { id: string; name: string; mission: string; status: AgentStatus; canSearchWeb: boolean; createdAt: string; updatedAt: string; log: string[]; result?: string; sources?: {title:string;url:string;snippet:string}[] };
const agents = new Map<string, Agent>();
const providerSet = ["openrouter","groq","gemini"] as const;
const providerUrl = (provider:Provider,model:string) => provider==="openrouter"?"https://openrouter.ai/api/v1/chat/completions":provider==="groq"?"https://api.groq.com/openai/v1/chat/completions":`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
function providerRequest(provider:Provider,model:string,key:string,messages:ChatMessage[]) {
  if(provider==="gemini") return {url:providerUrl(provider,model),headers:{"Content-Type":"application/json","x-goog-api-key":key},body:{contents:messages.filter(m=>m.role!=="system").map(m=>({role:m.role==="assistant"?"model":"user",parts:[{text:m.content}]})),systemInstruction:{parts:[{text:messages.find(m=>m.role==="system")?.content??"You are Cleo, a helpful AI assistant."}]}}};
  return {url:providerUrl(provider,model),headers:{Authorization:`Bearer ${key}`,"Content-Type":"application/json",...(provider==="openrouter"?{"HTTP-Referer":"https://cleo.local","X-Title":"Cleo"}:{})},body:{model,messages,stream:false}};
}
async function complete(provider:Provider,model:string,key:string,messages:ChatMessage[]) {
  const req=providerRequest(provider,model,key,messages);
  const response=await fetch(req.url,{method:"POST",headers:req.headers,body:JSON.stringify(req.body),signal:AbortSignal.timeout(90000)});
  const data=await response.json() as any;
  if(!response.ok) { const error=new Error(response.status===401?"Clé API refusée.":response.status===429?"Limite du fournisseur atteinte. Réessayez plus tard ou choisissez un autre modèle.":"Le fournisseur IA a refusé la requête."); (error as any).status=response.status; throw error; }
  const content=provider==="gemini"?data?.candidates?.[0]?.content?.parts?.map((p:any)=>p.text??"").join(""):data?.choices?.[0]?.message?.content;
  if(typeof content!=="string"||!content.trim()) throw new Error("Le fournisseur n'a renvoyé aucun texte.");
  return {content,usage:data.usage??null};
}
async function exaSearch(key:string,query:string) {
  const response=await fetch("https://api.exa.ai/search",{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${key}`},body:JSON.stringify({query,type:"auto",numResults:5,contents:{highlights:true}}),signal:AbortSignal.timeout(30000)});
  if(!response.ok) throw new Error(response.status===401?"Clé Exa refusée.":"La recherche Exa est temporairement indisponible.");
  const data=await response.json() as any;
  return (data.results??[]).map((r:any)=>({title:String(r.title??r.url??"Source"),url:String(r.url??""),snippet:Array.isArray(r.highlights)?r.highlights.join("\n"):String(r.text??"").slice(0,1200)})).filter((r:any)=>r.url);
}
const safeAgent=(a:Agent)=>({id:a.id,name:a.name,mission:a.mission,status:a.status,canSearchWeb:a.canSearchWeb,createdAt:a.createdAt,updatedAt:a.updatedAt,log:a.log,result:a.result,sources:a.sources});
export function buildApp() {
  const app=Fastify({logger:process.env.NODE_ENV!=="test",bodyLimit:2*1024*1024});
  void app.register(cors,{origin:process.env.WEB_ORIGIN??"http://localhost:5173",methods:["GET","POST","PATCH","DELETE","OPTIONS"]});
  app.get<{Reply:HealthResponse}>("/health",async()=>({status:"ok",service:"cleo-api",timestamp:new Date().toISOString()}));
  app.post<{Body:{provider:Provider;model:string;apiKey:string;messages:ChatMessage[]}}>("/api/chat",async(request,reply)=>{
    const {provider,model,apiKey,messages}=request.body??{} as never;
    if(!providerSet.includes(provider)||typeof model!=="string"||!model.trim()||typeof apiKey!=="string"||!apiKey.trim()||!Array.isArray(messages)||!messages.length||messages.length>80)return reply.code(400).send({error:{code:"INVALID_REQUEST",message:"Fournisseur, modèle, clé et messages sont requis."}});
    if(messages.some(m=>!m||!["user","assistant","system"].includes(m.role)||typeof m.content!=="string"||m.content.length>50000))return reply.code(400).send({error:{code:"INVALID_MESSAGES",message:"Format des messages invalide."}});
    try { const result=await complete(provider,model,apiKey,messages); return {message:{role:"assistant",content:result.content},usage:result.usage,provider,model}; }
    catch(error){const status=(error as any).status===401?401:502;request.log.warn({provider,code:(error as Error).name},"Provider request failed");return reply.code(status).send({error:{code:"PROVIDER_ERROR",message:(error as Error).message||"Impossible de joindre le fournisseur."}});}
  });
  app.get("/api/agents",async()=>({agents:[...agents.values()].map(safeAgent)}));
  app.post<{Body:{name?:string;mission:string;canSearchWeb?:boolean}}>("/api/agents",async(request,reply)=>{
    const mission=request.body?.mission?.trim();
    if(!mission||mission.length>4000)return reply.code(400).send({error:{code:"INVALID_MISSION",message:"Une mission de 1 à 4000 caractères est requise."}});
    const now=new Date().toISOString(),id=crypto.randomUUID();
    const agent:Agent={id,name:(request.body.name?.trim()||"Agent de mission").slice(0,60),mission,status:"waiting",canSearchWeb:request.body.canSearchWeb===true,createdAt:now,updatedAt:now,log:["Agent créé. En attente d'une exécution."]};
    agents.set(id,agent);return reply.code(201).send({agent:safeAgent(agent)});
  });
  app.post<{Params:{id:string};Body:{provider:Provider;model:string;apiKey:string;exaApiKey?:string}}>("/api/agents/:id/run",async(request,reply)=>{
    const agent=agents.get(request.params.id);if(!agent)return reply.code(404).send({error:{code:"NOT_FOUND",message:"Agent introuvable."}});
    const {provider,model,apiKey,exaApiKey}=request.body??{} as never;
    if(!providerSet.includes(provider)||typeof model!=="string"||!model.trim()||typeof apiKey!=="string"||!apiKey.trim())return reply.code(400).send({error:{code:"MISSING_CREDENTIALS",message:"Configurez un fournisseur, un modèle et sa clé API."}});
    if(agent.canSearchWeb&&!exaApiKey?.trim())return reply.code(400).send({error:{code:"EXA_KEY_REQUIRED",message:"Cet agent est autorisé à utiliser Exa. Ajoutez votre clé Exa pour lancer sa mission."}});
    if(agent.status==="running")return reply.code(409).send({error:{code:"ALREADY_RUNNING",message:"Cette mission est déjà en cours."}});
    agent.status="running";agent.updatedAt=new Date().toISOString();agent.log.push("Exécution démarrée.");
    try {
      let sources:{title:string;url:string;snippet:string}[]=[];
      if(agent.canSearchWeb){sources=await exaSearch(exaApiKey!,agent.mission);agent.sources=sources;agent.log.push(`Recherche Exa terminée : ${sources.length} source(s) retenue(s).`);}
      const context=sources.length?"\n\nSources web vérifiables :\n"+sources.map((s,i)=>`${i+1}. ${s.title}\n${s.url}\n${s.snippet}`).join("\n\n"):"";
      const result=await complete(provider,model,apiKey,[{role:"system",content:"Tu es un agent spécialisé de Cleo. Réalise la mission demandée de façon concrète. Distingue les faits des hypothèses. Si des sources sont fournies, cite leurs URL et n'invente aucune source. Réponds en français."},{role:"user",content:agent.mission+context}]);
      agent.result=result.content;agent.status="complete";agent.log.push("Mission terminée avec une réponse du fournisseur IA.");agent.updatedAt=new Date().toISOString();return {agent:safeAgent(agent),usage:result.usage};
    } catch(error){agent.status="failed";agent.log.push((error as Error).message||"Échec de l'exécution.");agent.updatedAt=new Date().toISOString();return reply.code(502).send({error:{code:"AGENT_RUN_FAILED",message:(error as Error).message||"La mission a échoué."},agent:safeAgent(agent)});}
  });
  app.patch<{Params:{id:string};Body:{status:"paused"|"waiting"}}>("/api/agents/:id",async(request,reply)=>{
    const agent=agents.get(request.params.id);if(!agent)return reply.code(404).send({error:{code:"NOT_FOUND",message:"Agent introuvable."}});
    if(!["paused","waiting"].includes(request.body?.status))return reply.code(400).send({error:{code:"INVALID_STATUS",message:"Transition non autorisée."}});
    if(agent.status==="running")return reply.code(409).send({error:{code:"RUN_ACTIVE",message:"Impossible de modifier le statut pendant une exécution."}});
    agent.status=request.body.status;agent.updatedAt=new Date().toISOString();agent.log.push(agent.status==="paused"?"Mission mise en pause.":"Mission remise en attente.");return {agent:safeAgent(agent)};
  });
  app.delete<{Params:{id:string}}>("/api/agents/:id",async(request,reply)=>{
    const agent=agents.get(request.params.id);if(!agent)return reply.code(404).send({error:{code:"NOT_FOUND",message:"Agent introuvable."}});
    if(agent.status==="running")return reply.code(409).send({error:{code:"RUN_ACTIVE",message:"Arrêtez la mission avant de supprimer cet agent."}});
    agents.delete(agent.id);return {deleted:true,id:agent.id};
  });
  return app;
}
