import {mkdir, writeFile} from "node:fs/promises";
import {dirname, join, resolve} from "node:path";
import {fileURLToPath} from "node:url";

// SIMULAÇÃO ACADÊMICA: setembro de 2026, Fortaleza (UTC-03).
const INTERVALO_MIN = 10;
const INICIO = Date.parse("2026-09-01T00:00:00-03:00");
const round=(n,d=3)=>Number(n.toFixed(d));

function valores(dia,minuto,modulo) {
  const h=minuto/60, nascer=5.9+0.18*Math.sin(dia*0.31);
  const por=18.05+0.16*Math.sin(dia*0.28);
  const sol=h>nascer&&h<por?Math.sin(Math.PI*(h-nascer)/(por-nascer))**1.25:0;
  const tempo=0.80+0.16*Math.sin((dia*13+9)*0.75)**2;
  const chuvoso=[5,11,19,25].includes(dia)?0.56:1;
  const n1=(0.09+0.24*Math.sin(dia*0.47)**2)*Math.exp(-Math.pow((h-10.2-0.32*Math.sin(dia*0.63))/0.55,2));
  const n2=(0.08+0.19*Math.sin(dia*0.89)**2)*Math.exp(-Math.pow((h-14.25+0.24*Math.sin(dia*0.41))/0.72,2));
  const irradiacao=Math.max(0,Math.min(1,sol*tempo*chuvoso*(1-n1-n2)));
  const corrente=sol?round(7.9*irradiacao*(modulo===2?0.925:1),3):0;
  const tensao=sol?round((15.8+2.35*sol)*(modulo===2?0.989:1),3):0;
  const temperatura=round(24.3+1.65*Math.sin(dia*0.46)+24*sol+(modulo===2?1.25:0)+1.2*Math.sin(minuto/107),2);
  return {tensao,corrente,temperatura,potencia:round(tensao*corrente,4)};
}

export function gerarSetembro() {
  const leituras=[];
  for(let modulo=1;modulo<=2;modulo++){
    let anterior=null,energia=0;
    for(let dia=1;dia<=30;dia++){
      for(let minuto=0;minuto<1440;minuto+=INTERVALO_MIN){
        const ms=INICIO+(dia-1)*86400000+minuto*60000;
        const v=valores(dia,minuto,modulo);
        if(anterior) energia+=(anterior.potencia+v.potencia)/2*((ms-anterior.instante_ms)/3600000);
        const item={modulo_id:"modulo-"+modulo,timestamp:new Date(ms).toISOString(),
          instante_ms:ms,...v,energia_wh:round(energia,6),simulado:1,origem:"demo"};
        leituras.push(item);anterior=item;
      }
    }
  }
  return leituras;
}

export function gerarSQL(leituras) {
  const colunas="(modulo_id, timestamp, instante_ms, tensao, corrente, temperatura, potencia, energia_wh, simulado, origem)";
  const sql=r=>[
    "INSERT INTO leituras "+colunas,
    "SELECT '"+r.modulo_id+"', '"+r.timestamp+"', "+r.instante_ms+", "+r.tensao+", "+r.corrente+",",
    "  "+r.temperatura+", "+r.potencia+", "+r.energia_wh+", 1, 'demo'",
    "WHERE NOT EXISTS (SELECT 1 FROM leituras WHERE modulo_id='"+r.modulo_id+"'",
    "  AND instante_ms="+r.instante_ms+" AND origem='demo');"
  ].join("\n");
  return ["-- SIMULAÇÃO de setembro/2026, dois módulos 150 W a cada 10 minutos, UTC-3.",
    "-- Apenas insere medições fictícias ausentes; nenhuma medição existente é removida.",
    ...leituras.map(sql),""].join("\n");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const pasta=join(dirname(fileURLToPath(import.meta.url)),"..",".seed");
  await mkdir(pasta,{recursive:true});
  const leituras=gerarSetembro();
  // 6 arquivos de 5 dias: evita uma requisição enorme ao D1.
  for(let parte=0;parte<6;parte++){
    const blocos=leituras.filter(r=>
      Math.floor((r.instante_ms-INICIO)/86400000/5)===parte);
    const arquivo=join(pasta,"setembro-2026-parte-"+String(parte+1).padStart(2,"0")+".sql");
    await writeFile(arquivo,gerarSQL(blocos),"utf8");
    console.log("Parte "+(parte+1)+": "+blocos.length+" medições, "+arquivo);
  }
  console.log("Total: "+leituras.length+" registros simulados de setembro de 2026.");
  console.log("Execute npm run demo:setembro:remote para inserir as 6 partes no D1.");
}
