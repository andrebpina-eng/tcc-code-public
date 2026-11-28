#!/usr/bin/env python3
"""Importador reprodutível da aba Dados_Brutos (sem abrir/alterar o XLSX original).

Uso: python scripts/gerar-lea.py '/caminho/Dados Brutos.xlsx' [--out .seed/lea]
Gera comandos idempotentes por hora e um manifesto de integridade.
Somente bibliotecas padrao mais lxml para leitura XML em streaming.
"""
from __future__ import annotations
import argparse, collections, datetime as dt, hashlib, json, pathlib, sqlite3, sys, zipfile
from lxml import etree

NSEC=1000; STEP=300000; HOUR=3600000; FUSO=10800000
COLS=("Data","Hora","T1","T2","I1","I2","V1","V2","Pot1","Pot2")
DIM=8
START=int(dt.datetime(2026,1,1,3,tzinfo=dt.timezone.utc).timestamp()*1000)
END=int(dt.datetime(2026,7,1,3,tzinfo=dt.timezone.utc).timestamp()*1000)
XMLNS='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'

def iso(ms):
    return dt.datetime.fromtimestamp(ms/1000,dt.timezone.utc).isoformat().replace('+00:00','Z')

def digest(data):return hashlib.sha256(data.encode('utf-8')).hexdigest()

def jsdump(obj):return json.dumps(obj,ensure_ascii=False,separators=(',',':'),allow_nan=False)

def time_ms(day,frac):
    # Excel usa 1899-12-30; horario da aba esta em Fortaleza (UTC-3).
    excel=dt.datetime(1899,12,30,tzinfo=dt.timezone.utc)
    return int(round((excel+dt.timedelta(days=float(day)+float(frac))).timestamp()*1000))+FUSO

def rows_xlsx(p):
    with zipfile.ZipFile(p) as z:
        # O arquivo do projeto possui Dados_Brutos como a primeira aba.
        book=z.read('xl/workbook.xml')
        root=etree.fromstring(book)
        ss=root.find(XMLNS+'sheets')
        if ss[0].get('name')!='Dados_Brutos':
            raise RuntimeError('Dados_Brutos nao e a primeira aba: verifique o mapeamento XLSX antes de importar')
        with z.open('xl/worksheets/sheet1.xml') as fh:
            for _,element in etree.iterparse(fh,events=('end',),tag=XMLNS+'row',huge_tree=True):
                rn=int(element.get('r'))
                values={}
                for c in element.iter(XMLNS+'c'):
                    ref=c.get('r')
                    name=''.join(ch for ch in ref if ch.isalpha())
                    if name in 'ABCDEFGHIJ' and len(name)==1:
                        v=c.find(XMLNS+'v')
                        if v is not None and v.text is not None:values[name]=v.text
                if rn==1:
                    # Cabecalhos sao shared strings, validados por ordem, sem carregar segunda aba.
                    if list(values)!=list('ABCDEFGHIJ'):raise ValueError('Cabecalhos A:J ausentes')
                else:
                    if len(values)!=10:raise ValueError(f'Linha {rn}: falta(m) coluna(s) A:J')
                    ts=time_ms(values['A'],values['B'])
                    if ts<START or ts>=END:raise ValueError(f'Linha {rn}: horario fora de 01/01 a 30/06/2026')
                    # Converte os valores numericos originais do XML sem qualquer recalculo.
                    vec=[float(values[x]) for x in 'CDEFGHIJ']
                    yield rn,[ts,*vec],values
                element.clear()
                while element.getprevious() is not None:del element.getparent()[0]

def stat_add(v,ms,s):
    if s is None:return [v,v,ms,ms,v]
    if v<s[0]:s[0]=v;s[2]=ms
    if v>s[1]:s[1]=v;s[3]=ms
    s[4]+=v
    return s

def new_bin(ms):
    return {'b':ms,'n':0,'ng':[0,0],
        'm':{'all':[None]*DIM,'gen':[None]*DIM},
        'ca':0,'wa':[0.0]*DIM,'cg':[0,0],'wg':[0.0]*DIM}

