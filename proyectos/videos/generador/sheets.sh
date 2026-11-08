#!/bin/bash
# Hoja de contacto de 6 cuadros por cada mp4 de una carpeta: sheets.sh carpeta
cd "$1" || exit 1
for v in *.mp4; do
  n=$(ffprobe -v error -count_packets -select_streams v:0 -show_entries stream=nb_read_packets -of csv=p=0 "$v")
  s=$(python3 -c "n=$n; print('+'.join(f'eq(n\\\\,{int(n*f)})' for f in (0.03,0.2,0.4,0.6,0.8,0.97)))")
  ffmpeg -y -loglevel error -i "$v" -vf "select='$s',scale=216:384,tile=6x1" -frames:v 1 "${v%.mp4}-sheet.png"
done
ls *-sheet.png | wc -l
