/* Exportação local do TCC: CSV, texto e XLSX (OOXML/ZIP sem dependências externas).
 * A API fornece as leituras paginadas; somente o navegador cria o arquivo.
 * As médias por faixa são calculadas pelo D1 sobre as medições disponíveis,
 * e não incluem registros sintéticos para horários sem dados.
 */
(()=>{
"use strict";
const FUSO_MS=3*3600000;
const NOMES={"modulo-1":"Módulo 1","modulo-2":"Módulo 2"};
const CABECALHO=["Módulo","Data/hora (Fortaleza UTC-3)","Tensão (V)","Corrente (A)",
  "Temperatura (°C)","Potência (W)","Amostras","Origem","Simulado"];
const encoder=new TextEncoder();
const xesc=v=>String(v).replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[ch]));
function horario(ms){
 const dt=new Date(ms-FUSO_MS).toISOString();
 return dt.slice(0,10)+" "+dt.slice(11,19);
}
function linha(modulo,p){
 return [NOMES[modulo]||modulo,horario(p.instanteMs),p.tensao,p.corrente,
   p.temperatura,p.potencia,p.quantidade,p.origem||"desconhecida",
   p.simulado===null?"Misto":p.simulado?"Sim":"Não"];
}
function itens(dados){
 return dados.flatMap(d=>d.pontos.map(p=>linha(d.moduloId,p)));
}
const fix=v=>typeof v==="number"?String(Number(v.toFixed(6))).replace(".",","):String(v);
function csvSeguro(v){
 let text=fix(v);
 // Excel não deve interpretar textos potencialmente externos como fórmulas.
 if(/^[=+\-@\t\r]/.test(text)&&typeof v!=="number")text="'"+text;
 return '"'+text.replace(/"/g,'""')+'"';
}
function csv(dados){
 const linhas=[CABECALHO.map(csvSeguro).join(";")];
 for(const l of itens(dados))linhas.push(l.map(csvSeguro).join(";"));
 return new Blob(["\ufeff",linhas.join("\r\n")+"\r\n"],{type:"text/csv;charset=utf-8"});
}
function txt(dados,meta){
 const linhas=[
  "# TCC - Monitoramento fotovoltaico - exportacao de medicoes",
  "# Periodo UTC-3: "+horario(meta.inicioMs)+" ate "+horario(meta.fimMs-60000),
  "# Resolucao: "+meta.resolucao+"; filtro: "+meta.modo,
  "# Valores de intervalos agregados: medias aritmeticas das amostras coletadas.",
  "# Potencia agregada = media da potencia medida/calculada em cada amostra; nao media(V)*media(I).",
  CABECALHO.join("\t")
 ];
 for(const l of itens(dados))linhas.push(l.join("\t"));
 return new Blob([linhas.join("\n")+"\n"],{type:"text/plain;charset=utf-8"});
}

// Implementação mínima de ZIP STORE, válida em Excel/LibreOffice, sem biblioteca remota.
// Mantém o processamento exclusivamente no navegador e não utiliza CPU do Worker.
const crcTable=Array.from({length:256},(_,n)=>{
 let c=n;for(let k=0;k<8;k++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;return c>>>0;
});
function crc32(bytes){
 let v=0xffffffff;for(const b of bytes)v=crcTable[(v^b)&255]^(v>>>8);
 return (v^0xffffffff)>>>0;
}
function zip(arquivos){
 const locais=[],centrais=[];let offset=0;
 for(const [nome,corpo] of arquivos){
  const n=encoder.encode(nome),d=encoder.encode(corpo),crc=crc32(d);
  const local=new Uint8Array(30+n.length+d.length);
  const a=new DataView(local.buffer);
  a.setUint32(0,0x04034b50,true);a.setUint16(4,20,true);a.setUint16(6,0x0800,true);
  a.setUint16(8,0,true);a.setUint16(12,0x0021,true);
  a.setUint32(14,crc,true);a.setUint32(18,d.length,true);a.setUint32(22,d.length,true);
  a.setUint16(26,n.length,true);local.set(n,30);local.set(d,30+n.length);
  const central=new Uint8Array(46+n.length),b=new DataView(central.buffer);
  b.setUint32(0,0x02014b50,true);b.setUint16(4,20,true);b.setUint16(6,20,true);
  // Diretório central ZIP: hora(12), data(14), CRC(16), tamanhos(20 e 24).
  // Esses offsets devem corresponder aos campos do cabeçalho local. Antes,
  // os campos eram deslocados 2 bytes e o XLSX ficava ilegível.
  b.setUint16(8,0x0800,true);b.setUint16(12,0,true);b.setUint16(14,0x0021,true);
  b.setUint32(16,crc,true);b.setUint32(20,d.length,true);b.setUint32(24,d.length,true);
  b.setUint16(28,n.length,true);b.setUint32(42,offset,true);central.set(n,46);
  locais.push(local);centrais.push(central);offset+=local.length;
 }
 const centralSize=centrais.reduce((s,a)=>s+a.length,0);
 const final=new Uint8Array(22),dv=new DataView(final.buffer);
 dv.setUint32(0,0x06054b50,true);dv.setUint16(8,arquivos.length,true);
 dv.setUint16(10,arquivos.length,true);dv.setUint32(12,centralSize,true);
 dv.setUint32(16,offset,true);
 return new Blob([...locais,...centrais,final],{
  type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
 });
}
const xmlCab='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
function coluna(i){let s="";for(i++;i;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;}
function textoCell(ref,value,style=0){
 return '<c r="'+ref+'"'+(style?' s="'+style+'"':'')+' t="inlineStr"><is><t>'+
  xesc(value)+'</t></is></c>';
}
function numeroCell(ref,v,style=0){
 if(typeof v!=="number"||!Number.isFinite(v))return textoCell(ref,"",style);
 return '<c r="'+ref+'"'+(style?' s="'+style+'"':'')+'><v>'+v+'</v></c>';
}
function sheetXML(modulo,pontos){
 const cols=[18,23,16,16,19,17,12,16,13],parts=[
  xmlCab+'<worksheet xmlns="'+NS+'"><sheetViews><sheetView workbookViewId="0">'+
  '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'+
  '</sheetView></sheetViews><cols>',
  ...cols.map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>'),
  '</cols><sheetData><row r="1">'
 ];
 CABECALHO.forEach((v,i)=>parts.push(textoCell(coluna(i)+"1",v,1)));
 parts.push('</row>');
 for(let i=0;i<pontos.length;i++){
  const p=pontos[i],row=i+2;
  const serial=(p.instanteMs-FUSO_MS-Date.UTC(1899,11,30))/86400000;
  parts.push('<row r="'+row+'">');
  const values=[NOMES[modulo],serial,p.tensao,p.corrente,p.temperatura,p.potencia,
   p.quantidade,p.origem||"desconhecida",p.simulado===null?"Misto":p.simulado?"Sim":"Não"];
  values.forEach((v,j)=>{
   const ref=coluna(j)+row;
   parts.push(j===1?numeroCell(ref,v,2):
    typeof v==="number"?numeroCell(ref,v):textoCell(ref,v));
  });
  parts.push('</row>');
 }
 parts.push('</sheetData></worksheet>');
 return parts.join("");
}
function xlsx(dados){
 if(!dados.length||dados.length>2)throw Error("Quantidade de módulos inválida");
 const arquivos=[];
 const sobre='http://schemas.openxmlformats.org/package/2006/content-types';
 arquivos.push(["[Content_Types].xml",xmlCab+
  '<Types xmlns="'+sobre+'">'+
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'+
  '<Default Extension="xml" ContentType="application/xml"/>'+
  '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+
  '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'+
  dados.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join("")+'</Types>']);
 arquivos.push(["_rels/.rels",xmlCab+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'+
  '</Relationships>']);
 arquivos.push(["xl/workbook.xml",xmlCab+'<workbook xmlns="'+NS+'" xmlns:r="'+REL+'"><sheets>'+
  dados.map((d,i)=>'<sheet name="'+xesc(NOMES[d.moduloId])+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join("")+
  '</sheets></workbook>']);
 arquivos.push(["xl/_rels/workbook.xml.rels",xmlCab+
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
  dados.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+REL+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join("")+
  '<Relationship Id="rId'+(dados.length+1)+'" Type="'+REL+'/styles" Target="styles.xml"/></Relationships>']);
 arquivos.push(["xl/styles.xml",xmlCab+'<styleSheet xmlns="'+NS+'">'+
  '<numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy hh:mm:ss"/></numFmts>'+
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>'+
  '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>'+
  '<fills count="3"><fill><patternFill patternType="none"/></fill>'+
  '<fill><patternFill patternType="gray125"/></fill>'+
  '<fill><patternFill patternType="solid"><fgColor rgb="FF18334D"/><bgColor indexed="64"/></patternFill></fill></fills>'+
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'+
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'+
  '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'+
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>'+
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>'+
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'+ 
  '</styleSheet>']);
 dados.forEach((d,i)=>arquivos.push(["xl/worksheets/sheet"+(i+1)+".xml",sheetXML(d.moduloId,d.pontos)]));
 return zip(arquivos);
}
function gerar(dados,formato,metadados){
 const total=dados.reduce((s,d)=>s+d.pontos.length,0);
 if(total>50000)throw Error("Exportação maior que 50 mil linhas; reduza o período.");
 if(formato==="csv")return csv(dados);
 if(formato==="txt")return txt(dados,metadados);
 if(formato==="xlsx")return xlsx(dados);
 throw Error("Formato não suportado");
}
function baixar(blob,nome){
 const url=URL.createObjectURL(blob),link=document.createElement("a");
 link.href=url;link.download=nome;document.body.appendChild(link);link.click();link.remove();
 setTimeout(()=>URL.revokeObjectURL(url),60000);
}
window.TCCExportacao={gerar,baixar,horario};
})();
