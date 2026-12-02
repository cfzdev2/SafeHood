"use strict";

/**
 * Match current player holds to the authenticated receiver.
 * @param {Object} options Camera assignments, fresh holds and acknowledgements.
 * @return {Promise<Object>} Held camera IDs and pending player IDs.
 */
async function reconcileHolds({bridgeId, cameras, holds, releasedIds}) {
  const held = new Set();
  const pending = [];
  const assigned = new Set(cameras.filter((doc) =>
    doc.data().bridgeId === bridgeId).map((doc) => doc.id));
  const released = new Set(Array.isArray(releasedIds) ?
    releasedIds.slice(0, 100) : []);
  const acknowledgements = [];
  for (const doc of holds) {
    const hold = doc.data();
    if (!assigned.has(hold.cameraId)) continue;
    held.add(hold.cameraId);
    if (hold.releasedBy === bridgeId) continue;
    if (released.has(doc.id)) {
      acknowledgements.push(doc.ref.update({releasedBy: bridgeId})
          .catch((error) => {
            if (error.code !== 5) throw error;
          }));
    } else {
      pending.push(doc.id);
    }
  }
  await Promise.all(acknowledgements);
  return {held, pending};
}

module.exports = {reconcileHolds};
