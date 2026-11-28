// Importa SQL idempotente gerado por gerar-lea.py.
// NUNCA altera ou remove registros da tabela leituras.
// remoto: exporta backup do D1 antes da primeira migracao ou escrita.
import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,readFileSync,statSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const raiz=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const remoto=process.argv.includes('--remote');
const local=process.argv.includes('--local');
if(remoto===local)throw Error('Use --remote OU --local.');
const pasta=resolve(raiz,'.seed','lea');
const manifesto=JSON.parse(readFileSync(join(pasta,'manifesto.json'),'utf8'));
if(manifesto.linhas!==492937||manifesto.blocos!==4133||manifesto.partes!==6)
  throw Error('Manifesto inesperado; confira a versao da planilha antes de executar.');
const npmCli=process.env.npm_execpath;
if(!npmCli||!existsSync(join(raiz,'node_modules','.bin',process.platform==='win32'?'wrangler.cmd':'wrangler')))
  throw Error('Execute npm install e use npm run lea:import:local ou lea:import:remote.');
function wrangler(args){
  console.log('wrangler',...args.map(a=>a.startsWith('--command')?'--command=SQL':a));
  const r=spawnSync(process.execPath,[npmCli,'exec','--','wrangler',...args],
    {cwd:raiz,stdio:'inherit'});
  if(r.error||r.status!==0)throw Error(`Comando Wrangler falhou (status ${r.status||'indefinido'}). Importacao interrompida.`);
}
for(const file of manifesto.arquivos_sql){
  const path=join(pasta,file.nome);
  if(!existsSync(path)||statSync(path).size!==file.bytes)throw Error('Arquivo SQL ausente ou incompleto: '+file.nome);
}
const mode=remoto?'--remote':'--local';
if(remoto){
  const now=new Date().toISOString().replaceAll(':','-').replaceAll('.','-');
  const dir=resolve(raiz,'.backup');mkdirSync(dir,{recursive:true});
  const output=join(dir,'d1-antes-lea-'+now+'.sql');
  console.log('\nBackup remoto obrigatorio:',output);
  wrangler(['d1','export','DB','--remote','--output='+output]);
  if(!existsSync(output)||statSync(output).size<100)
    throw Error('Backup nao foi gerado corretamente; importacao cancelada.');
  console.log('Backup conferido:',statSync(output).size,'bytes');
}
wrangler(['d1','migrations','apply','DB',mode]);
for(const file of manifesto.arquivos_sql){
  console.log('Importando',file.nome);
  wrangler(['d1','execute','DB',mode,'--file='+join('.seed','lea',file.nome)]);
}
console.log('\nVerificacao de contagem:');
wrangler(['d1','execute','DB',mode,'--command=SELECT COUNT(*) AS blocos, SUM(quantidade) AS linhas FROM lea_blocos']);
console.log('Esperado: 4.133 blocos e 492.937 linhas experimentais.');
console.log('Verifique o tamanho e as cotas em Cloudflare > D1 > Metrics > Row Metrics.');
