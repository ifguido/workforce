import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { archiveName, lookupShasum } from "../scripts/fetch-node.mjs";
import { verifySymlinksInside } from "../scripts/stage-workforce.mjs";

test("fetch-node: archive names and SHASUMS256 lookup", () => {
  assert.equal(archiveName("darwin", "arm64"), "node-v24.24.0-darwin-arm64.tar.gz");
  assert.equal(archiveName("win32", "x64"), "node-v24.24.0-win-x64.zip");
  const body = [
    "a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14  node-v24.24.0-darwin-arm64.tar.gz",
    "97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc  node-v24.24.0-win-x64.zip",
  ].join("\n");
  assert.equal(lookupShasum(body, "node-v24.24.0-win-x64.zip"), "97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc");
  assert.equal(lookupShasum(body, "node-v24.24.0-darwin-arm64.tar"), null);
});

test("stage-workforce: symlinks must be relative and stay inside the staged tree", { skip: process.platform === "win32" }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "wf-links-"));
  fs.mkdirSync(path.join(root, "a"));
  fs.symlinkSync("a", path.join(root, "ok"));
  assert.equal(verifySymlinksInside(root), 1);
  fs.symlinkSync("../../etc", path.join(root, "escape"));
  assert.throws(() => verifySymlinksInside(root), /escapes|ENOENT/);
  fs.rmSync(path.join(root, "escape"));
  fs.symlinkSync("/etc", path.join(root, "abs"));
  assert.throws(() => verifySymlinksInside(root), /absolute/);
});
