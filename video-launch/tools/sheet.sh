# bash sheet.sh NAME -> raw/NAME.jpg: one frame per second of raw/NAME/, 4 per row
d=../raw/$1; n=$(ls $d | wc -l); step=30
ffmpeg -v error -y -framerate 30 -i $d/f%05d.jpg -vf "select='not(mod(n\,$step))',scale=480:-1,tile=4x$(( (n/step+4)/4 ))" -frames:v 1 ../raw/$1.jpg && echo "$n frames"
