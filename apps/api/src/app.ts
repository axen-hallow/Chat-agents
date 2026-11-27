import Fastify from "fastify";
import cors from "@fastify/cors";
import { Pool } from "pg";
import type { HealthResponse } from "@cleo/contracts";

type Provider = "openrouter" | "groq" | "gemini";
type ChatMessage = { role: "user" | "assistant" | "system"; content: string };
type AgentStatus = "waiting" | "running" | "paused" | "complete" | "failed";
type Source = { title: string; url: string; snippet: string };
type Agent = { id: string; workspaceId: string; name: string; role: string; mission: string; status: AgentStatus; canSearchWeb: boolean; createdAt: string; updatedAt: string; log: string[]; result?: string; sources?: Source[] };
type PlannedAgent = { name: string; role: string; mission: string; canSearchWeb: boolean };
type Orchestration = { id: string; workspaceId: string; goal: string; status: "planning" | "running" | "complete" | "failed"; plan: PlannedAgent[]; agentIds: string[]; result?: string; log: string[]; createdAt: string; updatedAt: string };
const providerSet = ["openrouter", "groq", "gemini"] as const;
const agents = new Map<string, Agent>();
const orchestrations = new Map<string, Orchestration>();
const keyOf = (workspace: string, id: string) => workspace + ":" + id;
const now = () => new Date().toISOString();
const cleanError = (status: number) => status === 401 ? "Clé API refusée." : status === 429 ? "Limite du fournisseur atteinte. Réessayez plus tard." : "Le fournisseur externe est temporairement indisponible.";
const providerUrl = (provider: Provider, model: string) => provider === "openrouter" ? "https://openrouter.ai/api/v1/chat/completions" : provider === "groq" ? "https://api.groq.com/openai/v1/chat/completions" : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

