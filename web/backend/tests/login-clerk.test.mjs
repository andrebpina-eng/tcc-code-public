import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import vm from "node:vm";

const raiz=join(dirname(fileURLToPath(import.meta.url)),"..","..","frontend");
const codigo=readFileSync(join(raiz,"login.js"),"utf8");

async function simularEnvio(clerk){
 const elementos={
  "login-usuario":{value:"admin"},
  "login-senha":{value:"senha-exclusiva-de-teste"},
  "login-aviso":{textContent:""},
  "login-entrar":{disabled:false}
 };
 const eventos={};let redirecionou=null,consultas=0;
 const contexto={
  window:{Clerk:clerk,addEventListener(n,fn){eventos[n]=fn}},
  document:{getElementById(id){
   if(id==="form-login")return {addEventListener(n,fn){eventos["form-"+n]=fn}};
   return elementos[id];
  }},
  TCCAuth:{
   iniciar:async()=>{},
   logado:()=>false,
   conferirAutorizacao:async()=>{consultas++}
  },
  location:{replace(path){redirecionou=path}},
  console
 };
 vm.runInNewContext(codigo,contexto);
 await eventos.DOMContentLoaded();
 await eventos["form-submit"]({preventDefault(){}});
 return {elementos,redirecionou,consultas};
}

test("ClerkJS v6 usa client.signIn.create e ativa sessão",async()=>{
 let criado=null,ativado=null;
 const resultado=await simularEnvio({
  client:{signIn:{async create(args){
   criado={...args};
   return {status:"complete",createdSessionId:"sess_123"};
  }}},
  async setActive({session}){ativado=session}
 });
 assert.deepEqual(criado,{
  identifier:"admin",password:"senha-exclusiva-de-teste",strategy:"password"
 });
 assert.equal(ativado,"sess_123");
 assert.equal(resultado.redirecionou,"./medidas.html");
 assert.equal(resultado.consultas,1);
 assert.equal(resultado.elementos["login-senha"].value,"");
});

test("login com usuário/senha inválidos não libera painel",async()=>{
 const resultado=await simularEnvio({
  client:{signIn:{async create(){throw {errors:[{code:"form_password_incorrect"}]}}}}
 });
 assert.equal(resultado.redirecionou,null);
 assert.equal(resultado.consultas,0);
 assert.equal(resultado.elementos["login-aviso"].textContent,"Usuário ou senha inválidos.");
 assert.equal(resultado.elementos["login-entrar"].disabled,false);
});

test("SDK ainda não pronto mostra erro amigável, não TypeError",async()=>{
 const resultado=await simularEnvio({client:undefined});
 assert.equal(resultado.redirecionou,null);
 assert.match(resultado.elementos["login-aviso"].textContent,/serviço de login ainda não está pronto/);
});

test("API SignInFuture mantém compatibilidade",async()=>{
 let finalizou=false;
 const future={status:"complete",async password(){return {error:null}},
  async finalize(){finalizou=true}};
 const resultado=await simularEnvio({signIn:future});
 assert.equal(finalizou,true);
 assert.equal(resultado.redirecionou,"./medidas.html");
});
