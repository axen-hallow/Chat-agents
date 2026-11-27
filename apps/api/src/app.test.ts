import {afterAll,beforeAll,describe,expect,it} from "vitest";
import type {FastifyInstance} from "fastify";
import {buildApp} from "./app.js";
describe("Cleo API",()=>{let app:FastifyInstance;beforeAll(async()=>{app=buildApp();await app.ready()});afterAll(async()=>{await app.close()});
it("reports health",async()=>{const r=await app.inject({method:"GET",url:"/health"});expect(r.statusCode).toBe(200);expect(r.json().status).toBe("ok")});
it("rejects chat without credentials",async()=>{const r=await app.inject({method:"POST",url:"/api/chat",payload:{provider:"groq",model:"x",messages:[{role:"user",content:"hi"}]}});expect(r.statusCode).toBe(400)});
it("creates, pauses and deletes an agent",async()=>{const c=await app.inject({method:"POST",url:"/api/agents",payload:{mission:"Étudier le projet"}});expect(c.statusCode).toBe(201);const agent=c.json().agent;const p=await app.inject({method:"PATCH",url:`/api/agents/${agent.id}`,payload:{status:"paused"}});expect(p.json().agent.status).toBe("paused");const d=await app.inject({method:"DELETE",url:`/api/agents/${agent.id}`});expect(d.json().deleted).toBe(true)});
it("rejects empty missions",async()=>{const r=await app.inject({method:"POST",url:"/api/agents",payload:{mission:" "}});expect(r.statusCode).toBe(400)});
});