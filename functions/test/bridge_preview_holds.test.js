"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {reconcileHolds} = require("../bridge_preview_holds");

test("hold lasts until last viewer leaves", async () => {
  const cameras = ["A", "B"].map((id) => ({id, data: () => ({bridgeId: id})}));
  const updates = [];
  const hold = (id, cameraId) => ({id, data: () => ({cameraId}),
    ref: {update: async (value) => updates.push([id, value.releasedBy])}});
  const first = hold("one", "A");
  const second = hold("two", "A");
  const other = hold("three", "B");
  const check = (holds, releasedIds) => reconcileHolds({
    bridgeId: "A", cameras, holds, releasedIds,
  });
  const result = await check([first, second, other], ["one", "three"]);
  assert.deepEqual([...result.held], ["A"]);
  assert.deepEqual(result.pending, ["two"]);
  assert.deepEqual(updates, [["one", "A"]]);
  assert.equal((await check([second])).held.has("A"), true);
  assert.equal((await check([other])).held.size, 0);
});
