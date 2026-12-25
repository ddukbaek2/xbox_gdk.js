//==============================================================================
// 묶은 예제를 띄워 결과 보기. (.github/workflows/gdk.yml)
//   node runpackagedapp.js <실행 파일> <결과를 적을 파일>
//
// 창 없이 단추를 차례로 누르고 스스로 끝납니다(tests/electron/main.js). DLL 을 다 열고 시작을 부른 데까지 갔는지 봅니다.
//==============================================================================
"use strict";
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const assert = require("node:assert/strict");

const executablePath = path.resolve(process.argv[2]);
const checkPath = path.resolve(process.argv[3]);
const run = spawnSync(executablePath, [], { encoding: "utf8", timeout: 120000, env: { ...process.env, XBOX_GDK_CHECK_PATH: checkPath } });
console.log("끝난 번호 " + run.status + " " + (run.signal ?? "") + "\n" + run.stdout + run.stderr);
const reportText = fs.readFileSync(checkPath, "utf8");
console.log(reportText);
const report = JSON.parse(reportText);
assert.equal(run.status, 0);
assert.equal(report.failure, undefined);
assert.equal(report.isPackaged, true);
assert.equal(report.isQuit, true);
const startResult = JSON.parse(report.lines[0].slice("start: ".length));
// 이 기계에 게이밍 서비스가 없으면 GDK 가 번호를 준 오류여야 합니다. (DLL 을 못 열었거나 함수를 못 찾았으면 번호가 0 입니다)
assert.ok(startResult.error === null || startResult.error.code !== 0, report.lines[0]);