class Block:
    def __init__(self,start):
        self.start=start;self.rows=[];self.bins={}
    def bucket(self,ms):
        b=(ms//STEP)*STEP
        if b not in self.bins:self.bins[b]=new_bin(b)
        return self.bins[b]
    def add(self,r):
        ts=r[0]; val=r[1:]; self.rows.append(r)
        b=self.bucket(ts);b['n']+=1
        for k,v in enumerate(val):b['m']['all'][k]=stat_add(v,ts,b['m']['all'][k])
        for mod,pk in ((0,6),(1,7)):
            if val[pk]>0:
                b['ng'][mod]+=1
                for k in range(mod,DIM,2):b['m']['gen'][k]=stat_add(val[k],ts,b['m']['gen'][k])
    def add_interval(self,a,z,fa,fb,orig_a=None,orig_z=None):
        if z<=a:return
        orig_a = a if orig_a is None else orig_a
        orig_z = z if orig_z is None else orig_z
        x=a
        while x<z:
            end=min(z,(x//STEP+1)*STEP)
            b=self.bucket(x)
            v0=[u+(w-u)*(x-orig_a)/(orig_z-orig_a) for u,w in zip(fa,fb)]
            v1=[u+(w-u)*(end-orig_a)/(orig_z-orig_a) for u,w in zip(fa,fb)]
            delta=end-x;b['ca']+=delta
            for k in range(DIM):b['wa'][k]+=(v0[k]+v1[k])*0.5*delta
            for mod,pk in ((0,6),(1,7)):
                if fa[pk]>0 and fb[pk]>0:
                    b['cg'][mod]+=delta
                    for k in range(mod,DIM,2):b['wg'][k]+=(v0[k]+v1[k])*0.5*delta
            x=end
    def serialize(self):
        bins=[self.bins[k] for k in sorted(self.bins)]
        for b in bins:
            for name in ('wa','wg'):
                b[name]=[round(x,6) for x in b[name]]
        dados=jsdump(self.rows);faixas=jsdump(bins)
        return dados,faixas

def sql_quoted(txt):return "'"+txt.replace("'","''")+"'"

def make_insert(block):
    dados,faixas=block.serialize()
    value=f"{block.start}, {block.start+HOUR}, {len(block.rows)}, {sql_quoted(digest(dados))}, {sql_quoted(dados)}, {sql_quoted(faixas)}"
    query=("INSERT INTO lea_blocos (inicio_ms, fim_ms, quantidade, sha256_dados, dados_json, faixas_json) "
           f"VALUES ({value}) ON CONFLICT(inicio_ms) DO NOTHING;\n")
    if len(query.encode('utf-8'))>=100000:
        raise ValueError(f'Bloco {iso(block.start)} excedeu 100KB de SQL ({len(query)} bytes). Necessario particionar em meia hora.')
    return query,len(dados.encode()),len(faixas.encode())

def run():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('xlsx',type=pathlib.Path)
    parser.add_argument('--out',type=pathlib.Path,default=pathlib.Path('.seed/lea'))
    args=parser.parse_args();args.out.mkdir(parents=True,exist_ok=True)
    stats=collections.Counter(); month=collections.Counter();ms_first=None;last=None
    parts=[];partnum=0;written=0;blocos=0;maxsql=0;maxrows=0;prev=None;current=None
    def begin_output():
        nonlocal partnum,written
        partnum+=1;written=0
        path=args.out/f'lea-parte-{partnum:02d}.sql';parts.append(path)
        return path.open('w',encoding='utf8')
    out=begin_output()
    try:
        def flush(block):
            nonlocal written,blocos,maxsql,maxrows,out
            if block is None:return
            query,a,b=make_insert(block)
            if written>=750:
                out.close();out=begin_output()
            out.write(query);written+=1;blocos+=1
            stats['bytes_dados']+=a;stats['bytes_faixas']+=b
            maxsql=max(maxsql,len(query.encode()));maxrows=max(maxrows,len(block.rows))
        for rowno,row,raw in rows_xlsx(args.xlsx):
            ts=row[0];hour=((ts-FUSO)//HOUR)*HOUR+FUSO
            if prev and ts<=prev[0]:raise ValueError(f'Linha {rowno}: horario duplicado ou fora de ordem')
            if current is None:current=Block(hour)
            if current.start!=hour:
                prior=current;current=Block(hour)
                # Integra segmentos consecutivos, inclusive cruzando divisao horaria.
                if prev and ts-prev[0]<=1200000:
                    limit=prior.start+HOUR
                    if prev[0]<limit:
                        prior.add_interval(prev[0],min(ts,limit),prev[1:],row[1:],prev[0],ts)
                    if ts>limit:
                        current.add_interval(max(prev[0],limit),ts,prev[1:],row[1:],prev[0],ts)
                flush(prior)
            else:
                if prev and ts-prev[0]<=1200000:
                    current.add_interval(prev[0],ts,prev[1:],row[1:])
            current.add(row)
            if ms_first is None:ms_first=ts
            last=ts;month[iso(ts-FUSO)[:7]]+=1;stats['linhas']+=1
            prev=row
        flush(current)
    finally:out.close()
    manifest={'aba':'Dados_Brutos','arquivo':args.xlsx.name,'linhas':stats['linhas'],
      'registros_modulos':stats['linhas']*2,'blocos':blocos,'partes':len(parts),
      'inicio_utc':iso(ms_first),'fim_utc':iso(last),'max_sql_bytes':maxsql,
      'max_linhas_bloco':maxrows,'meses_locais':dict(sorted(month.items())),
      'bytes_dados_json':stats['bytes_dados'],'bytes_faixas_json':stats['bytes_faixas'],
      'arquivos_sql':[{ 'nome':p.name, 'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'bytes':p.stat().st_size} for p in parts]}
    (args.out/'manifesto.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps({k:v for k,v in manifest.items() if k!='arquivos_sql'},ensure_ascii=False,indent=2))

if __name__=='__main__':run()
