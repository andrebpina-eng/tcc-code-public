# Monitoramento fotovoltaico — código-fonte do TCC

Código-fonte associado ao trabalho **Desenvolvimento de uma plataforma web integrada a um dispositivo embarcado IoT para monitoramento de módulos fotovoltaicos**, de André Braga Pina, desenvolvido no curso de Engenharia Elétrica da Universidade Federal do Ceará (UFC), em 2026.

Esta edição foi preparada a partir do snapshot final do repositório de desenvolvimento (`8ca19cb`). As configurações específicas da infraestrutura do autor foram substituídas por exemplos; o firmware, as rotinas de processamento, a interface e as migrações foram preservados. As amostras dos testes foram adequadas para publicação. Não é necessário acessar a infraestrutura original para reproduzir a implementação.

**Plataforma de demonstração do TCC:** [acesso à plataforma web](https://tcc-code-frontend.vercel.app/). O acesso às medições depende de autorização do responsável. O endereço não é uma API de uso público e não deve ser usado para enviar registros de outras instalações.

## Arquitetura

Uma ESP32 DevKit V1 gera valores simulados de tensão, corrente e temperatura de dois módulos fotovoltaicos a cada 30 segundos. O firmware envia duas requisições HTTPS POST autenticadas por ciclo. O Cloudflare Workers recebe, valida e processa as medições, armazenadas no Cloudflare D1. O frontend estático (HTML, CSS e JavaScript) é hospedado na Vercel; a autenticação e o gerenciamento de sessões são realizados pelo Clerk.

O dispositivo de validação não utiliza sensores físicos. Os dados experimentais do laboratório foram coletados previamente por outro sistema e importados separadamente. A solução não inclui integração direta com a instrumentação existente do LEA.

## Funcionalidades

- **Medidas:** acompanhamento dos envios da ESP32 no dia atual, seleção de horário, indicadores, gráficos e status de comunicação. Também permite consultar o período experimental do LEA (01/01 a 30/06/2026) e o período do ensaio simulado (12 a 20/11/2026).
- **Análise Histórica:** consulta dos dados experimentais por intervalo, comparação dos módulos, estatísticas, energia elétrica acumulada, gráficos com zoom e seleção de registros com geração positiva.
- **Exportação:** XLSX, CSV e TXT, em resolução original (até 1 dia), médias de 1 minuto (até 7 dias) ou de 5 minutos (até 31 dias).
- **Controle de acesso:** sessões do Clerk, verificação de JWT RS256 e lista de usuários autorizados; tokens independentes por módulo para escrita pela ESP32.

Os intervalos históricos fixos foram mantidos conforme a versão acadêmica. Uma instalação vazia não terá as medições históricas do TCC. O modo Hoje pode ser utilizado com novos envios da própria ESP32; os geradores auxiliares produzem dados fictícios, mas não reproduzem os conjuntos históricos originais nem preenchem necessariamente os modos históricos da interface.

## Organização

| Caminho | Conteúdo |
|---|---|
| `esp32/medidor/medidor.ino` | Firmware de validação |
| `esp32/medidor/secrets.example.h` | Modelo de configuração local da ESP32 |
| `esp32/tests/` | Teste auxiliar do GPIO |
| `web/backend/src/` | API, autenticação e processamento do LEA |
| `web/backend/migrations/` | Migrações SQL do banco |
| `web/backend/scripts/` | Geração de dados fictícios e processamento/importação |
| `web/backend/tests/` | Testes automatizados com dados de teste |
| `web/frontend/` | Interface web estática |
| `docs/` | Instruções de reprodução e uso do Git |

## Executar os testes

Requer Node.js 20 ou superior. Na raiz do repositório:

```bash
cd web/backend
npm test
```

Os testes usam o executor nativo do Node.js e não requerem credenciais, conexão com os serviços em nuvem nem a planilha do LEA. Para executar o Wrangler e publicar uma instalação própria, instale também as dependências com `npm ci`.

## Reproduzir a plataforma

Siga o [guia de instalação e configuração](docs/web-instructions.md). Crie seus próprios recursos no Cloudflare, Clerk e Vercel; substitua os marcadores de configuração. Não publique senhas, tokens ou arquivos de configuração contendo credenciais. O guia diferencia o uso local da publicação remota.

## API

| Método | Rota | Finalidade |
|---|---|---|
| GET | `/api/saude` | Verificação pública de disponibilidade |
| GET | `/api/auth/me` | Verificação do acesso do usuário autenticado |
| GET | `/api/resumo` | Últimas leituras |
| GET | `/api/leituras` | Consulta das medições |
| GET | `/api/leituras-dia` | Série diária e energia |
| GET | `/api/dias-simulados` | Datas simuladas disponíveis na API |
| GET | `/api/status` | Estado de comunicação dos módulos |
| GET | `/api/analise` | Estatísticas e séries históricas |
| GET | `/api/analise/serie` | Série histórica para zoom |
| GET | `/api/exportar` | Exportação paginada |
| POST | `/api/leituras` | Recepção de medições |

Exceto `/api/saude`, as rotas GET da API exigem uma sessão autorizada. O POST utiliza o token do módulo. O backend calcula potência a partir de tensão e corrente nas leituras da ESP32, preservando a potência original nos registros importados do LEA.

## Dados experimentais e reprodução

Os dados experimentais utilizados na validação da plataforma são provenientes de uma pesquisa de doutorado desenvolvida no Laboratório de Energias Alternativas (LEA) da UFC. **A planilha, os registros individuais, os arquivos SQL de carga, os manifestos e os backups do banco não integram este repositório.** A disponibilização do código não constitui autorização de acesso ou redistribuição desses dados.

Os scripts originais de preparação e importação foram preservados para documentação e reprodução autorizada. O procedimento e as restrições específicas do conjunto original estão descritos em [web/backend/README-LEA.md](web/backend/README-LEA.md). Os testes não dependem da base experimental. Os geradores de demonstração são exclusivamente sintéticos.

## Limitações

A implementação foi desenvolvida e avaliada no escopo do TCC. A instância do Clerk utilizada na validação foi de desenvolvimento; condições e limites dos planos gratuitos devem ser verificados antes de uma implantação em produção. O código não constitui garantia de disponibilidade contínua, segurança em qualquer configuração ou validação metrológica dos sensores. Não há credenciais de acesso à plataforma nesta distribuição.

## Autoria e contato

André Braga Pina — Engenharia Elétrica, Universidade Federal do Ceará (UFC). Para informações sobre o trabalho ou solicitação de acesso à plataforma, entre em contato pelo e-mail divulgado no TCC.

## Licença

O código-fonte e a documentação de autoria própria disponibilizados neste repositório estão licenciados sob a **MIT License**, conforme o arquivo [LICENSE](LICENSE). As imagens `web/frontend/images/modulo-1.jpg` e `web/frontend/images/modulo-2.jpg` foram elaboradas por André Braga Pina. As imagens não são abrangidas pela licença do código-fonte.

A licença MIT não abrange os dados experimentais do LEA, as marcas, os serviços ou os materiais de terceiros. As bibliotecas e demais componentes de terceiros permanecem sujeitos às respectivas licenças e condições de utilização. A licença não concede acesso à infraestrutura ou aos dados da plataforma de demonstração.
