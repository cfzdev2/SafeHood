'use strict';

const {privateEndpoint} = require('./camera_endpoint_recovery');

function wantsAi(camera, localAiEnabled) {
  return localAiEnabled === true && camera.aiEnabled === true &&
    (camera.aiPersonEnabled === true || camera.aiVehicleEnabled === true);
}

function motionOwnsVideo(camera) {
  return camera.frameMotionEnabled === true && camera.motionDetectionEnabled === true;
}

function framesOnly(camera, localAiEnabled) {
  return motionOwnsVideo(camera) && wantsAi(camera, localAiEnabled);
}

function localRtspInput(camera, value) {
  if (!['onvif', 'rtsp'].includes(camera.connectionType) || typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    const local = privateEndpoint(`http://${url.hostname}/`);
    if (!local || url.hostname !== camera.ipAddress ||
        !['rtsp:', 'rtsps:'].includes(url.protocol) || url.port === '0' || url.hash) {
      return null;
    }
    return url.href;
  } catch (_) {
    return null;
  }
}

function localMjpegInput(camera) {
  try {
    if (camera.connectionType !== 'mjpeg') return null;
    const url = new URL(camera.mjpegUrl);
    const local = privateEndpoint(`${url.origin}${url.pathname}`);
    if (!local || url.protocol !== 'http:' || url.hostname !== camera.ipAddress ||
        url.username || url.password || url.port === '0' || url.hash) return null;
    if (url.search && (url.pathname !== '/api/stream.mjpeg' ||
        !/^\?src=[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(url.search))) return null;
    if (url.pathname === '/api/stream.mjpeg' && !url.search) return null;
    return url.href;
  } catch (_) {
    return null;
  }
}

async function aiConnection(camera, recorders, resolve, signal) {
  // Motion owns discovery and recovery. No second camera request while it is connecting.
  if (motionOwnsVideo(camera)) return {input: recorders.activeInput(camera.id)};
  return resolve(camera, {signal});
}

module.exports = {
  wantsAi, motionOwnsVideo, framesOnly, localRtspInput, localMjpegInput, aiConnection,
};
