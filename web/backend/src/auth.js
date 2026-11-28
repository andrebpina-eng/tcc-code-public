// Proteção das rotas de leitura com o JWT RS256 emitido pelo Clerk.
// A ESP32 continua usando exclusivamente PANEL_1_TOKEN / PANEL_2_TOKEN.
const chavesImportadas=new Map();
function base64url(b64) {
  if (!/^[A-Za-z0-9_-]+$/.test(b64)) throw new Error("JWT malformado");
  return Uint8Array.from(atob(b64.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(b64.length/4)*4,"=")),ch=>ch.charCodeAt(0));
}
function json64(str){return JSON.parse(new TextDecoder().decode(base64url(str)))}
function origens(env){
  return String(env.ALLOWED_WEB_ORIGINS||"").split(",").map(x=>x.trim()).filter(Boolean);
}
export function corsPermitido(request,env){
  const origem=request.headers.get("Origin");
  return origem&&origens(env).includes(origem)?origem:null;
}
async function chavePublica(pem) {
  if(chavesImportadas.has(pem))return chavesImportadas.get(pem);
  const b64=pem.replace(/-----BEGIN PUBLIC KEY-----|-----END PUBLIC KEY-----|\s/g,"");
  const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
  const chave=await crypto.subtle.importKey("spki",bytes,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["verify"]);
  chavesImportadas.set(pem,chave);
  return chave;
}
export async function verificarSessao(request,env){
  const emissor=String(env.CLERK_ISSUER||"").replace(/\/$/,"");
  const pem=env.CLERK_JWT_KEY;
  const autorizados=String(env.CLERK_ALLOWED_USER_IDS||"").split(",").map(s=>s.trim()).filter(Boolean);
  const origins=origens(env);
  if(!emissor.startsWith("https://")||!pem?.includes("BEGIN PUBLIC KEY")||
    !autorizados.length||!origins.length)
    return {ok:false,status:503,erro:"Autenticação não configurada"};
  const bearer=request.headers.get("Authorization")||"";
  if(!/^Bearer [A-Za-z0-9._-]+$/.test(bearer)||bearer.length>16000)
    return {ok:false,status:401,erro:"Faça login para acessar os dados"};
  try{
    const jwt=bearer.slice(7),partes=jwt.split(".");
    if(partes.length!==3)throw Error("JWT incompleto");
    const cab=json64(partes[0]),payload=json64(partes[1]);
    if(cab.alg!=="RS256")throw Error("Algoritmo inválido");
    const k=await chavePublica(pem);
    const dados=new TextEncoder().encode(partes[0]+"."+partes[1]);
    const ok=await crypto.subtle.verify("RSASSA-PKCS1-v1_5",k,base64url(partes[2]),dados);
    if(!ok)throw Error("Assinatura inválida");
    const agora=Math.floor(Date.now()/1000),margem=30;
    if(payload.iss!==emissor||!origins.includes(payload.azp)||
      !Number.isInteger(payload.exp)||payload.exp<=agora-margem||
      (payload.nbf!==undefined&&payload.nbf>agora+margem)||
      !Number.isInteger(payload.iat)||payload.iat>agora+margem||
      typeof payload.sid!=="string"||!payload.sid||
      typeof payload.sub!=="string"||!payload.sub)
      throw Error("Claims inválidas");
    if(!autorizados.includes(payload.sub))
      return {ok:false,status:403,erro:"Usuário não autorizado"};
    return {ok:true,userId:payload.sub};
  }catch{
    return {ok:false,status:401,erro:"Sessão inválida ou expirada"};
  }
}
