#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <esp_system.h>
#include <math.h>
#include <string.h>
#include <time.h>
#include "secrets.h"

namespace {
constexpr uint8_t PINO_LED_WIFI = 2;             // D2 / LED azul integrado
constexpr uint32_t INTERVALO_LEITURA_MS = 30000UL;
constexpr uint32_t INTERVALO_RECONEXAO_MS = 10000UL;
constexpr uint32_t INTERVALO_PISCA_MS = 500UL;
constexpr uint32_t INTERVALO_AVISO_MS = 10000UL;
constexpr uint16_t TIMEOUT_HTTP_MS = 7000;

constexpr float PI_F = 3.14159265358979323846f;
constexpr float NASCER_SOL_H = 5.5f;             // aproximacao: 05:30
constexpr float POR_SOL_H = 18.0f;               // aproximacao: 18:00
constexpr float POTENCIA_MAX_W = 150.0f;
constexpr float TENSAO_MP_V = 18.1f;
constexpr float CORRENTE_MP_A = 8.30f;
constexpr float TENSAO_OC_V = 22.3f;
constexpr float CORRENTE_SC_A = 8.87f;
constexpr time_t EPOCH_MINIMO = 1735689600;      // 01/01/2025 UTC

struct MedicaoModulo {
  float temperaturaC;
  float correnteA;
  float tensaoV;
};

uint32_t ultimaTentativaWiFi = 0;
uint32_t ultimaLeitura = 0;
uint32_t ultimoAvisoRelogio = 0;
bool wifiConhecido = false;
bool wifiAnterior = false;
bool ntpConfigurado = false;
bool leiturasIniciadas = false;
bool avisouRelogio = false;
float nuvemSuavizada = 0.88f;

float limitar(float valor, float minimo, float maximo) {
  return fminf(maximo, fmaxf(minimo, valor));
}

float aleatorio(float minimo, float maximo) {
  return minimo + (maximo - minimo) * (random(0, 10001) / 10000.0f);
}

// Perfil diario: 0 durante a noite e 1 no centro do periodo solar.
float fracaoSolar(float horaLocal) {
  if (horaLocal <= NASCER_SOL_H || horaLocal >= POR_SOL_H) return 0.0f;
  const float fase = (horaLocal - NASCER_SOL_H) / (POR_SOL_H - NASCER_SOL_H);
  return powf(sinf(PI_F * fase), 1.35f);
}

// Os dois modulos compartilham o mesmo perfil de luz, mas nao sao identicos.
MedicaoModulo simularModulo(float solar, float nuvem, float hora,
                           float fatorLuz, float fatorTensao,
                           float fatorAquecimento, float offsetTempC) {
  const float ambienteC = 26.0f + 3.0f * cosf(2.0f * PI_F * (hora - 14.0f) / 24.0f);
  const float temp = ambienteC
      + 26.0f * solar * (0.72f + 0.28f * nuvem) * fatorAquecimento
      + offsetTempC + aleatorio(-0.50f, 0.50f);
  MedicaoModulo resultado = {limitar(temp, -40.0f, 85.0f), 0.0f, 0.0f};

  const float luz = limitar(solar * nuvem * fatorLuz, 0.0f, 1.0f);
  if (luz <= 0.0f) return resultado;  // sem geracao durante a noite

  // Curva simplificada sob carga: V e I dependem da mesma intensidade solar.
  // Nao se usa a tensao de circuito aberto como tensao de operacao.
  resultado.tensaoV = limitar(
      (12.8f + (TENSAO_MP_V - 12.8f) * sqrtf(luz))
          * powf(luz, 0.17f) * fatorTensao * aleatorio(0.985f, 1.015f),
      0.0f, TENSAO_OC_V);
  resultado.correnteA = limitar(
      CORRENTE_MP_A * luz * aleatorio(0.965f, 1.025f),
      0.0f, CORRENTE_SC_A);

  // Mantem o produto V * I dentro da potencia nominal do CS6C-150P.
  const float potencia = resultado.tensaoV * resultado.correnteA;
  if (potencia > POTENCIA_MAX_W) {
    resultado.correnteA = POTENCIA_MAX_W / resultado.tensaoV;
  }
  return resultado;
}

void atualizarWiFi(uint32_t agoraMs) {
  const bool conectado = (WiFi.status() == WL_CONNECTED);
  digitalWrite(PINO_LED_WIFI, conectado ? HIGH :
      ((agoraMs / INTERVALO_PISCA_MS) % 2UL ? HIGH : LOW));

  if (!wifiConhecido || conectado != wifiAnterior) {
    wifiConhecido = true;
    wifiAnterior = conectado;
    if (conectado) {
      Serial.printf("[WIFI] Conectado. IP: %s | RSSI: %d dBm\n",
                    WiFi.localIP().toString().c_str(), WiFi.RSSI());
    } else {
      Serial.println("[WIFI] Desconectado. LED azul piscando; reconexao automatica.");
    }
  }

  if (!conectado && agoraMs - ultimaTentativaWiFi >= INTERVALO_RECONEXAO_MS) {
    ultimaTentativaWiFi = agoraMs;
    WiFi.reconnect();
  }

  if (conectado && !ntpConfigurado) {
    // POSIX: BRT3 significa UTC-3, sem horario de verao (Fortaleza).
    configTzTime("BRT3", "pool.ntp.org", "time.google.com");
    ntpConfigurado = true;
    Serial.println("[NTP] Solicitada sincronizacao de horario (Fortaleza, UTC-3).");
  }
}


String payloadDoModulo(const char *id, const MedicaoModulo &m) {
  // O backend calcula P = V * I; so estas grandezas sao enviadas.
  String json;
  json.reserve(150);
  json = "{\"moduloId\":\"";
  json += id;
  json += "\",\"tensao\":";
  json += String(m.tensaoV, 2);
  json += ",\"corrente\":";
  json += String(m.correnteA, 2);
  json += ",\"temperatura\":";
  json += String(m.temperaturaC, 2);
  json += ",\"simulado\":true}";
  return json;
}

bool caConfigurada() {
  return strlen(SERVER_ROOT_CA) > 350 &&
         strstr(SERVER_ROOT_CA, "-----BEGIN CERTIFICATE-----") != nullptr &&
         strstr(SERVER_ROOT_CA, "-----END CERTIFICATE-----") != nullptr;
}

bool postarModulo(const char *id, const char *token, const MedicaoModulo &m) {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.printf("[POST] %s: ignorado, Wi-Fi desconectado.\n", id);
    return false;
  }
  if (!caConfigurada()) {
    Serial.printf("[POST] %s: falta CA PEM em SERVER_ROOT_CA.\n", id);
    return false;
  }
  if (strncmp(SERVER_URL, "https://", 8) != 0) {
    Serial.println("[POST] URL do Worker precisa usar HTTPS.");
    return false;
  }
  if (!token || !token[0] || strcmp(token, "-") == 0) {
    Serial.printf("[POST] %s: credencial nao configurada.\n", id);
    return false;
  }

