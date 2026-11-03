# Esquema de conexiones del prototipo (spec §3)

Diagrama del armado en protoboard. El pinout es fijo para todo el repo (`src/config.h`);
cambiarlo requiere ADR. Los tres caminos que llegan a **RST** son lo que valida el banco
(B2, B3 y B4 de [`bench.md`](bench.md)).

```mermaid
flowchart LR
  subgraph PWR["Alimentación"]
    BAT["3 × AA<br/>~4,5 V"]
    C470["470 µF<br/>3V3 ↔ GND"]
  end

  subgraph ESP["D1 Mini v3 / Pro"]
    V5["5V"]
    V33["3V3"]
    GND["GND"]
    D1["D1 · GPIO5 · SCL"]
    D2["D2 · GPIO4 · SDA"]
    D0["D0 · GPIO16"]
    D5["D5 · GPIO14"]
    D6["D6 · GPIO12"]
    D7["D7 · GPIO13"]
    A0["A0"]
    RST["RST<br/>(pull-up 10 k a 3V3 en la placa)"]
  end

  subgraph RTC["DS3231 (ZS-042)<br/>sin R de carga, sin LED · CR2032"]
    RSCL["SCL"]
    RSDA["SDA"]
    RINT["INT/SQW"]
    RVCC["VCC 3V3"]
  end

  subgraph IO["Expansor PCF8574 (0x20)"]
    PSCL["SCL"]
    PSDA["SDA"]
    P0["P0..P6 → LED lu..do<br/>P7 → LED noche<br/>(330 Ω cada uno)"]
  end

  subgraph BZ["Buzzer activo 3–5 V"]
    Q["NPN 2N2222 / BC337"]
    RB["1 kΩ"]
    BUZ["buzzer (+ al rail de pilas)"]
  end

  subgraph BTN["Botón (arcade 30 mm)"]
    SW["pulsador"]
    R1K["1 kΩ"]
    C1U["1 µF"]
  end

  DIV1["220 kΩ"]
  DIV2["100 kΩ"]
  DIO["1N4148<br/>ánodo RST · cátodo D0"]
  C100["100 nF"]
  SCH["Schottky BAT85 (opcional)<br/>ánodo RST · cátodo 3V3"]

  BAT --> V5
  BAT --> DIV1 --> A0 --> DIV2 --> GND
  BAT --> BUZ
  V33 --- C470 --- GND
  V33 --> RVCC

  D1 --- RSCL
  D2 --- RSDA
  D1 --- PSCL
  D2 --- PSDA
  IO --- P0

  D0 --> DIO --> RST
  RINT --> C100 --> RST
  RINT --> D5
  RST --- SCH --- V33

  D7 --> RB --> Q
  Q --> BUZ
  Q --> GND

  SW --> D6
  RST --> R1K --> SW
  RST --- C1U --- GND
  SW --> GND
```

## Notas por camino

| Camino | Piezas | Qué valida | Prueba |
| --- | --- | --- | --- |
| Temporizador de deep sleep | D0 → 1N4148 → RST (ánodo en RST, cátodo en D0) | El chip se despierta solo a la hora de sincronizar; respaldo de la interrupción del reloj | B2 |
| Alarma del DS3231 | INT/SQW → 100 nF → RST, e INT → D5 para leerlo | Un pulso de ~1 ms en el flanco de bajada arranca el chip; el firmware lee A1F por I²C y recién después la limpia. Sin capacitor, INT queda en bajo y el chip no sale del reset | B3 |
| Botón | RST → 1 kΩ → pulsador → GND, con 1 µF de RST a GND; el mismo pulsador a D6 | La persona despierta el chip; D6 en bajo en los primeros ms dice que fue el botón. El RC evita rebotes en RST | B4 |
| Buzzer | D7 → 1 kΩ → base; emisor a GND; buzzer entre el positivo de pilas y el colector | El GPIO no banca el buzzer; desde 4,5 V suena más fuerte | B5 |
| Batería | Positivo de pilas → 220 kΩ → A0 → 100 kΩ → GND | El ADC lee 0–1 V; con el divisor interno de la placa el externo llega a ~4,8 V | B6 |
| LEDs de casilla | PCF8574 por I²C (0x20), P0–P6 día de la semana, P7 noche, 330 Ω por LED | 14 casillas sin gastar pines | F3 |

## Lo que no va

- **No** alimentar 4,5 V directo al pin 3V3: siempre por el 5V, que pasa por el regulador.
- **No** usar D3 (GPIO0) ni D4 (GPIO2) para el botón: son pines de arranque.
- **No** INT directo a RST sin capacitor (queda en reset para siempre).
- **No** conectar D0 a RST mientras se flashea si el USB no entra en modo flash: desconectar
  el diodo, flashear, reconectar.
- **No** dejar la resistencia de carga ni el LED del módulo DS3231: con CR2032 la carga es
  peligrosa y el LED consume más que todo el sueño.
