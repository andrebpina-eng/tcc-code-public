import {spawnSync} from "node:child_process";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";
import {existsSync} from "node:fs";

const raiz=join(dirname(fileURLToPath(import.meta.url)),"..");
const remoto=process.argv.includes("--remote");
const local=process.argv.includes("--local");
if(remoto===local) {
  console.error("Uso: node scripts/importar-setembro.mjs --remote ou --local");
  process.exit(1);
}
const npmCli=process.env.npm_execpath;
const wrangler=join(raiz,"node_modules",".bin",process.platform==="win32"?"wrangler.cmd":"wrangler");
if(!existsSync(wrangler) || !npmCli){
  console.error("Execute pelo npm após instalar as dependências: npm install");
  process.exit(1);
}
for(let i=1;i<=6;i++){
  const nome="setembro-2026-parte-"+String(i).padStart(2,"0")+".sql";
  const arq=join(raiz,".seed",nome);
  if(!existsSync(arq)) {
    console.error("Arquivo não encontrado: "+arq+" — rode npm run demo:setembro:generate");
    process.exit(1);
  }
}
console.log("Importando seis lotes ao D1 "+(remoto?"REMOTO":"LOCAL")+".");
console.log("Registros de demonstração existentes não serão duplicados.");
for(let i=1;i<=6;i++){
  const nome="setembro-2026-parte-"+String(i).padStart(2,"0")+".sql";
  console.log("\nIMPORTAÇÃO "+i+"/6: "+nome);
  // npm-cli.js é executado via Node sem shell; lida com paths contendo espaços no Windows.
  const r=spawnSync(process.execPath,[npmCli,"exec","--","wrangler","d1","execute",
    "DB",remoto?"--remote":"--local","--file=.seed/"+nome],
    {cwd:raiz,stdio:"inherit"});
  if(r.error||r.status!==0){
    console.error("Falha na parte "+i+"; corrigir e repetir o comando é seguro (SQL idempotente).");
    process.exit(r.status||1);
  }
}
console.log("Concluída a importação de setembro de 2026.");
