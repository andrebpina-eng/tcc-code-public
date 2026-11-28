import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
const root=join(dirname(fileURLToPath(import.meta.url)),"..","..","frontend");
const read=name=>readFileSync(join(root,name),"utf8");
test("index envia ao login com usuário, senha, sem formulário de cadastro",()=>{
 assert.match(read("index.html"),/login\.html/);
 const html=read("login.html");
 assert.match(html,/id="login-usuario"/);
 assert.match(html,/id="login-senha"/);
 assert.doesNotMatch(html,/type="email"|Entrar com Google|Criar conta/i);
});
test("as duas páginas exigem sessão e oferecem menu do usuário",()=>{
 for(const nome of ["medidas.html","analise-hist.html"]){
  const html=read(nome);
  for(const id of ["usuario-clerk","usuario-botao","usuario-menu","usuario-sair"])
   assert.ok(html.includes('id="'+id+'"'));
  assert.match(html,/auth\.js/);
  assert.match(html,/class="auth-pendente"/);
 }
 assert.match(read("app.js"),/TCCAuth\.requireAuth\(\)/);
 assert.match(read("analise-hist.js"),/TCCAuth\.requireAuth\(\)/);
 assert.match(read("analise-hist.js"),/TCCAuth\.apiFetch\(/);
 assert.match(read("app.js"),/TCCAuth\.apiFetch\(/);
});
