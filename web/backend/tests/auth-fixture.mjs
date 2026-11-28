import {generateKeyPairSync,sign} from "node:crypto";
const keys=generateKeyPairSync("rsa",{modulusLength:2048,
 publicKeyEncoding:{type:"spki",format:"pem"},
 privateKeyEncoding:{type:"pkcs8",format:"pem"}});
const ISSUER="https://clerk-test.local";
const ORIGIN="https://frontend.example.invalid";
const userId="user_test_autorizado";
const encode=v=>Buffer.from(JSON.stringify(v)).toString("base64url");
export function tokenFor(user=userId,claims={}){
 const now=Math.floor(Date.now()/1000);
 const head=encode({alg:"RS256",typ:"JWT"});
 const payload=encode({iss:ISSUER,azp:ORIGIN,sub:user,
  sid:"sess_test",iat:now,nbf:now-1,exp:now+3600,...claims});
 const part=head+"."+payload;
 const signature=sign("RSA-SHA256",Buffer.from(part),keys.privateKey).toString("base64url");
 return part+"."+signature;
}
export function testEnv(env={}){
 return {...env,CLERK_ISSUER:ISSUER,CLERK_JWT_KEY:keys.publicKey,
  CLERK_ALLOWED_USER_IDS:userId,ALLOWED_WEB_ORIGINS:ORIGIN};
}
export function authedRequest(input,{token=tokenFor(),origin=ORIGIN}={}){
 const r=new Request(input);
 const headers=new Headers(r.headers);
 headers.set("Authorization","Bearer "+token);
 if(origin)headers.set("Origin",origin);
 return new Request(r,{headers});
}
export function authorizedFetch(worker,request,env){
 const r=new Request(request);
 return worker.fetch(r.method==="GET" && !new URL(r.url).pathname.endsWith("/api/saude")
  ?authedRequest(r) :r,testEnv(env));
}
export const testedOrigin=ORIGIN;
