import Fastify from "fastify";
import cors from "@fastify/cors";
import type { HealthResponse } from "@cleo/contracts";

type Provider = "openrouter" | "groq" | "gemini";
type ChatMessage = { role: "user" | "assistant" | "system"; content: string };
type Agent = { id: string; name: string; mission: string; status: "waiting" | "running" | "paused" | "complete" | "failed"; createdAt: string; log: string[] };
const agents = new Map<string, Agent>();

const endpoints: Record<Provider, (model: string) => { url: string; headers: (key: string) => Record<string,string>; body: (messages: ChatMessage[]) => unknown }> = {
  openrouter: model => ({ url:"https://openrouter.ai/api/v1/chat/completions", headers:key=>({Authorization:`Bearer ${key}`,"Content-Type":"application/json","HTTP-Referer":"https://cleo.local","X-Title":"Cleo"}), body:messages=>({model,messages,stream:false}) }),
  groq: model => ({ url:"https://api.groq.com/openai/v1/chat/completions", headers:key=>({Authorization:`Bearer ${key}`,"Content-Type":"application/json"}), body:messages=>({model,messages,stream:false}) }),
  gemini: model => ({ url:`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent("__KEY__")}`, headers:()=>({"Content-Type":"application/json"}), body:messages=>({contents:messages.filter(m=>m.role!=="system").map(m=>({role:m.role==="assistant"?"model":"user",parts:[{text:m.content}]})),systemInstruction:{parts:[{text:messages.find(m=>m.role==="system")?.content ?? "You are Cleo, a helpful AI assistant."}]}}) })
};

export function buildApp() {
  const app = Fastify({ logger: process.env.NODE_ENV !== "test", bodyLimit: 2 * 1024 * 1024 });
  void app.register(cors, { origin: process.env.WEB_ORIGIN ?? "http://localhost:5173", methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"] });
  app.get<{ Reply: HealthResponse }>("/health", async () => ({ status:"ok", service:"cleo-api", timestamp:new Date().toISOString() }));

  app.post<{ Body: { provider: Provider; model: string; apiKey: string; messages: ChatMessage[] } }>("/api/chat", async (request, reply) => {
    const {provider,model,apiKey,messages} = request.body ?? {} as never;
    if (!["openrouter","groq","gemini"].includes(provider) || typeof model!=="string" || !model.trim() || typeof apiKey!=="string" || !apiKey.trim() || !Array.isArray(messages) || messages.length===0 || messages.length>80) {
      return reply.code(400).send({error:{code:"INVALID_REQUEST",message:"Fournisseur, modèle, clé et messages sont requis."}});
    }
    if (messages.some(m=>!m || !["user","assistant","system"].includes(m.role) || typeof m.content!=="string" || m.content.length>50000)) return reply.code(400).send({error:{code:"INVALID_MESSAGES",message:"Format des messages invalide."}});
    const config=endpoints[provider](model);
    const url=provider==="gemini"?config.url.replace("__KEY__",encodeURIComponent(apiKey)):config.url;
    try {
      const upstream=await fetch(url,{method:"POST",headers:config.headers(apiKey),body:JSON.stringify(config.body(messages)),signal:AbortSignal.timeout(90000)});
      const data=await upstream.json() as any;
      if(!upstream.ok) return reply.code(upstream.status===401?401:502).send({error:{code:"PROVIDER_ERROR",message:data?.error?.message ?? data?.message ?? "Le fournisseur IA a refusé la requête."}});
      const text=provider==="gemini"?data?.candidates?.[0]?.content?.parts?.map((p:any)=>p.text??"").join(""):data?.choices?.[0]?.message?.content;
      if(typeof text!=="string" || !text) return reply.code(502).send({error:{code:"EMPTY_RESPONSE",message:"Le fournisseur n'a renvoyé aucun texte."}});
      return {message:{role:"assistant",content:text},usage:data.usage ?? null,provider,model};
    } catch (error) {
      request.log.error({err:error},"Provider request failed");
      return reply.code(502).send({error:{code:"PROVIDER_UNAVAILABLE",message:"Impossible de joindre le fournisseur. Vérifiez le réseau et réessayez."}});
    }
  });

  app.get("/api/agents", async () => ({agents:[...agents.values()]}));
  app.post<{Body:{name?:string;mission:string}}>("/api/agents", async (request,reply) => {
    const mission=request.body?.mission?.trim();
    if(!mission || mission.length>4000) return reply.code(400).send({error:{code:"INVALID_MISSION",message:"Une mission de 1 à 4000 caractères est requise."}});
    const id=crypto.randomUUID();
    const agent:Agent={id,name:(request.body.name?.trim()||"Agent de mission").slice(0,60),mission,status:"waiting",createdAt:new Date().toISOString(),log:["Agent créé. En attente d'une exécution connectée."]};
    agents.set(id,agent);
    return reply.code(201).send({agent});
  });
  app.patch<{Params:{id:string};Body:{status:"paused"|"waiting"}}>("/api/agents/:id",async(request,reply)=>{
    const agent=agents.get(request.params.id);
    if(!agent)return reply.code(404).send({error:{code:"NOT_FOUND",message:"Agent introuvable."}});
    if(!["paused","waiting"].includes(request.body?.status))return reply.code(400).send({error:{code:"INVALID_STATUS",message:"Transition non autorisée."}});
    agent.status=request.body.status;agent.log.push(agent.status==="paused"?"Mission mise en pause.":"Mission remise en attente.");
    return {agent};
  });
  app.delete<{Params:{id:string}}>("/api/agents/:id",async(request,reply)=>{
    const agent=agents.get(request.params.id);if(!agent)return reply.code(404).send({error:{code:"NOT_FOUND",message:"Agent introuvable."}});
    agents.delete(agent.id);return {deleted:true,id:agent.id};
  });
  return app;
}
