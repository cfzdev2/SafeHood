'use strict';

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

async function aiConnection(camera, recorders, resolve, signal) {
  // Motion owns discovery and recovery. No second camera request while it is connecting.
  if (motionOwnsVideo(camera)) return {input: recorders.activeInput(camera.id)};
  return resolve(camera, {signal});
}

module.exports = {wantsAi, motionOwnsVideo, framesOnly, aiConnection};
