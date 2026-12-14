'use strict';

const http = require('node:http');

// FFmpeg only receives frames from this one LAN connection.
function feedMjpeg(uri, child) {
  const request = http.get(uri, {
    agent: false,
    headers: {Accept: 'multipart/x-mixed-replace'},
  }, (response) => {
    const contentType = response.headers['content-type'] || '';
    if (response.statusCode !== 200 || !/^multipart\/x-mixed-replace\s*;/i.test(contentType)) {
      response.destroy();
      child.kill('SIGTERM');
      return;
    }
    response.on('error', () => child.kill('SIGTERM'));
    response.pipe(child.stdin);
  });
  request.setTimeout(8000, () => request.destroy(new Error('Brak klatek MJPEG.')));
  request.on('error', () => child.kill('SIGTERM'));
  child.once('close', () => request.destroy());
}

module.exports = {feedMjpeg};
