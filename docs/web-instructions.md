# Instalação e reprodução da plataforma

Este guia descreve uma instalação independente da versão acadêmica. Use recursos de sua própria conta. Os domínios `.invalid`, o UUID zerado e os demais marcadores são intencionalmente inoperantes. Não configure a cópia pública com credenciais ou recursos de produção de terceiros.

## 1. Pré-requisitos

- Node.js 20+ e npm; Python 3 com `lxml` apenas para processamento autorizado do XLSX do LEA.
- Contas próprias no Cloudflare, Vercel e Clerk para a implantação em nuvem.
- Arduino IDE com suporte ESP32 para o dispositivo de validação.
- Uma cópia de trabalho sob seu controle. Mantenha credenciais e configuração de implantação em ambiente privado.

```bash
cd web/backend
npm ci
npm test
```

Os testes são locais, usam amostras de teste e não requerem o banco remoto. O pacote Wrangler é instalado por `npm ci`.

## 2. Criar o banco e configurar a API

No diretório `web/backend`, autentique o Wrangler na sua conta e crie um D1:

```bash
npx wrangler login
npx wrangler d1 create tcc-solar-db
```

Edite `wrangler.jsonc` em sua cópia de implantação: substitua `database_id` pelo UUID do banco que acabou de criar (não altere o binding `DB`). Mantenha `database_name` coerente com o nome criado. Escolha um nome de Worker próprio se necessário. A data de compatibilidade original foi preservada.

Antes de disponibilizar dados, configure o Clerk conforme a próxima seção. A origem autorizada deve ser o endereço HTTPS exato do seu frontend (sem barra final); `http://localhost:5173` é mantido como opção de desenvolvimento. Remova origens locais da configuração de uma implantação de produção se não forem necessárias.

## 3. Clerk — autenticação

Crie uma aplicação em sua própria conta Clerk. Na versão avaliada foi usada uma instância de desenvolvimento para testes. Verifique as condições atuais do serviço antes de uma implantação de produção.

1. Habilite a autenticação por nome de usuário e senha. Crie apenas as contas que pretende autorizar; configure as restrições de cadastro diretamente no Clerk. O frontend não oferece formulário de cadastro, mas o controle de acesso efetivo é realizado no backend.
2. Obtenha o domínio/emissor da instância (HTTPS), a Publishable Key e a chave pública PEM de verificação de JWT. **Não utilize a Secret Key do Clerk no navegador.**
3. Em `web/backend/wrangler.jsonc`, substitua `CLERK_ISSUER` pelo emissor da sua instância, sem barra final. Ajuste `ALLOWED_WEB_ORIGINS` com as origens exatas permitidas, separadas por vírgula.
4. Em `web/frontend/login.html`, `medidas.html` e `analise-hist.html`, substitua `SUA_CLERK_PUBLISHABLE_KEY` pela sua chave publicável e `https://seu-clerk.example.invalid` pela origem do SDK Clerk da sua instância, conforme as instruções de integração JavaScript do painel. Preserve a versão do SDK compatível com o código (ClerkJS 6).
5. Obtenha os IDs completos dos usuários que terão acesso e configure `CLERK_ALLOWED_USER_IDS` (separados por vírgula). A chave pública de verificação JWT deve ser configurada em `CLERK_JWT_KEY`, incluindo os delimitadores PEM. Esses campos são lidos do ambiente do Worker.
6. Para reproduzir as condições do TCC, configure, quando disponível, duração máxima da sessão de 24 h, inatividade de 30 min e janela de reverificação de 10 min. Esses recursos dependem do tipo de instância e plano.

