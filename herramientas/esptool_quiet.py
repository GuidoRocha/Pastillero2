"""esptool con el puerto abierto SIN mover DTR/RTS (PastiYa).

En Windows pyserial activa DTR y RTS al abrir el puerto; en el circuito de auto-reset del D1 mini
eso puede reiniciar el chip y sacarlo del modo carga en el que lo dejo el comando `flash` del
firmware (ESP.rebootIntoUartDownloadMode). Aca se abre con las dos lineas apagadas desde el
principio. Uso: python esptool_quiet.py --chip esp8266 --port COM6 ... (mismos argumentos que esptool).
"""
import sys

import serial

_original = serial.serial_for_url


def _quiet_serial_for_url(url, *args, **kwargs):
    kwargs["do_not_open"] = True
    port = _original(url, *args, **kwargs)
    port.dtr = False
    port.rts = False
    port.open()
    return port


serial.serial_for_url = _quiet_serial_for_url

import esptool  # noqa: E402  (despues del parche)

if __name__ == "__main__":
    esptool.main(sys.argv[1:])
