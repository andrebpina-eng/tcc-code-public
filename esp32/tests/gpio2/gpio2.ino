/*
  Teste do LED azul integrado — GPIO 2 (D2) da ESP32 DevKit V1.

  Objetivo:
  Verificar se o LED azul da placa responde ao GPIO 2.

  Procedimento:
  1. Envie este sketch para a ESP32 com a Arduino IDE.
  2. Observe o LED azul durante alguns segundos.
  3. Se ele piscar alternadamente (1 segundo em cada estado),
     o LED integrado provavelmente está ligado ao GPIO 2.
  4. O LED vermelho de alimentacao deve permanecer aceso.

  Este teste nao utiliza Wi-Fi, sensores nem conexao com a API.
  Nao conecte componentes externos ao pino D2 durante o teste.
*/

const uint8_t PINO_LED_TESTE = 2;
const unsigned long INTERVALO_MS = 1000;

void setup() {
  Serial.begin(115200);
  pinMode(PINO_LED_TESTE, OUTPUT);
  digitalWrite(PINO_LED_TESTE, LOW);
  Serial.println("Teste do GPIO 2 (D2) iniciado.");
  Serial.println("Observe se o LED azul alterna a cada 1 segundo.");
}

void loop() {
  digitalWrite(PINO_LED_TESTE, HIGH);
  Serial.println("GPIO 2 = HIGH");
  delay(INTERVALO_MS);

  digitalWrite(PINO_LED_TESTE, LOW);
  Serial.println("GPIO 2 = LOW");
  delay(INTERVALO_MS);
}
