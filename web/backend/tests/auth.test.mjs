import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";
import {authedRequest,testEnv,tokenFor,testedOrigin} from "./auth-fixture.mjs";

const API="https://example.workers.dev";
const noRows={prepare(){throw Error("Consulta ao D1 não deveria ocorrer")}};
function env(){return testEnv({DB:noRows,PANEL_1_TOKEN:"token1",PANEL_2_TOKEN:"token2"})}

test("saúde segue pública; dados rejeitam solicitações sem sessão",async()=>{
 const saude=await worker.fetch(new Request(API+"/api/saude"),env());
 assert.equal(saude.status,200);
 const req=await worker.fetch(new Request(API+"/api/resumo"),env());
 assert.equal(req.status,401);
 const exportar=await worker.fetch(new Request(API+"/api/exportar"),env());
 assert.equal(exportar.status,401);
});
test("JWT RS256 assinado e usuário autorizado acessam identificação",async()=>{
 const req=authedRequest(new Request(API+"/api/auth/me"));
 const r=await worker.fetch(req,env());
 assert.equal(r.status,200);
 assert.equal((await r.json()).userId,"user_test_autorizado");
 assert.equal(r.headers.get("Access-Control-Allow-Origin"),testedOrigin);
});
test("token expirado, emissor errado e origem errada não são aceitos",async()=>{
 const now=Math.floor(Date.now()/1000);
 for(const claims of [
  {exp:now-3600}, {iss:"https://outro.exemplo"}, {azp:"https://malicioso.exemplo"},
  {sid:""}, {iat:now+3600}
 ]){
  const req=authedRequest(new Request(API+"/api/auth/me"),{token:tokenFor(undefined,claims)});
  const resp=await worker.fetch(req,env());
  assert.equal(resp.status,401,JSON.stringify(claims));
 }
});
test("outro usuário assinado, mesmo na mesma instância Clerk, não tem acesso",async()=>{
 const request=authedRequest(new Request(API+"/api/auth/me"),{token:tokenFor("user_nao_autorizado")});
 assert.equal((await worker.fetch(request,env())).status,403);
});
test("falta de configuração da autenticação falha fechado",async()=>{
 const semChave={...env(),CLERK_JWT_KEY:""};
 assert.equal((await worker.fetch(authedRequest(new Request(API+"/api/auth/me")),semChave)).status,503);
});
test("preflight CORS apenas de origem conhecida; ESP32 mantém POST próprio",async()=>{
 const req=new Request(API+"/api/analise",{method:"OPTIONS",
   headers:{Origin:testedOrigin,"Access-Control-Request-Headers":"authorization"}});
 const res=await worker.fetch(req,env());
 assert.equal(res.status,204);
 assert.equal(res.headers.get("Access-Control-Allow-Origin"),testedOrigin);
 assert.match(res.headers.get("Access-Control-Allow-Headers"),/Authorization/);
 const rejected=await worker.fetch(new Request(API+"/api/analise",{method:"OPTIONS",
   headers:{Origin:"https://evil.example"}}),env());
 assert.equal(rejected.status,403);
 const leitura={moduloId:"modulo-1",tensao:15,corrente:3,temperatura:35,simulado:false};
 const fakeDB={prepare(){return{bind(){return{async first(){return null},
   async run(){return{meta:{last_row_id:8}}}}}}}};
 const post=await worker.fetch(new Request(API+"/api/leituras",{method:"POST",
  headers:{Authorization:"Bearer token1","Content-Type":"application/json"},
  body:JSON.stringify(leitura)}),{...env(),DB:fakeDB});
 assert.equal(post.status,201);
});

// Firmware legado: painelId/painel-1 deve ser normalizado para modulo-1.
test("POST de ESP32 legado permanece compatível com modulo-1",async()=>{
 const fakeDB={prepare(sql){
   assert.match(sql,/modulo_id/);
   return {bind(){return{async first(){return null},
     async run(){return{meta:{last_row_id:9}}}}}};
 }};
 const req=new Request(API+"/api/leituras",{method:"POST",
   headers:{Authorization:"Bearer token1","Content-Type":"application/json"},
   body:JSON.stringify({painelId:"painel-1",tensao:17,corrente:3,temperatura:30,simulado:true})});
 const response=await worker.fetch(req,{...env(),DB:fakeDB});
 assert.equal(response.status,201);
 assert.equal((await response.json()).moduloId,"modulo-1");
});

test("POST com JSON nulo ou escalar responde 400, não 500",async()=>{
 for(const valor of [null, 42, "invalido", []]){
  const request=new Request(API+"/api/leituras",{
    method:"POST",
    headers:{"Content-Type":"application/json",Authorization:"Bearer token1"},
    body:JSON.stringify(valor)
  });
  const response=await worker.fetch(request,env());
  assert.equal(response.status,400,JSON.stringify(valor));
 }
});
