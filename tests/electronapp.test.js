//==============================================================================
// 진짜 Electron 으로 예제를 돌리는 시험. (창을 띄우지 않습니다. GDK 자리는 fakegdk.c 입니다)
//
// ELECTRON_PATH 에 Electron 의 실행 파일을 넘겼을 때만 돕니다. (맥과 리눅스, 윈도우는 .github/workflows/gdk.yml 이 진짜 DLL 로 봅니다)
//   ELECTRON_PATH=<실행 파일> node --test tests/electronapp.test.js
//==============================================================================
"use strict";
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const test = require("node:test");
const assert = require("node:assert/strict");
const { createTemporaryDirectory } = require("./fakegdk.js");
const { stageElectronApp } = require("./electron/stage.js");

const isReady = process.platform !== "win32" && process.env.ELECTRON_PATH !== undefined;


test("예제가 진짜 Electron 에서 로그인, 도전 과제, 세이브까지 간다", { skip: !isReady, timeout: 120000 }, (testContext) => {
	const appDirectory = createTemporaryDirectory(testContext, "electron");
	const saveDirectory = createTemporaryDirectory(testContext, "electronsave");
	stageElectronApp(appDirectory);
	const libraryPath = path.join(appDirectory, "examples", "electron", "xgameruntime.thunks.dll");
	const compiled = spawnSync("cc", ["-shared", "-fPIC", "-o", libraryPath, path.join(__dirname, "fakegdk.c"), "-lpthread"], { encoding: "utf8" });
	assert.equal(compiled.status, 0, compiled.stderr);
	fs.symlinkSync(libraryPath, path.join(path.dirname(libraryPath), "Microsoft.Xbox.Services.C.Thunks.dll"));
	const checkPath = path.join(appDirectory, "check.json");
	const run = spawnSync(process.env.ELECTRON_PATH, [appDirectory, "--user-data-dir=" + path.join(appDirectory, "profile")], {
		encoding: "utf8",
		timeout: 90000,
		env: { ...process.env, XBOX_GDK_CHECK_PATH: checkPath, FAKE_GDK_SAVE_DIRECTORY: saveDirectory },
	});
	assert.equal(run.status, 0, run.stderr);
	const report = JSON.parse(fs.readFileSync(checkPath, "utf8"));
	assert.equal(report.failure, undefined);
	assert.equal(report.isQuit, true);
	assert.equal(report.user, "로그인: 바닐라#1234");
	const userText = "{\"value\":{\"id\":\"18446744073709551615\",\"displayName\":\"바닐라#1234\",\"isGuest\":true},\"error\":null}";
	assert.match(report.lines[7], /^readSave: "저장한 때 .*"$/);
	const lines = report.lines.filter((line, index) => index !== 7);
	assert.deepEqual(lines, [
		"start: {\"value\":null,\"error\":null}",
		"signInSilent: " + userText,
		"signInAllowUi: " + userText,
		"achievement: {\"error\":null}",
		"openSave: {\"value\":0,\"error\":null}",
		"writeSave: true",
		"listSave: [\"example.slot\"]",
		"removeSave: \"지움\"",
		"listSave: []",
	]);
	testContext.diagnostic("Electron " + report.electron + ", Node " + report.node);
});
