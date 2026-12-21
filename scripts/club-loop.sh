#!/usr/bin/env bash
# A 32-beat cut from club footage. The sound is one continuous dancefloor recording.
set -eu
cd "$(dirname "$0")/../docs"
ffmpeg -v warning -y -i media/1110.mp4 -i media/1128.mp4 -i media/1105.mp4 -i media/1103.mp4 \
-filter_complex "
 [0:v]trim=start=1:duration=3.53,setpts=PTS-STARTPTS[a];
 [1:v]trim=start=2:duration=1.77,setpts=PTS-STARTPTS[b];
 [2:v]trim=start=4:duration=3.53,setpts=PTS-STARTPTS[c];
 [3:v]trim=start=2:duration=1.77,setpts=PTS-STARTPTS[d];
 [0:v]trim=start=7:duration=3.58,setpts=PTS-STARTPTS[e];
 [a]fps=25,scale=960:540,setsar=1[aa];
 [b]fps=25,scale=960:540,setsar=1[bb];
 [c]fps=25,scale=960:540,setsar=1[cc];
 [d]fps=25,scale=960:540,setsar=1[dd];
 [e]fps=25,scale=960:540,setsar=1[ee];
 [aa][bb][cc][dd][ee]concat=n=5:v=1:a=0,tmix=frames=3:weights='3 2 1',eq=saturation=1.12,fade=in:d=0.16,fade=out:st=13.93:d=0.19[out];
 [0:a]atrim=start=1:duration=14.12,asetpts=PTS-STARTPTS,afade=in:d=0.16,afade=out:st=13.92:d=0.2,volume=-3dB[audio]" \
-map "[out]" -map "[audio]" -t 14.12 -c:v libx264 -threads 3 -crf 23 -pix_fmt yuv420p -c:a aac -b:a 128k -movflags +faststart venue/beat.mp4