Referências: [Clerk — documentação](https://clerk.com/docs) e [preços](https://clerk.com/pricing).

## 4. Tokens dos módulos e publicação do Worker

Gere dois tokens aleatórios distintos (um por módulo), mantendo-os em armazenamento seguro. Execute duas vezes:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Com o UUID e as origens devidamente ajustados, aplique as migrações ao seu banco e publique o Worker. A autenticação falha de modo fechado quando os segredos ainda não estão configurados.

```bash
npm run db:remote
npm run deploy
npx wrangler secret put PANEL_1_TOKEN
npx wrangler secret put PANEL_2_TOKEN
npx wrangler secret put CLERK_JWT_KEY
npx wrangler secret put CLERK_ALLOWED_USER_IDS
```

Forneça os respectivos valores solicitados pelo Wrangler. Nunca cole tokens nos arquivos HTML, no código versionado ou em mensagens públicas. Confira a URL HTTPS publicada. A rota `/api/saude` é pública; com a configuração completa, uma consulta GET de dados sem autenticação deve retornar 401. Uma sessão válida de usuário que não esteja na lista deve receber 403. Não use essas verificações para acessar dados de terceiros.

## 5. Frontend na Vercel

1. Na Vercel, crie um projeto vinculado à sua própria cópia do repositório (preferencialmente privada se contiver configurações específicas). Use a branch `main` desta distribuição.
2. Configure Root Directory como `web/frontend`, Framework Preset como Other, Build Command vazio e Output Directory como `.`. A interface é estática, sem etapa de build.
3. Em `web/frontend/config.js`, substitua a URL de exemplo pela URL base do seu Worker, sem `/api/leituras` e sem barra final. Configure também os três HTMLs conforme a seção Clerk.
4. Confirme a origem HTTPS atribuída pela Vercel e atualize `ALLOWED_WEB_ORIGINS` no Worker. Se necessário, republique o Worker com `npm run deploy`; publique o frontend configurado.
5. Abra o frontend e faça login com uma conta autorizada. Um banco novo não terá registros históricos; isso é esperado.

O link de demonstração no README identifica a instalação do TCC, não o destino para a sua implantação.

## 6. ESP32 — envio de medições simuladas

1. Copie `esp32/medidor/secrets.example.h` para `secrets.h` na mesma pasta (arquivo ignorado pelo Git).
2. Preencha `SERVER_URL` com a URL HTTPS do seu Worker seguida de `/api/leituras`, `WIFI_SSID`, `WIFI_PASSWORD`, `API_TOKEN1` e `API_TOKEN2`. Preserve `MODULE1_ID` e `MODULE2_ID` conforme os identificadores aceitos pela API.
3. Preencha `SERVER_ROOT_CA` com o certificado da autoridade raiz da cadeia HTTPS do seu Worker em formato PEM. Verifique a cadeia com uma fonte confiável; não use `setInsecure()`.
4. Abra `medidor.ino` na Arduino IDE, selecione a placa ESP32 DevKit correspondente e grave. O Monitor Serial opera a 115200 bit/s. Aguarde a conexão Wi-Fi e sincronização NTP; HTTP 201 indica que uma leitura foi criada. O firmware envia dois conjuntos de valores simulados a cada ciclo nominal de 30 s, um por módulo, com dois tokens distintos.

## 7. Execução local

Na pasta `web/backend`, copie `.dev.vars.example` para `.dev.vars` (no Windows, `copy .dev.vars.example .dev.vars`; em Linux/macOS, `cp .dev.vars.example .dev.vars`). Preencha os campos com valores de teste próprios. Configure uma instância Clerk de desenvolvimento e origens compatíveis; a autenticação não é desativada no modo local.

```bash
npm run db:local
npm run dev
```

Em outro terminal, na raiz do repositório, sirva a interface por HTTP:

```bash
python -m http.server 5173 --directory web/frontend
```

Para uso local, ajuste temporariamente `web/frontend/config.js` para `http://localhost:8787` e mantenha a origem `http://localhost:5173` na lista permitida. Abra `http://localhost:5173`. Não publique essa configuração como configuração da instalação em nuvem.

## 8. Dados sintéticos opcionais

Os geradores auxiliares da versão de desenvolvimento foram mantidos. Eles não contêm medições reais e não reproduzem os dados do ensaio de novembro nem do LEA.

Em `web/backend`, com o banco local preparado:

```bash
npm run demo:generate
npm run demo:local
npm run demo:setembro:generate
npm run demo:setembro:local
```

O primeiro gerador cria até três dias recentes de registros fictícios (padrão); o segundo cria 8.640 registros de setembro de 2026. Os arquivos SQL são gerados na pasta `.seed/`. O código atual separa registros de demonstração dos registros enviados pela ESP32. Como o frontend acadêmico mantém os períodos históricos originais e filtros por origem, os dados gerados podem ser consultados pela API autorizada, mas não aparecem necessariamente nas páginas históricas. Para validar o modo Hoje, utilize novos envios do firmware à sua instalação.

Existem comandos equivalentes `demo:remote` e `demo:setembro:remote`. Execute-os somente em seu próprio banco remoto de teste, após conferir os arquivos gerados e o destino configurado. Não execute os comandos contra a infraestrutura do TCC.

## 9. Dados experimentais do LEA

A base original não é distribuída. O procedimento de preparação/importação está em [README-LEA.md](../web/backend/README-LEA.md). A importação original espera exatamente 492.937 linhas, 4.133 blocos e seis partes; não se trata de um importador genérico para qualquer planilha. O frontend de Análise Histórica consulta essa fonte experimental e ficará sem medições em um banco vazio. É necessário obter dados autorizados e, para outros conjuntos/períodos, adaptar os scripts e as restrições de datas separadamente. Não altere dados simulados para apresentá-los como experimentais.

## 10. Manutenção, segurança e cotas

- Nunca versione `secrets.h`, `.dev.vars`, tokens, senhas, planilhas experimentais ou backups. O `.gitignore` ajuda, mas não substitui a revisão antes de cada commit.
- Os arquivos `wrangler.jsonc`, `config.js` e os HTMLs da distribuição usam exemplos. Configure seus recursos em cópia de trabalho controlada; a versão pública deve continuar genérica.
- Faça backup do seu D1 antes de migrações em banco existente. As migrações não são aplicadas automaticamente por um commit no Git.
- O modo Hoje utiliza atualização periódica; o status de comunicação é baseado em POST autenticado recente. A interface e o Worker limitam consultas e reutilizam respostas históricas para reduzir consumo.
- O código mantém os intervalos e restrições avaliados no TCC. Consulte as cotas vigentes de [Workers](https://developers.cloudflare.com/workers/platform/limits/), [D1](https://developers.cloudflare.com/d1/platform/limits/), [D1 Pricing](https://developers.cloudflare.com/d1/platform/pricing/) e [Vercel](https://vercel.com/docs/plans/hobby). Não há garantia de gratuidade para qualquer carga, configuração ou uso futuro.
