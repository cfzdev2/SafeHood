'use strict';

const dgram = require('node:dgram');
const os = require('node:os');
const {randomUUID} = require('node:crypto');

const group = '239.255.255.250';
const port = Number(process.env.SAFEHOOD_FAKE_DISCOVERY_PORT ?? 3702);
const httpPort = Number(process.env.SAFEHOOD_FAKE_CAMERA_PORT ?? 8899);
const lanAddress = process.env.SAFEHOOD_FAKE_CAMERA_BIND ||
  Object.values(os.networkInterfaces()).flat().find((entry) =>
    entry?.family === 'IPv4' && !entry.internal &&
    /^(192\.168\.|10\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(entry.address)
  )?.address;
if (!lanAddress) throw new Error('Nie znaleziono lokalnego IPv4.');

const localOnly = lanAddress === '127.0.0.1';
const cameraId = `urn:uuid:${randomUUID()}`;
const endpoint = `http://${lanAddress}:${httpPort}/onvif/device_service`;
const socket = dgram.createSocket({type: 'udp4', reuseAddr: !localOnly});

socket.on('error', (error) => {
  console.error('[FAKE ONVIF DISCOVERY]', error.message);
  process.exitCode = 1;
  socket.close();
});

socket.on('message', (message, peer) => {
  if (message.length > 8192) return;
  const xml = message.toString('utf8');
  if (!/<(?:[\w.-]+:)?Probe(?:\s|\/?>)/.test(xml)) return;
  const messageId = xml.match(
    /<(?:[\w.-]+:)?MessageID(?:\s[^>]*)?>\s*((?:urn:)?uuid:[\da-f-]{36})\s*<\/(?:[\w.-]+:)?MessageID>/i,
  )?.[1];
  if (!messageId) return;
  // Echo the probe MessageID exactly; the camera identity stays the same
  // across all replies from this instance.
  const reply = `<?xml version="1.0" encoding="UTF-8"?>
<e:Envelope xmlns:e="http://www.w3.org/2003/05/soap-envelope"
 xmlns:w="http://schemas.xmlsoap.org/ws/2004/08/addressing"
 xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery"
 xmlns:dn="http://www.onvif.org/ver10/network/wsdl">
 <e:Header>
  <w:MessageID>urn:uuid:${randomUUID()}</w:MessageID>
  <w:RelatesTo>${messageId}</w:RelatesTo>
  <w:Action>http://schemas.xmlsoap.org/ws/2005/04/discovery/ProbeMatches</w:Action>
 </e:Header>
 <e:Body><d:ProbeMatches><d:ProbeMatch>
  <w:EndpointReference><w:Address>${cameraId}</w:Address></w:EndpointReference>
  <d:Types>dn:NetworkVideoTransmitter</d:Types>
  <d:Scopes>onvif://www.onvif.org/type/video_encoder onvif://www.onvif.org/name/SafeHood_Test_Camera</d:Scopes>
  <d:XAddrs>${endpoint}</d:XAddrs><d:MetadataVersion>1</d:MetadataVersion>
 </d:ProbeMatch></d:ProbeMatches></e:Body>
</e:Envelope>`;
  socket.send(reply, peer.port, peer.address, (error) => {
    if (error) console.error('[FAKE ONVIF DISCOVERY]', error.message);
  });
});

socket.bind(port, localOnly ? lanAddress : '0.0.0.0', () => {
  if (!localOnly) socket.addMembership(group, lanAddress);
  const actualPort = socket.address().port;
  process.send?.({ready: true, port: actualPort});
  console.log(`[FAKE ONVIF DISCOVERY] ${endpoint} (UDP ${actualPort})`);
});