  WiFiClientSecure cliente;
  cliente.setCACert(SERVER_ROOT_CA);
  HTTPClient http;
  http.setTimeout(TIMEOUT_HTTP_MS);
  http.setReuse(false);

  if (!http.begin(cliente, SERVER_URL)) {
    Serial.printf("[POST] %s: falha ao iniciar conexao HTTPS.\n", id);
    return false;
  }
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Authorization", String("Bearer ") + token);

  const uint32_t inicio = millis();
  const int resposta = http.POST(payloadDoModulo(id, m));
  const uint32_t duracao = millis() - inicio;
  const bool confirmado = resposta == HTTP_CODE_CREATED; // 201 = inserido no D1
  if (confirmado) {
    Serial.printf("[POST] %s: HTTP 201, registro confirmado (%lu ms).\n",
                  id, (unsigned long)duracao);
  } else if (resposta > 0) {
    Serial.printf("[POST] %s: HTTP %d (%lu ms).\n",
                  id, resposta, (unsigned long)duracao);
    String mensagem = http.getString();
    if (mensagem.length() > 180) mensagem = mensagem.substring(0, 180);
    if (mensagem.length()) Serial.printf("[POST] Servidor: %s\n", mensagem.c_str());
  } else {
    Serial.printf("[POST] %s: erro HTTPS/rede %d: %s\n",
                  id, resposta, http.errorToString(resposta).c_str());
  }
  http.end();
  // Falhas e timeouts nao causam reenvio da mesma amostra.
  return confirmado;
}

