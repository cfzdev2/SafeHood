"use strict";

const {isIPv4} = require("node:net");

const localAddress = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
const paths = new Set(["/live/video.mjpg", "/video.mjpg", "/video.mjpeg",
  "/stream", "/mjpeg", "/video", "/mjpg/video.mjpg", "/videostream.cgi"]);
const isLanAddress = (ip) => isIPv4(ip) && localAddress.test(ip);

const mjpegEndpoint = (camera, route) => {
  const ip = camera.ipAddress;
  if (!isLanAddress(ip) ||
      !Number.isInteger(route?.port) ||
      route.port < 1 || route.port > 65535 ||
      !Array.isArray(camera.openPorts) ||
      !camera.openPorts.includes(route.port)) return null;
  const base = `http://${ip}:${route.port}`;
  if (route.path === "/api/stream.mjpeg") {
    if (typeof route.src !== "string" ||
        !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(route.src)) return null;
    return `${base}${route.path}?src=${encodeURIComponent(route.src)}`;
  }
  return paths.has(route.path) && route.src === undefined ?
    `${base}${route.path}` : null;
};

const bridgeUsesOnlyFrames = (camera) =>
  camera.connectionType === "mjpeg" || camera.connectionType === "rtsp";

const bridgeMotionEnabled = (camera) => bridgeUsesOnlyFrames(camera) ?
  camera.liveMotionEnabled === true : camera.motionDetectionEnabled !== false;

const hasBridgeInput = (camera) => camera.connectionType === "onvif" ||
    (camera.connectionType === "mjpeg" &&
    !!mjpegEndpoint(camera, camera.bridgeMjpegRoute)) ||
    (camera.connectionType === "rtsp" && isLanAddress(camera.ipAddress));

module.exports = {
  mjpegEndpoint, bridgeMotionEnabled, bridgeUsesOnlyFrames, hasBridgeInput,
};