async function complete(provider: Provider, model: string, key: string, messages: ChatMessage[], signal?: AbortSignal) {
  const gemini = provider === "gemini";
  const headers: Record<string, string> = gemini
    ? { "Content-Type": "application/json", "x-goog-api-key": key }
    : { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(provider === "openrouter" ? { "HTTP-Referer": "https://cleo.local", "X-Title": "Cleo" } : {}) };
  const body = gemini
    ? { contents: messages.filter(m => m.role !== "system").map(m => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })), systemInstruction: { parts: [{ text: messages.find(m => m.role === "system")?.content ?? "You are Cleo." }] } }
    : { model, messages, stream: false };
  const response = await fetch(providerUrl(provider, model), { method: "POST", headers, body: JSON.stringify(body), signal: signal ?? AbortSignal.timeout(90000) });
  const data = await response.json().catch(() => ({})) as any;
  if (!response.ok) { const error = new Error(cleanError(response.status)); (error as any).status = response.status; throw error; }
  const content = gemini ? data?.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? "").join("") : data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) throw new Error("Le fournisseur n'a renvoyé aucun texte.");
  return { content, usage: data.usage ?? null };
}
async function exaSearch(key: string, query: string): Promise<Source[]> {
  const response = await fetch("https://api.exa.ai/search", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify({ query, type: "auto", numResults: 5, contents: { highlights: true } }), signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(response.status === 401 ? "Clé Exa refusée." : "La recherche Exa est temporairement indisponible.");
  const data = await response.json() as any;
  return (data.results ?? []).map((r: any) => ({ title: String(r.title ?? r.url ?? "Source"), url: String(r.url ?? ""), snippet: Array.isArray(r.highlights) ? r.highlights.join("\n") : String(r.text ?? "").slice(0, 1200) })).filter((r: Source) => /^https?:\/\//i.test(r.url));
}
const safeAgent = (a: Agent) => ({ id: a.id, name: a.name, role: a.role, mission: a.mission, status: a.status, canSearchWeb: a.canSearchWeb, createdAt: a.createdAt, updatedAt: a.updatedAt, log: a.log, result: a.result, sources: a.sources });
const safeOrchestration = (o: Orchestration) => ({ ...o });
const parsePlan = (raw: string, allowWebSearch: boolean): PlannedAgent[] => {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("Le planificateur n'a pas renvoyé un plan JSON valide.");
  const parsed = JSON.parse(match[0]) as { agents?: unknown };
  if (!Array.isArray(parsed.agents) || parsed.agents.length < 1) throw new Error("Le planificateur n'a proposé aucune sous-tâche.");
  return parsed.agents.slice(0, 4).map((item: any, index) => {
    if (typeof item?.mission !== "string" || !item.mission.trim()) throw new Error("Une sous-tâche du plan est invalide.");
    return { name: String(item.name ?? `Agent ${index + 1}`).slice(0, 60), role: String(item.role ?? "spécialiste").slice(0, 60), mission: item.mission.trim().slice(0, 4000), canSearchWeb: allowWebSearch && item.canSearchWeb === true };
  });
};

export function buildApp() {
  const app = Fastify({ logger: process.env.NODE_ENV !== "test", bodyLimit: 2 * 1024 * 1024 });
  void app.register(cors, { origin: process.env.WEB_ORIGIN ?? "http://localhost:5173", methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"] });
  const pool = process.env.DATABASE_URL ? new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined, max: 5 }) : null;
  const workspaceFrom = (request: any) => {
    const raw = request.headers["x-cleo-workspace"];
    return typeof raw === "string" && /^[a-zA-Z0-9-]{8,64}$/.test(raw) ? raw : "local";
  };
  const persistAgent = async (a: Agent) => {
    if (pool) await pool.query(`INSERT INTO cleo_agents(id,workspace_id,name,role,mission,status,can_search_web,created_at,updated_at,log,result,sources)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      ON CONFLICT(id) DO UPDATE SET status=EXCLUDED.status,updated_at=EXCLUDED.updated_at,log=EXCLUDED.log,result=EXCLUDED.result,sources=EXCLUDED.sources`,
      [a.id,a.workspaceId,a.name,a.role,a.mission,a.status,a.canSearchWeb,a.createdAt,a.updatedAt,JSON.stringify(a.log),a.result ?? null,JSON.stringify(a.sources ?? [])]);
    else agents.set(keyOf(a.workspaceId,a.id), a);
  };
  const getAgent = async (workspace: string, id: string): Promise<Agent | undefined> => {
    if (!pool) return agents.get(keyOf(workspace,id));
    const { rows } = await pool.query("SELECT * FROM cleo_agents WHERE workspace_id=$1 AND id=$2", [workspace,id]);
    const r = rows[0]; return r ? { id:r.id,workspaceId:r.workspace_id,name:r.name,role:r.role,mission:r.mission,status:r.status,canSearchWeb:r.can_search_web,createdAt:r.created_at.toISOString(),updatedAt:r.updated_at.toISOString(),log:r.log ?? [],...(r.result ? {result:r.result} : {}),...(r.sources?.length ? {sources:r.sources} : {}) } : undefined;
  };
  const listAgents = async (workspace: string): Promise<Agent[]> => {
    if (!pool) return [...agents.values()].filter(a => a.workspaceId===workspace);
    const { rows } = await pool.query("SELECT * FROM cleo_agents WHERE workspace_id=$1 ORDER BY created_at DESC", [workspace]);
    return rows.map((r:any)=>({id:r.id,workspaceId:r.workspace_id,name:r.name,role:r.role,mission:r.mission,status:r.status,canSearchWeb:r.can_search_web,createdAt:r.created_at.toISOString(),updatedAt:r.updated_at.toISOString(),log:r.log??[],...(r.result?{result:r.result}:{}),...(r.sources?.length?{sources:r.sources}:{})}));
  };
  const persistOrchestration = async (o: Orchestration) => {
    if (pool) await pool.query(`INSERT INTO cleo_orchestrations(id,workspace_id,goal,status,plan,agent_ids,result,log,created_at,updated_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(id) DO UPDATE SET status=EXCLUDED.status,plan=EXCLUDED.plan,agent_ids=EXCLUDED.agent_ids,result=EXCLUDED.result,log=EXCLUDED.log,updated_at=EXCLUDED.updated_at`,
      [o.id,o.workspaceId,o.goal,o.status,JSON.stringify(o.plan),o.agentIds,o.result??null,JSON.stringify(o.log),o.createdAt,o.updatedAt]);
    else orchestrations.set(keyOf(o.workspaceId,o.id),o);
  };
  const getOrchestration = async (workspace:string,id:string):Promise<Orchestration|undefined>=>{
    if(!pool)return orchestrations.get(keyOf(workspace,id));
    const {rows}=await pool.query("SELECT * FROM cleo_orchestrations WHERE workspace_id=$1 AND id=$2",[workspace,id]);const r=rows[0];
    return r?{id:r.id,workspaceId:r.workspace_id,goal:r.goal,status:r.status,plan:r.plan??[],agentIds:r.agent_ids??[],...(r.result?{result:r.result}:{}),log:r.log??[],createdAt:r.created_at.toISOString(),updatedAt:r.updated_at.toISOString()}:undefined;
  };
  const listOrchestrations = async (workspace:string):Promise<Orchestration[]>=>{
    if(!pool)return [...orchestrations.values()].filter(o=>o.workspaceId===workspace);
    const {rows}=await pool.query("SELECT * FROM cleo_orchestrations WHERE workspace_id=$1 ORDER BY created_at DESC",[workspace]);
    return rows.map((r:any)=>({id:r.id,workspaceId:r.workspace_id,goal:r.goal,status:r.status,plan:r.plan??[],agentIds:r.agent_ids??[],...(r.result?{result:r.result}:{}),log:r.log??[],createdAt:r.created_at.toISOString(),updatedAt:r.updated_at.toISOString()}));
  };
  const createAgent = async (workspaceId:string, item:PlannedAgent):Promise<Agent>=>{
    const timestamp=now();const a:Agent={id:crypto.randomUUID(),workspaceId,name:item.name,role:item.role,mission:item.mission,status:"waiting",canSearchWeb:item.canSearchWeb,createdAt:timestamp,updatedAt:timestamp,log:["Agent créé par l'orchestrateur."]};
    await persistAgent(a);return a;
  };
  const executeAgent = async (a:Agent,provider:Provider,model:string,apiKey:string,exaApiKey:string|undefined,sharedContext:string)=>{
    a.status="running";a.updatedAt=now();a.log.push("Exécution démarrée.");await persistAgent(a);
    try{
      let sources:Source[]=[];
      if(a.canSearchWeb){if(!exaApiKey)throw new Error("Clé Exa requise pour cet agent autorisé.");sources=await exaSearch(exaApiKey,a.mission);a.sources=sources;a.log.push(`Exa : ${sources.length} source(s) trouvée(s).`);}
      const sourceContext=sources.length?"\n\nSources Exa :\n"+sources.map((s,i)=>`${i+1}. ${s.title}\n${s.url}\n${s.snippet}`).join("\n\n"):"";
      const result=await complete(provider,model,apiKey,[{role:"system",content:`Tu es ${a.name}, rôle : ${a.role}. Exécute uniquement la mission confiée. Distingue faits et hypothèses. Utilise le contexte partagé sans le recopier inutilement. Cite les URL fournies et n'invente pas de sources. Réponds en français.`},{role:"user",content:`MISSION\n${a.mission}\n\nCONTEXTE DES AGENTS PRÉCÉDENTS\n${sharedContext.slice(-18000)}${sourceContext}`}]);
      a.result=result.content;a.status="complete";a.log.push("Mission terminée.");a.updatedAt=now();await persistAgent(a);return result.content;
    }catch(error){a.status="failed";a.log.push((error as Error).message||"Échec de mission.");a.updatedAt=now();await persistAgent(a);throw error;}
  };
  const executeOrchestration = async (o:Orchestration,provider:Provider,model:string,apiKey:string,exaApiKey?:string)=>{
    try{
      o.status="running";o.log.push(`Plan validé : ${o.plan.length} agent(s).`);o.updatedAt=now();await persistOrchestration(o);
      const outputs:string[]=[];
      for(let i=0;i<o.plan.length;i++){
        const item=o.plan[i]!;const a=await createAgent(o.workspaceId,item);o.agentIds.push(a.id);o.log.push(`Agent ${i+1}/${o.plan.length} créé : ${a.name}.`);o.updatedAt=now();await persistOrchestration(o);
        const output=await executeAgent(a,provider,model,apiKey,exaApiKey,outputs.map((x,n)=>`Résultat agent ${n+1}:\n${x}`).join("\n\n"));
        outputs.push(output);o.log.push(`Agent ${a.name} a terminé.`);o.updatedAt=now();await persistOrchestration(o);
      }
      const synthesis=await complete(provider,model,apiKey,[{role:"system",content:"Tu es Cleo, orchestrateur principal. Synthétise les résultats des agents en une réponse cohérente, concrète et en français. Signale les divergences et les points non résolus. Ne prétends pas qu'une action externe a été faite si les agents ne l'ont pas réellement faite."},{role:"user",content:`OBJECTIF INITIAL\n${o.goal}\n\nRÉSULTATS DES AGENTS\n${outputs.map((x,i)=>`AGENT ${i+1}\n${x}`).join("\n\n")}\n\nProduis le livrable final.`}]);
      o.result=synthesis.content;o.status="complete";o.log.push("Synthèse finale terminée.");o.updatedAt=now();await persistOrchestration(o);
    }catch(error){o.status="failed";o.log.push((error as Error).message||"Échec de l'orchestration.");o.updatedAt=now();await persistOrchestration(o);}
  };

  app.addHook("onReady", async()=>{if(pool){
    await pool.query(`CREATE TABLE IF NOT EXISTS cleo_agents(
      id uuid PRIMARY KEY, workspace_id text NOT NULL, name text NOT NULL, role text NOT NULL DEFAULT 'spécialiste',
      mission text NOT NULL, status text NOT NULL, can_search_web boolean NOT NULL DEFAULT false,
      created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL, log jsonb NOT NULL DEFAULT '[]',
      result text, sources jsonb NOT NULL DEFAULT '[]');
      CREATE INDEX IF NOT EXISTS cleo_agents_workspace_created ON cleo_agents(workspace_id,created_at DESC);
      CREATE TABLE IF NOT EXISTS cleo_orchestrations(
      id uuid PRIMARY KEY, workspace_id text NOT NULL, goal text NOT NULL, status text NOT NULL,
      plan jsonb NOT NULL DEFAULT '[]', agent_ids uuid[] NOT NULL DEFAULT '{}', result text,
      log jsonb NOT NULL DEFAULT '[]', created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL);
      CREATE INDEX IF NOT EXISTS cleo_orchestrations_workspace_created ON cleo_orchestrations(workspace_id,created_at DESC);`);
  }});
  app.addHook("onClose", async()=>{await pool?.end();});
  app.get<{Reply:HealthResponse}>("/health",async()=>({status:"ok",service:"cleo-api",timestamp:now(),database:pool?"configured":"memory-only"} as any));
  app.post<{Body:{provider:Provider;model:string;apiKey:string;messages:ChatMessage[]}}>("/api/chat",async(request,reply)=>{
    const {provider,model,apiKey,messages}=request.body??{} as any;
    if(!providerSet.includes(provider)||typeof model!=="string"||!model.trim()||typeof apiKey!=="string"||!apiKey.trim()||!Array.isArray(messages)||!messages.length||messages.length>80)return reply.code(400).send({error:{code:"INVALID_REQUEST",message:"Fournisseur, modèle, clé et messages sont requis."}});
    if(messages.some(m=>!m||!["user","assistant","system"].includes(m.role)||typeof m.content!=="string"||m.content.length>50000))return reply.code(400).send({error:{code:"INVALID_MESSAGES",message:"Format des messages invalide."}});
    try{const result=await complete(provider,model,apiKey,messages);return{message:{role:"assistant",content:result.content},usage:result.usage,provider,model};}
    catch(error){const status=(error as any).status===401?401:(error as any).status===429?429:502;request.log.warn({provider,code:(error as Error).name},"Provider request failed");return reply.code(status).send({error:{code:"PROVIDER_ERROR",message:(error as Error).message||"Impossible de joindre le fournisseur."}});}
  });
  app.get("/api/agents",async(request)=>({agents:(await listAgents(workspaceFrom(request))).map(safeAgent)}));
  app.post<{Body:{name?:string;mission:string;canSearchWeb?:boolean}}>("/api/agents",async(request,reply)=>{
    const mission=request.body?.mission?.trim();if(!mission||mission.length>4000)return reply.code(400).send({error:{code:"INVALID_MISSION",message:"Une mission de 1 à 4000 caractères est requise."}});
    const item={name:(request.body.name?.trim()||"Agent de mission").slice(0,60),role:"spécialiste",mission,canSearchWeb:request.body.canSearchWeb===true};
    const agent=await createAgent(workspaceFrom(request),item);return reply.code(201).send({agent:safeAgent(agent)});
  });
  app.post<{Params:{id:string};Body:{provider:Provider;model:string;apiKey:string;exaApiKey?:string}}>("/api/agents/:id/run",async(request,reply)=>{
    const workspace=workspaceFrom(request);const agent=await getAgent(workspace,request.params.id);if(!agent)return reply.code(404).send({error:{code:"NOT_FOUND",message:"Agent introuvable."}});
    const {provider,model,apiKey,exaApiKey}=request.body??{} as any;
    if(!providerSet.includes(provider)||typeof model!=="string"||!model.trim()||typeof apiKey!=="string"||!apiKey.trim())return reply.code(400).send({error:{code:"MISSING_CREDENTIALS",message:"Configurez un fournisseur, un modèle et sa clé API."}});
    if(agent.canSearchWeb&&!exaApiKey?.trim())return reply.code(400).send({error:{code:"EXA_KEY_REQUIRED",message:"Cet agent est autorisé à utiliser Exa. Ajoutez votre clé Exa."}});
    if(agent.status==="running")return reply.code(409).send({error:{code:"ALREADY_RUNNING",message:"Cette mission est déjà en cours."}});
    try{const result=await executeAgent(agent,provider,model,apiKey,exaApiKey,"");return{agent:safeAgent(agent),result};}
    catch(error){return reply.code(502).send({error:{code:"AGENT_RUN_FAILED",message:(error as Error).message||"La mission a échoué."},agent:safeAgent(agent)});}
  });
  app.post<{Body:{goal:string;provider:Provider;model:string;apiKey:string;exaApiKey?:string;allowWebSearch?:boolean}}>("/api/orchestrations",async(request,reply)=>{
    const {goal,provider,model,apiKey,exaApiKey,allowWebSearch}=request.body??{} as any;
    if(typeof goal!=="string"||!goal.trim()||goal.length>6000)return reply.code(400).send({error:{code:"INVALID_GOAL",message:"Décrivez un objectif de 1 à 6000 caractères."}});
    if(!providerSet.includes(provider)||typeof model!=="string"||!model.trim()||typeof apiKey!=="string"||!apiKey.trim())return reply.code(400).send({error:{code:"MISSING_CREDENTIALS",message:"Configurez un fournisseur, un modèle et sa clé API."}});
    if(allowWebSearch===true&&!exaApiKey?.trim())return reply.code(400).send({error:{code:"EXA_KEY_REQUIRED",message:"Ajoutez votre clé Exa pour autoriser la recherche web."}});
    try{
      const planResponse=await complete(provider,model,apiKey,[{role:"system",content:"Tu es l'orchestrateur de Cleo. Décompose l'objectif en 2 à 4 missions spécialisées et séquentielles. Crée uniquement les agents utiles. Les résultats des agents précédents seront transmis aux suivants. Un agent peut demander la recherche web uniquement si la mission en a réellement besoin et si allowWebSearch vaut true. Réponds exclusivement en JSON valide sous la forme {\"agents\":[{\"name\":\"...\",\"role\":\"...\",\"mission\":\"...\",\"canSearchWeb\":false}]}. Pas de markdown."},{role:"user",content:`Objectif : ${goal}\nallowWebSearch: ${allowWebSearch===true}\nMaximum 4 agents. Chaque mission doit produire un résultat vérifiable.`}]);
      const plan=parsePlan(planResponse.content,allowWebSearch===true);
      const timestamp=now();const orchestration:Orchestration={id:crypto.randomUUID(),workspaceId:workspaceFrom(request),goal:goal.trim(),status:"planning",plan,agentIds:[],log:["Objectif reçu.",`Plan généré avec ${plan.length} agent(s).`],createdAt:timestamp,updatedAt:timestamp};
      await persistOrchestration(orchestration);
      void executeOrchestration(orchestration,provider,model,apiKey,exaApiKey);
      return reply.code(202).send({orchestration:safeOrchestration(orchestration)});
    }catch(error){return reply.code(502).send({error:{code:"PLANNING_FAILED",message:(error as Error).message||"Impossible de planifier cette mission."}});}
  });
  app.get("/api/orchestrations",async(request)=>({orchestrations:await listOrchestrations(workspaceFrom(request))}));
  app.get<{Params:{id:string}}>("/api/orchestrations/:id",async(request,reply)=>{
    const o=await getOrchestration(workspaceFrom(request),request.params.id);if(!o)return reply.code(404).send({error:{code:"NOT_FOUND",message:"Orchestration introuvable."}});
    const related=await Promise.all(o.agentIds.map(id=>getAgent(o.workspaceId,id)));return{orchestration:o,agents:related.filter(Boolean).map(a=>safeAgent(a!))};
  });
  app.patch<{Params:{id:string};Body:{canSearchWeb?:boolean}}>("/api/agents/:id/permissions",async(request,reply)=>{
    const agent=await getAgent(workspaceFrom(request),request.params.id);if(!agent)return reply.code(404).send({error:{code:"NOT_FOUND",message:"Agent introuvable."}});
    if(agent.status==="running")return reply.code(409).send({error:{code:"RUN_ACTIVE",message:"Impossible de modifier les permissions pendant une exécution."}});
    agent.canSearchWeb=request.body?.canSearchWeb===true;agent.updatedAt=now();agent.log.push(agent.canSearchWeb?"Permission Exa accordée.":"Permission Exa révoquée.");await persistAgent(agent);return{agent:safeAgent(agent)};
  });
  app.patch<{Params:{id:string};Body:{status:"paused"|"waiting"}}>("/api/agents/:id",async(request,reply)=>{
    const agent=await getAgent(workspaceFrom(request),request.params.id);if(!agent)return reply.code(404).send({error:{code:"NOT_FOUND",message:"Agent introuvable."}});
    if(!["paused","waiting"].includes(request.body?.status))return reply.code(400).send({error:{code:"INVALID_STATUS",message:"Transition non autorisée."}});
    if(agent.status==="running")return reply.code(409).send({error:{code:"RUN_ACTIVE",message:"Impossible de modifier le statut pendant une exécution."}});
    agent.status=request.body.status;agent.updatedAt=now();agent.log.push(agent.status==="paused"?"Mission mise en pause.":"Mission remise en attente.");await persistAgent(agent);return{agent:safeAgent(agent)};
  });
  app.delete<{Params:{id:string}}>("/api/agents/:id",async(request,reply)=>{
    const agent=await getAgent(workspaceFrom(request),request.params.id);if(!agent)return reply.code(404).send({error:{code:"NOT_FOUND",message:"Agent introuvable."}});
    if(agent.status==="running")return reply.code(409).send({error:{code:"RUN_ACTIVE",message:"Arrêtez la mission avant de supprimer cet agent."}});
    if(pool) await pool.query("DELETE FROM cleo_agents WHERE workspace_id=$1 AND id=$2",[agent.workspaceId,agent.id]);else agents.delete(keyOf(agent.workspaceId,agent.id));
    return{deleted:true,id:agent.id};
  });
  return app;
}