'use strict';

const classificationWindowMs = 2000;
const aiFrameFreshnessMs = 3000;
const priority = new Map([['motion', 1], ['vehicle', 2], ['person', 3]]);

function compareDetectionPriority(a, b) {
  return (priority.get(b.type) ?? 0) - (priority.get(a.type) ?? 0);
}

function motionDeliveryDelayMs(detection, aiSession, now = Date.now()) {
  if (detection.type !== 'motion' || aiSession?.status !== 'running') return 0;
  const frameTime = aiSession.stats.lastFrameAtMillis;
  return Number.isFinite(frameTime) && frameTime <= now &&
    now - frameTime <= aiFrameFreshnessMs ? classificationWindowMs : 0;
}

function orderOnvifDetections(detections) {
  const events = detections.map((event) => ({event, time: Date.parse(event.occurredAt)}));
  events.sort((a, b) => a.time - b.time);
  const ordered = [];
  let start = 0;
  while (start < events.length) {
    let end = start + 1;
    while (end < events.length && events[end].time - events[start].time <= classificationWindowMs) {
      end++;
    }
    const group = events.slice(start, end).map(({event}) => event);
    group.sort(compareDetectionPriority);
    ordered.push(...group);
    start = end;
  }
  return ordered;
}

// Keep FIFO across separate scenes and preserve retry/idempotency ordering.
function selectReadyCameraAlert(jobs) {
  const first = jobs[0];
  if (!first || first.attempts !== 0 || first.result || !priority.has(first.payload.type)) return first;

  const start = Date.parse(first.payload.occurredAt);
  let selected = first;
  for (const candidate of jobs.slice(1)) {
    const payload = candidate.payload;
    if (payload.cameraId !== first.payload.cameraId || !priority.has(payload.type)) continue;
    if (candidate.attempts !== 0 || candidate.result ||
        Math.abs(Date.parse(payload.occurredAt) - start) > classificationWindowMs) break;
    if (compareDetectionPriority(payload, selected.payload) < 0) selected = candidate;
  }
  return selected;
}

module.exports = {
  compareDetectionPriority, motionDeliveryDelayMs, orderOnvifDetections, selectReadyCameraAlert,
};
