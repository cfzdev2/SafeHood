'use strict';
// Local fixture: real moving JPEG frames, no RTSP/ONVIF, no Firebase.
const http = require('node:http');
const { networkInterfaces } = require('node:os');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');

function ffmpeg(args, input) {
  const result = spawnSync(process.env.SAFEHOOD_FFMPEG || 'ffmpeg', ['-hide_banner','-loglevel','error',...args], {input,maxBuffer:4*1024*1024});
  if (result.error || result.status !== 0) throw new Error(result.error?.message || result.stderr.toString());
  return result.stdout;
}
function makeFrames(background) {
  const bytes = ffmpeg(['-f','lavfi','-i',background,'-vf','drawbox=x=40:y=22:w=75:h=55:color=white:t=fill','-frames:v','10','-threads','1','-c:v','mjpeg','-f','image2pipe','pipe:1']);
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
  const [mode, ...options] = process.argv.slice(2);
  const automatic = options.includes('--auto-motion');
  const positional = options.filter(option => option !== '--auto-motion');
  const check = mode === '--check' && positional.length === 0;
  const fixture = mode === '--fixture-motion' && options.length === 0 && !!process.send;
  const ip = check || fixture ? '127.0.0.1' : positional[0];
  const lan = mode === '--lan' && positional.length === 1 &&
    Object.values(networkInterfaces()).flat().some(
      entry => entry && entry.address === ip && !entry.internal &&
        /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip),
    );
  if (!check && !fixture && !lan) {
    throw new Error('Użycie: node tools/start_virtual_mjpeg.cjs --check [--auto-motion] lub --lan <lokalny IPv4 komputera> [--auto-motion]');
  }
  const motionDuration = fixture ? 20000 : 5000;
  const automaticDelay = check ? 800 : 7000;
  const background = fixture ? 'color=c=gray:size=160x96:rate=5' : 'testsrc=size=160x96:rate=5';
  const frames=makeFrames(background);
  const idle=ffmpeg(['-f','lavfi','-i',background,'-frames:v','1',
    '-threads','1','-c:v','mjpeg','-f','image2pipe','pipe:1']);
  let motionUntil=0;
  const triggerMotion = () => { motionUntil = Date.now() + motionDuration; };
  const server=http.createServer((req,res)=>{
    if(req.url==='/') {
      res.writeHead(200,{'Content-Type':'text/html'}).end('<title>SafeHood Network Camera</title><img src="/live/video.mjpg">'); return;
    }
    if(req.url!=='/live/video.mjpg') {res.writeHead(404).end();return;}
    res.writeHead(200,{'Content-Type':'multipart/x-mixed-replace; boundary=shframe','Cache-Control':'no-store'});
    const start = Date.now();
    let automaticStarted = false;
    let i=0;
    const timer=setInterval(()=>{
      if(res.writableNeedDrain) return;
      const now = Date.now();
      const elapsed = now - start;
      const autoMotion = automatic && elapsed >= automaticDelay &&
        elapsed < automaticDelay + motionDuration;
      if (autoMotion && !automaticStarted) {
        automaticStarted = true;
        if (!check) console.log('Ruch automatyczny przez 5 sekund.');
      }
      const frame = autoMotion || now < motionUntil ? frames[i++ % frames.length] : idle;
      res.write('--shframe\r\nContent-Type: image/jpeg\r\nContent-Length: '+frame.length+'\r\n\r\n');
      res.write(frame);res.write('\r\n');
    },200);
    res.on('close',()=>clearInterval(timer));
  });
  await new Promise((ok,fail)=>server.once('error',fail).listen(check || fixture ? 0 : 8000,ip,ok));
  const root='http://'+ip+':'+server.address().port;
  if (fixture) {
    process.on('message', (message) => { if (message === 'motion') triggerMotion(); });
    process.once('SIGTERM', () => {
      server.closeAllConnections();
      server.close();
    });
    process.send({endpoint: root + '/live/video.mjpg'});
    return;
  }
  if(!check) {
    console.log('Kamera testowa: ' + root);
    if (automatic) {
      console.log('Ruch pojawi się po 7 sekundach od otwarcia podglądu.');
      return;
    }
    console.log('Wpisz ruch i naciśnij Enter, żeby wywołać ruch ręcznie.');
    require('node:readline').createInterface({input:process.stdin}).on('line', line=>{
      if (line.trim().toLowerCase() !== 'ruch') return;
      triggerMotion();
      console.log('Ruch ręczny przez 5 sekund.');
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
      if (!automatic && !motionUntil && bytes.includes(idle)) triggerMotion();
      if(bytes.includes(frames[2])) break;
    }
    assert(bytes.indexOf(idle) >= 0 && bytes.indexOf(idle) < bytes.indexOf(frames[0]));
    assert(bytes.includes(frames[0]) && bytes.includes(frames[1]) && !frames[0].equals(frames[1]));
    const out=ffmpeg(['-f','mjpeg','-i','pipe:0','-frames:v','3','-threads','1','-pix_fmt','gray','-f','rawvideo','pipe:1'],Buffer.concat(frames.slice(0,3)));
    assert.equal(out.length,160*96*3);
    assert(!out.subarray(0,160*96).equals(out.subarray(160*96,2*160*96)));
    console.log('OK: strona kamery → strumień HTTP → 3 zdekodowane klatki z ruchem.');
  } finally {server.closeAllConnections();server.close();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
