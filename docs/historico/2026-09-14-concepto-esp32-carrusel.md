- **Título original:** Pastiya — Guía de armado del prototipo (archivo `pastiya_guia.md`)
- **Fecha:** 14/09/2026
- **Fuente:** Google Drive: pastiya_guia.md
- **Por qué es histórico:** primer concepto con ESP32 y carrusel motorizado, descartado por costo.

---

# Pastiya — Guía de armado del prototipo

## 1. Lista de componentes

### Electrónica

| # | Componente | Cant. | Para qué sirve |
| :-: | :-: | :-: | :-: |
| 1 | ESP32 DevKit V1 (38 pines) | 1 | Microcontrolador principal. Se elige por el WiFi integrado, necesario para el chatbot |
| 2 | Módulo RTC DS3231 | 1 | Reloj de tiempo real con pila de respaldo. Mantiene la hora aunque se corte la energía |
| 3 | Motor paso a paso 28BYJ-48 (5V) | 1 | Hace girar el carrusel de compartimentos |
| 4 | Driver ULN2003 | 1 | Controla el motor paso a paso (viene junto con el 28BYJ-48) |
| 5 | Servomotor SG90 | 1 | Abre y cierra la compuerta de salida |
| 6 | Pantalla OLED 0.96" I2C (SSD1306) | 1 | Muestra hora, medicamento y compartimento |
| 7 | Buzzer activo 5V | 1 | Alarma sonora |
| 8 | LED 5mm rojo | 1 | Alarma visual |
| 9 | Resistencia 220 Ω | 1 | Limita la corriente del LED |
| 10 | Pulsador grande (22mm) | 2 | Confirmar toma / silenciar alarma |
| 11 | Portapilas 4×AA con interruptor | 1 | Alimentación |
| 12 | Módulo step-up MT3608 | 1 | Eleva los 6V de las pilas a 5V estables |
| 13 | Protoboard 830 puntos | 1 | Montaje sin soldadura |
| 14 | Cables dupont M-M y M-H | 40 | Conexiones |

### Estructura

| # | Componente | Cant. | Notas |
| :-: | :-: | :-: | :-: |
| 15 | Disco giratorio de 6 compartimentos | 1 | Impresión 3D o acrílico cortado a láser |
| 16 | Carcasa (base + tapa) | 1 | Impresión 3D, MDF o acrílico |
| 17 | Rodamiento o eje central | 1 | Para que el disco gire suave |
| 18 | Tornillería M3 | 10 | Fijación |

---

## 2. Tabla de conexiones

| Componente | Pin del componente | Pin del ESP32 |
| :-: | :-: | :-: |
| OLED | SDA | GPIO 21 |
| OLED | SCL | GPIO 22 |
| OLED | VCC | 3V3 |
| OLED | GND | GND |
| RTC DS3231 | SDA | GPIO 21 (comparte bus con OLED) |
| RTC DS3231 | SCL | GPIO 22 (comparte bus con OLED) |
| RTC DS3231 | VCC | 3V3 |
| RTC DS3231 | GND | GND |
| ULN2003 | IN1 | GPIO 14 |
| ULN2003 | IN2 | GPIO 27 |
| ULN2003 | IN3 | GPIO 12 |
| ULN2003 | IN4 | GPIO 4 |
| ULN2003 | VCC / GND | 5V / GND |
| Servo SG90 | Señal (naranja) | GPIO 13 |
| Servo SG90 | V+ (rojo) | 5V |
| Servo SG90 | GND (marrón) | GND |
| Buzzer | + | GPIO 25 |
| Buzzer | − | GND |
| LED | Ánodo (pata larga) | GPIO 26 |
| LED | Cátodo → resistencia 220Ω | GND |
| Pulsador CONFIRMAR | Pata 1 | GPIO 32 |
| Pulsador CONFIRMAR | Pata 2 | GND |
| Pulsador SILENCIAR | Pata 1 | GPIO 33 |
| Pulsador SILENCIAR | Pata 2 | GND |

Los pulsadores usan resistencia pull-up interna del ESP32: no hacen falta resistencias externas.

---

## 3. Cómo simular en Wokwi

1. Entrar a wokwi.com y crear cuenta gratuita.
2. Elegir "New Project" → "ESP32".
3. Abrir la pestaña diagram.json y reemplazar todo el contenido por el archivo provisto.
4. Abrir sketch.ino y pegar el código de pastiya.ino.
5. Agregar las librerías: botón "Library Manager" (+) y buscar Adafruit SSD1306, Adafruit GFX, ESP32Servo y AccelStepper.
6. Apretar "Play".

El reloj simulado arranca a las **07:58** y avanza un minuto cada medio segundo, así que a los pocos segundos se dispara la primera alarma (08:00).

Abrir el monitor serie para ver los mensajes del chatbot.

---

## 4. Cálculo del carrusel

El motor 28BYJ-48 con reducción da **2048 pasos por vuelta completa**.

Con 6 compartimentos:

pasos por compartimento = 2048 / 6 = 341,33 → 341

El error acumulado por vuelta es de 2 pasos (0,35°), despreciable para este uso. Si se quisiera precisión absoluta, se agrega un sensor de posición (final de carrera o sensor Hall) para recalibrar en cada vuelta.

El código elige siempre el camino más corto: para ir del compartimento 6 al 1 gira hacia adelante un paso, no hacia atrás cinco.

---

## 5. Advertencias de seguridad del diseño

Estas deben figurar en el informe:

1. **El dispositivo nunca debe impedir el acceso a la medicación.** La tapa del carrusel tiene que poder abrirse manualmente. Si falla el motor o se agota la batería, el usuario debe poder acceder igual a sus pastillas.
2. **La confirmación no garantiza la ingesta.** El sistema registra que se presionó el botón, no que la persona haya tomado el medicamento.
3. **El dispositivo no modifica dosis ni horarios.** La carga de los compartimentos y la programación de las alarmas se hacen según indicación médica.
4. **Alerta de batería baja.** Debe avisar con anticipación suficiente para reemplazar las pilas antes de que el sistema se apague.
5. **Redundancia de la alarma.** Sonora, visual y por chatbot, de modo que la falla de un canal no impida el aviso.

---

## 6. Limitaciones conocidas del prototipo con pilas

El ESP32 con WiFi activo consume entre 80 y 240 mA. Cuatro pilas AA (unos 2000 mAh) darían **menos de un día** de autonomía con WiFi permanente.

Soluciones a evaluar en la siguiente etapa:

- **Deep sleep**: el ESP32 duerme entre alarmas y se despierta solo para la toma y para sincronizar. Baja el consumo promedio a menos de 1 mA.
- **Batería recargable 18650** con módulo de carga TP4056.
- **Alimentación por USB** con batería de respaldo para cortes de luz.

Para la demostración del prototipo, las pilas alcanzan.
