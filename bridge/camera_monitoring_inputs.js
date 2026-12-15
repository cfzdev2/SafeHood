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

async function aiConnection(camera, recorders, resolve, signal) {
  // Motion owns discovery and recovery. No second camera request while it is connecting.
  if (motionOwnsVideo(camera)) return {input: recorders.activeInput(camera.id)};
  return resolve(camera, {signal});
}

module.exports = {wantsAi, motionOwnsVideo, framesOnly, localRtspInput, aiConnection};
