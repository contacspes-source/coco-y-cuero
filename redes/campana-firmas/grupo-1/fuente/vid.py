import sys,subprocess;sys.path.insert(0,'/tmp/g1');from cfg import *
for k in sys.argv[1:]:
    p=subprocess.Popen(['ffmpeg','-y','-loglevel','error','-f','rawvideo','-pix_fmt','rgb24','-s','1080x1350','-r','30','-i','-','-c:v','libx264','-pix_fmt','yuv420p','-crf','19','-movflags','+faststart',f'/tmp/g1/{k}.mp4'],stdin=subprocess.PIPE)
    for i in range(30*7): p.stdin.write(frame(D[k],i/30).tobytes())
    p.stdin.close(); p.wait()
