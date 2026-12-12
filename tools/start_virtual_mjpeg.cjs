'use strict';
// Local fixture: real moving JPEG frames, no RTSP/ONVIF, no Firebase.
const http = require('node:http');
const { networkInterfaces } = require('node:os');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');

function ffmpeg(args, input) {
  const result = spawnSync('ffmpeg', ['-hide_banner','-loglevel','error',...args], {input,maxBuffer:4*1024*1024});
  if (result.error || result.status !== 0) throw new Error(result.error?.message || result.stderr.toString());
  return result.stdout;
}
function makeFrames() {
  const bytes = ffmpeg(['-f','lavfi','-i','testsrc=size=160x96:rate=5','-vf','drawbox=x=40:y=22:w=75:h=55:color=white:t=fill','-frames:v','10','-threads','1','-c:v','mjpeg','-f','image2pipe','pipe:1']);
  const frames = [];
  for(let offset=0;offset<bytes.length;) {
    const end=bytes.indexOf(Buffer.from([255,217]),offset);
    assert(end>offset && bytes.readUInt16BE(offset)===0xffd8);
    frames.push(bytes.subarray(offset,end+2)); offset=end+2;
  }
  assert.equal(frames.length,10);
  return frames;
}
async function main() {
  const check=process.argv[2]==='--check';
  const ip=check?'127.0.0.1':process.argv[2]==='--lan'?process.argv[3]:null;
  if (!check && !Object.values(networkInterfaces()).flat().some(n=>n && n.address===ip && !n.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip))) {
    throw new Error('Użycie: node tools/start_virtual_mjpeg.cjs --check lub --lan <lokalny IPv4 komputera>');
  }
  const frames=makeFrames();
  const idle=ffmpeg(['-f','lavfi','-i','testsrc=size=160x96:rate=5','-frames:v','1',
    '-threads','1','-c:v','mjpeg','-f','image2pipe','pipe:1']);
  let motionUntil=0;
  const triggerMotion=()=>{ motionUntil=Date.now()+5000; };
  const server=http.createServer((req,res)=>{
    if(req.url==='/') {
      res.writeHead(200,{'Content-Type':'text/html'}).end('<title>SafeHood Network Camera</title><img src="/live/video.mjpg">'); return;
    }
    if(req.url!=='/live/video.mjpg') {res.writeHead(404).end();return;}
    res.writeHead(200,{'Content-Type':'multipart/x-mixed-replace; boundary=shframe','Cache-Control':'no-store'});
    let i=0;
    const timer=setInterval(()=>{
      if(res.writableNeedDrain) return;
      const frame=Date.now()<motionUntil ? frames[i++%frames.length] : idle;
      res.write('--shframe\r\nContent-Type: image/jpeg\r\nContent-Length: '+frame.length+'\r\n\r\n');
      res.write(frame);res.write('\r\n');
    },200);
    res.on('close',()=>clearInterval(timer));
  });
  await new Promise((ok,fail)=>server.once('error',fail).listen(check?0:8000,ip,ok));
  const root='http://'+ip+':'+server.address().port;
  if(!check) {
    console.log('Kamera testowa: '+root+'. Wpisz ruch i naciśnij Enter, żeby wywołać ruch przez 5 sekund.');
    require('node:readline').createInterface({input:process.stdin}).on('line', line=>{
      if(line.trim().toLowerCase()==='ruch') triggerMotion();
    });
    return;
  }
  try {
    const page=await (await fetch(root)).text();
    const res=await fetch(new URL(/src="([^"]+)"/.exec(page)[1],root),{signal:AbortSignal.timeout(6000)});
    assert.match(res.headers.get('content-type'),/^multipart\/x-mixed-replace/);
    let bytes=Buffer.alloc(0);
    for await(const chunk of res.body) {
      bytes=Buffer.concat([bytes,chunk]);
      if(!motionUntil && bytes.includes(idle)) triggerMotion();
      if(bytes.includes(frames[2])) break;
    }
    assert(bytes.includes(frames[0]) && bytes.includes(frames[1]) && !frames[0].equals(frames[1]));
    const out=ffmpeg(['-f','mjpeg','-i','pipe:0','-frames:v','3','-threads','1','-pix_fmt','gray','-f','rawvideo','pipe:1'],Buffer.concat(frames.slice(0,3)));
    assert.equal(out.length,160*96*3);
    assert(!out.subarray(0,160*96).equals(out.subarray(160*96,2*160*96)));
    console.log('OK: strona kamery → strumień HTTP → 3 zdekodowane klatki z ruchem.');
  } finally {server.closeAllConnections();server.close();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
