import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {TextEncoder} from "node:util";
import vm from "node:vm";

const dir=join(dirname(fileURLToPath(import.meta.url)),"..","..","frontend");
const code=readFileSync(join(dir,"exportacao.js"),"utf8");
const win={};
vm.runInNewContext(code,{window:win,TextEncoder,Blob,URL,Date,Uint8Array,DataView,Array,Number,String,Math,setTimeout});
const api=win.TCCExportacao,ms=Date.parse("2026-09-15T12:00:00Z");
const dados=[
 {moduloId:"modulo-1",pontos:[{instanteMs:ms,tensao:17.5,corrente:5,
  temperatura:41,potencia:87.5,quantidade:12,simulado:true,origem:"demo"}]},
 {moduloId:"modulo-2",pontos:[{instanteMs:ms,tensao:16.9,corrente:4.7,
  temperatura:42,potencia:79.43,quantidade:12,simulado:true,origem:"demo"}]}
];
const meta={inicioMs:ms,fimMs:ms+300000,modo:"completo",resolucao:"5min"};
test("CSV em UTF-8, separado por ponto e vírgula e números pt-BR",async()=>{
 const buf=Buffer.from(await api.gerar(dados,"csv",meta).arrayBuffer());
 assert.equal(buf.subarray(0,3).toString("hex"),"efbbbf");
 const text=buf.toString("utf8");
 assert.match(text,/Módulo 1/);
 assert.match(text,/Módulo 2/);
 assert.match(text,/"17,5"/);
 assert.match(text,/2026-09-15 09:00:00/);
 assert.equal(text.trim().split("\r\n").length,3);
});
test("TXT mantém dados e explicação de médias por intervalo",async()=>{
 const text=await api.gerar(dados,"txt",meta).text();
 assert.match(text,/media da potencia medida/);
 assert.match(text,/Módulo 2/);
});
test("XLSX contém ZIP válido e duas planilhas com cabeçalhos e dados",async()=>{
 const buf=Buffer.from(await api.gerar(dados,"xlsx",meta).arrayBuffer());
 assert.equal(buf.readUInt32LE(0),0x04034b50);
 const entradas=[];
 let pos=0;
 while(buf.readUInt32LE(pos)===0x04034b50){
  const tam=buf.readUInt32LE(pos+18),nomeLen=buf.readUInt16LE(pos+26);
  const extraLen=buf.readUInt16LE(pos+28);
  const nome=buf.subarray(pos+30,pos+30+nomeLen).toString("utf8");
  const conteudo=buf.subarray(pos+30+nomeLen+extraLen,pos+30+nomeLen+extraLen+tam);
  entradas.push({nome,xml:conteudo.toString("utf8")});
  pos+=30+nomeLen+extraLen+tam;
 }
 assert.equal(buf.readUInt32LE(pos),0x02014b50);
 assert.equal(buf.readUInt32LE(buf.length-22),0x06054b50);
 // Regressão: valida offsets CRC/tamanhos do diretório central ZIP contra o
 // cabeçalho local. Conferir só as assinaturas não detecta um XLSX ilegível.
 const cdInicio=pos;
 const fimDir=buf.length-22;
 let dir=cdInicio,indice=0;
 while(dir<fimDir){
  assert.equal(buf.readUInt32LE(dir),0x02014b50);
  const n=buf.readUInt16LE(dir+28);
  const extra=buf.readUInt16LE(dir+30);
  const comment=buf.readUInt16LE(dir+32);
  const lo=buf.readUInt32LE(dir+42);
  assert.equal(buf.readUInt32LE(lo),0x04034b50);
  assert.equal(buf.readUInt32LE(dir+16),buf.readUInt32LE(lo+14),"CRC ZIP");
  assert.equal(buf.readUInt32LE(dir+20),buf.readUInt32LE(lo+18),"tamanho comprimido");
  assert.equal(buf.readUInt32LE(dir+24),buf.readUInt32LE(lo+22),"tamanho original");
  assert.equal(n,buf.readUInt16LE(lo+26),"tamanho do nome");
  assert.equal(buf.toString("utf8",dir+46,dir+46+n),
   buf.toString("utf8",lo+30,lo+30+n),"nome");
  dir+=46+n+extra+comment;
  indice++;
 }
 assert.equal(dir,fimDir);
 assert.equal(indice,entradas.length);
 assert.equal(buf.readUInt32LE(buf.length-6),cdInicio,"offset do diretório central no EOCD");
 assert.equal(entradas.length,7); // content-types, rels, workbook, rels, styles, sheet1, sheet2
 const folhas=entradas.filter(x=>x.nome.includes("worksheets/sheet"));
 assert.equal(folhas.length,2);
 assert.match(folhas[0].xml,/Módulo 1/);
 assert.match(folhas[1].xml,/Módulo 2/);
 assert.match(folhas[0].xml,/87.5/);
 assert.match(folhas[0].xml,/pane ySplit="1"/);
 assert.match(entradas.find(x=>x.nome==="xl/styles.xml").xml,/dd\/mm\/yyyy hh:mm:ss/);
});
