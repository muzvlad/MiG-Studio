import { test } from "node:test";
import assert from "node:assert/strict";
import { createHarness, inject, MUTATION_HEADERS, createProject, selectRow } from "./lib/backend-harness.mjs";

async function harnessFor(t) {
  const harness = await createHarness();
  t.after(async () => { await harness.cleanup(); });
  return harness;
}

test("integration status list returns defaults without heavy probe and refresh is honest", async (t) => {
  const harness = await harnessFor(t);

  const listRes = await inject(harness, { url: "/api/v1/integrations/status" });
  assert.equal(listRes.statusCode, 200, listRes.body);
  const list = listRes.json();
  assert.ok(Array.isArray(list.items));
  const keys = list.items.map((i) => i.key).sort();
  assert.deepEqual(keys, ["comfyui", "ffmpeg", "opentoonz", "piper", "remotion"]);
  for (const item of list.items) {
    assert.equal(item.status, "not_checked");
    assert.equal(item.lastCheckedAt, null);
    assert.equal(typeof item.details, "object");
    // no absolute paths leaked
    assert.equal(JSON.stringify(item).includes(":" + "\\\\"), false);
  }

  const refreshRes = await inject(harness, {
    method: "POST",
    url: "/api/v1/integrations/status/refresh",
    headers: MUTATION_HEADERS,
    payload: { keys: ["piper"] },
  });
  assert.equal(refreshRes.statusCode, 200, refreshRes.body);
  const refreshed = refreshRes.json();
  const piper = refreshed.items.find((i) => i.key === "piper");
  assert.ok(piper);
  assert.notEqual(piper.status, "not_checked");
  assert.ok(["available", "unavailable", "error", "misconfigured"].includes(piper.status));
  assert.ok(typeof piper.lastCheckedAt === "string");
  assert.equal(JSON.stringify(piper).toLowerCase().includes("c:\\\\"), false);
});

test("voice models: global/project scope uniqueness and availability flag", async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const project2 = await createProject(harness, { name: "P2" });

  // create minimal asset row for model card FK
  const now = Date.now();
  const assetId = "asset-voice-card-1";
  harness.temporary.connection.sqlite.prepare(`
    INSERT INTO assets (
      id, project_id, episode_id, canonical_version_id, name, category, description,
      stored_path, mime_type, size_bytes, checksum_sha256, status, is_canonical, metadata_json, created_at, updated_at
    ) VALUES (?, ?, NULL, NULL, 'card.txt', 'other', '', 'projects/x/assets/card.txt', 'text/plain', 1, ?, 'approved', 0, '{}', ?, ?)
  `).run(assetId, project.id, "0".repeat(64), now, now);
  const assetId2 = "asset-voice-card-2";
  harness.temporary.connection.sqlite.prepare(`
    INSERT INTO assets (
      id, project_id, episode_id, canonical_version_id, name, category, description,
      stored_path, mime_type, size_bytes, checksum_sha256, status, is_canonical, metadata_json, created_at, updated_at
    ) VALUES (?, ?, NULL, NULL, 'card2.txt', 'other', '', 'projects/x/assets/card2.txt', 'text/plain', 1, ?, 'approved', 0, '{}', ?, ?)
  `).run(assetId2, project2.id, "1".repeat(64), now, now);

  const base = {
    provider: "piper",
    language: "ru_RU",
    version: "1.0",
    modelFileName: "ru_RU-denis-medium.onnx",
    voicesRootLabel: "default",
    modelCardAssetId: assetId,
    datasetLicense: "CC-BY",
    baseModel: "piper-base",
    trainingChain: {},
    commercialUseStatus: "review_required",
    status: "draft",
  };

  const createGlobal = await inject(harness, {
    method: "POST",
    url: "/api/v1/voices",
    headers: MUTATION_HEADERS,
    payload: { ...base, projectId: null, name: "ru_RU-denis-medium" },
  });
  assert.equal(createGlobal.statusCode, 201, createGlobal.body);
  const globalVoice = createGlobal.json();
  assert.equal(globalVoice.projectId, null);
  assert.equal(globalVoice.availability, "missing"); // file not present

  // duplicate in same global scope
  const dup = await inject(harness, {
    method: "POST",
    url: "/api/v1/voices",
    headers: MUTATION_HEADERS,
    payload: { ...base, projectId: null, name: "ru_RU-denis-medium" },
  });
  assert.equal(dup.statusCode, 409, dup.body);
  assert.equal(dup.json().error.code, "VOICE_MODEL_DUPLICATE");

  // same name/version allowed in different project scope
  const createProjectVoice = await inject(harness, {
    method: "POST",
    url: "/api/v1/voices",
    headers: MUTATION_HEADERS,
    payload: { ...base, projectId: project.id, name: "ru_RU-denis-medium" },
  });
  assert.equal(createProjectVoice.statusCode, 201, createProjectVoice.body);

  // same in another project also allowed
  const createProjectVoice2 = await inject(harness, {
    method: "POST",
    url: "/api/v1/voices",
    headers: MUTATION_HEADERS,
    payload: { ...base, projectId: project2.id, name: "ru_RU-denis-medium", modelCardAssetId: assetId2 },
  });
  assert.equal(createProjectVoice2.statusCode, 201, createProjectVoice2.body);

  // list global + project
  const listRes = await inject(harness, {
    url: `/api/v1/voices?projectId=${encodeURIComponent(project.id)}&includeGlobal=true`,
  });
  assert.equal(listRes.statusCode, 200, listRes.body);
  const items = listRes.json().items;
  assert.equal(items.filter((v) => v.name === "ru_ru-denis-medium").length >= 2, true);

  // update
  const patchRes = await inject(harness, {
    method: "PATCH",
    url: `/api/v1/voices/${encodeURIComponent(globalVoice.id)}`,
    headers: MUTATION_HEADERS,
    payload: { status: "approved" },
  });
  assert.equal(patchRes.statusCode, 200, patchRes.body);
  assert.equal(patchRes.json().status, "approved");
});
