#pragma once
// Modelo do secrets.h. Copie e configure localmente: nunca envie secrets.h ao Git.

#define SERVER_URL "https://seu-worker.example.invalid/api/leituras"
#define WIFI_SSID "SEU_WIFI"
#define WIFI_PASSWORD "SUA_SENHA"

// Uma ESP32, dois modulos. Tokens do Worker: PANEL_1_TOKEN e PANEL_2_TOKEN.
#define MODULE1_ID "modulo-1"
#define API_TOKEN1 "TOKEN_EXCLUSIVO_DO_MODULO_1"
#define MODULE2_ID "modulo-2"
#define API_TOKEN2 "TOKEN_EXCLUSIVO_DO_MODULO_2"

// CA raiz em PEM do dominio do Worker (pode mudar na renovacao).
#define SERVER_ROOT_CA R"PEM(
-----BEGIN CERTIFICATE-----
COLE_AQUI_A_CA_RAIZ_EM_BASE64
-----END CERTIFICATE-----
)PEM"
