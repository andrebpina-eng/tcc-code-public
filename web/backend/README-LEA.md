# Importação experimental LEA (01/01 a 30/06/2026)

A base de dados experimental não integra esta distribuição. O procedimento abaixo documenta a importação realizada no TCC e exige uma cópia da planilha original obtida mediante autorização de seu responsável. Use apenas um banco sob seu controle. A aba `Filtrado` é completamente ignorada.

## 1. Gerar blocos SQL

```bash
cd web/backend
python -m pip install lxml
python scripts/gerar-lea.py "CAMINHO/COMPLETO/Dados Brutos.xlsx" --out .seed/lea
```

O processo produz seis arquivos SQL idempotentes e `manifesto.json`. Um registro representa uma hora de medições simultâneas dos módulos 1 e 2. Guarda o horário UTC e os oito campos originais exatamente como estão em `Dados_Brutos`. Não calcula `Pot1`/`Pot2`, não remove zeros, negativos ou lacunas. Os valores de energia são calculados somente nas consultas/na apresentação a partir da potência original.

## 2. Testar localmente com a base autorizada

```bash
npm install
npm run db:local
npm run lea:import:local
npm test
```

## 3. Gravar no banco remoto

**Obrigatório:** manter o arquivo `.seed/lea/manifesto.json` e os seis arquivos `.sql` intactos. Não executar sem credenciais Wrangler do proprietário do D1.

```bash
npm run lea:import:remote
```

O script **exporta backup do D1 remoto antes de aplicar qualquer migração**, verifica se o arquivo de backup foi gravado e apenas então aplica `0005_lea_blocos.sql` e os seis lotes. Todas as instruções são `INSERT ... ON CONFLICT DO NOTHING`, permitindo repetir a execução após falhas sem criar duplicatas.

Conferência no Wrangler:

```bash
npx wrangler d1 execute DB --remote --command="SELECT COUNT(*) AS blocos, SUM(quantidade) AS linhas FROM lea_blocos"
```

Esperado: `4133` blocos e `492937` linhas, equivalentes a `985874` séries individuais dos módulos.

**Nenhuma alteração na tabela `leituras`**: os POSTs da ESP32 continuam separados das medições reais na tabela `lea_blocos`.

## 4. Publicação

Após confirmar backup, carga e consultas com a API, publique sua instalação conforme o [guia de reprodução](../../docs/web-instructions.md). A atualização de arquivos no Git não aplica automaticamente migrações nem executa o upload SQL. Não versione a planilha, os lotes gerados, os manifestos ou os backups. O importador preservado exige exatamente as contagens do conjunto original (não é um importador genérico). Os testes unitários podem ser executados sem a planilha.

## Formato de armazenamento

- `dados_json`: `[instante_utc_ms, T1, T2, I1, I2, V1, V2, Pot1, Pot2]` por linha original.
- `faixas_json`: resumos por janelas de cinco minutos (`m.all`, `m.gen`, somatórios, extremos e integrais calculadas a partir de `Pot1` e `Pot2`).
- `sha256_dados`: checksum do JSON original para conferência de integridade.

O D1 usa índices existentes/PK dos blocos; o consumo real de linhas escritas e lidas deve ser conferido nas métricas do painel da Cloudflare.
