"use strict";

const {isIPv4} = require("node:net");

const localAddress = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
const paths = new Set(["/live/video.mjpg", "/video.mjpg", "/video.mjpeg",
  "/stream", "/mjpeg", "/video", "/mjpg/video.mjpg", "/videostream.cgi"]);

const mjpegEndpoint = (camera, route) => {
  const ip = camera.ipAddress;
  const local = isIPv4(ip) && localAddress.test(ip);
  if (!local ||
      !paths.has(route?.path) || !Number.isInteger(route.port) ||
      route.port < 1 || route.port > 65535 ||
      !Array.isArray(camera.openPorts) ||
      !camera.openPorts.includes(route.port)) return null;
  return `http://${ip}:${route.port}${route.path}`;
};

const bridgeMotionEnabled = (camera) => camera.connectionType === "mjpeg" ?
  camera.liveMotionEnabled === true : camera.motionDetectionEnabled !== false;

const hasBridgeInput = (camera) => camera.connectionType === "onvif" ||
    (camera.connectionType === "mjpeg" &&
    !!mjpegEndpoint(camera, camera.bridgeMjpegRoute));

module.exports = {mjpegEndpoint, bridgeMotionEnabled, hasBridgeInput};
