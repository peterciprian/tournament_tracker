import { strict as assert } from "node:assert";
import { test } from "node:test";
import { latestRequest, refreshOnVisible } from "./visible-refresh.ts";

test("refreshes on return to visible or bfcache restore and removes listeners", () => {
  const doc = new EventTarget();
  const page = new EventTarget();
  doc.visibilityState = "visible";
  let refreshes = 0;
  const cleanup = refreshOnVisible(doc, page, () => refreshes++);

  doc.visibilityState = "hidden";
  doc.dispatchEvent(new Event("visibilitychange"));
  assert.equal(refreshes, 0);
  doc.visibilityState = "visible";
  doc.dispatchEvent(new Event("visibilitychange"));
  const restored = new Event("pageshow");
  restored.persisted = true;
  page.dispatchEvent(restored);
  page.dispatchEvent(new Event("pageshow"));
  assert.equal(refreshes, 2);

  cleanup();
  doc.dispatchEvent(new Event("visibilitychange"));
  page.dispatchEvent(restored);
  assert.equal(refreshes, 2);
});

test("only the latest read can apply, including after a write or cleanup", async () => {
  const gate = latestRequest();
  let resolveFirst;
  let resolveSecond;
  const first = new Promise((resolve) => { resolveFirst = resolve; });
  const second = new Promise((resolve) => { resolveSecond = resolve; });
  let value = "original";
  async function load(response) {
    const isCurrent = gate.start();
    const result = await response;
    if (isCurrent()) value = result;
  }
  const older = load(first);
  const newer = load(second);
  resolveSecond("complete results");
  await newer;
  resolveFirst("incomplete results");
  await older;
  assert.equal(value, "complete results");

  const beforeWrite = gate.start();
  gate.invalidate();
  assert.equal(beforeWrite(), false);
  const beforeCleanup = gate.start();
  gate.invalidate();
  assert.equal(beforeCleanup(), false);
});