void imprimirLeitura(const struct tm &local) {
  const float hora = local.tm_hour + local.tm_min / 60.0f + local.tm_sec / 3600.0f;
  const float solar = fracaoSolar(hora);

  // Nuvens com variacao suave entre ciclos; pequenas quedas ocasionais.
  const float alvoNuvem = random(0, 20) == 0 ?
      aleatorio(0.28f, 0.55f) : aleatorio(0.74f, 1.00f);
  nuvemSuavizada = limitar(0.82f * nuvemSuavizada + 0.18f * alvoNuvem,
                          0.35f, 1.00f);

  const MedicaoModulo m1 = simularModulo(solar, nuvemSuavizada, hora,
                                        1.00f, 1.00f, 1.00f, 0.4f);
  const MedicaoModulo m2 = simularModulo(solar, nuvemSuavizada, hora,
                                        0.95f, 0.99f, 0.96f, -0.4f);

  // Somente conferencia local; NENHUMA potencia e enviada ao backend.
  const float p1 = m1.tensaoV * m1.correnteA;
  const float p2 = m2.tensaoV * m2.correnteA;

  Serial.printf("\n[SIMULADO] %04d-%02d-%02d %02d:%02d:%02d (Fortaleza UTC-3)\n",
                local.tm_year + 1900, local.tm_mon + 1, local.tm_mday,
                local.tm_hour, local.tm_min, local.tm_sec);
  Serial.printf("  Modulo 1 | T1 = %6.2f C | I1 = %5.2f A | V1 = %5.2f V | P1 = %6.2f W\n",
                m1.temperaturaC, m1.correnteA, m1.tensaoV, p1);
  Serial.printf("  Modulo 2 | T2 = %6.2f C | I2 = %5.2f A | V2 = %5.2f V | P2 = %6.2f W\n",
                m2.temperaturaC, m2.correnteA, m2.tensaoV, p2);
  const bool gravou1 = postarModulo(MODULE1_ID, API_TOKEN1, m1);
  const bool gravou2 = postarModulo(MODULE2_ID, API_TOKEN2, m2);
  Serial.printf("[POST] Ciclo concluido: %d/2 registros confirmados.\n",
                (gravou1 ? 1 : 0) + (gravou2 ? 1 : 0));
}
}  // namespace

void setup() {
  Serial.begin(115200);
  pinMode(PINO_LED_WIFI, OUTPUT);
  digitalWrite(PINO_LED_WIFI, LOW);
  randomSeed(esp_random());

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  ultimaTentativaWiFi = millis();

  Serial.println("\nTCC | ESP32 de validacao | Dois modulos CS6C-150P");
  Serial.println("Serial 115200 + 2 POSTs HTTPS por ciclo de 30 segundos.");
  Serial.println("Potencias sao calculadas no Worker; identificacao: simulado=true.");
  if (!caConfigurada()) Serial.println("[HTTPS] AVISO: CA PEM nao configurada.");
  Serial.println("LED azul GPIO2: aceso = Wi-Fi conectado; piscando = sem conexao.");
}

void loop() {
  const uint32_t agoraMs = millis();
  atualizarWiFi(agoraMs);

  const time_t epoch = time(nullptr);
  if (epoch < EPOCH_MINIMO) {
    if (!avisouRelogio || agoraMs - ultimoAvisoRelogio >= INTERVALO_AVISO_MS) {
      Serial.println("[NTP] Aguardando horario valido para gerar leituras...");
      ultimoAvisoRelogio = agoraMs;
      avisouRelogio = true;
    }
    delay(20);
    return;
  }

  if (!leiturasIniciadas || agoraMs - ultimaLeitura >= INTERVALO_LEITURA_MS) {
    ultimaLeitura = agoraMs;
    leiturasIniciadas = true;
    struct tm local;
    localtime_r(&epoch, &local);
    imprimirLeitura(local);
  }
  delay(20);
}
