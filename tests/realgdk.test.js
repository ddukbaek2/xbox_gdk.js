//==============================================================================
// 진짜 GDK 의 DLL 로 보는 시험. (윈도우, .github/workflows/gdk.yml)
//
// XBOX_GDK_LIBRARY_PATH 에 DLL 넷이 있는 폴더를 넘겼을 때만 돕니다.
// 게이밍 서비스가 깔려 있으면 화면 없는 로그인이 끝날 때까지, 없으면 GDK 가 준 오류 번호까지 봅니다. 어느 쪽이든 함수를 다 찾고 무너지지 않아야 합니다.
//==============================================================================
"use strict";
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const test = require("node:test");
const assert = require("node:assert/strict");
const { createTemporaryDirectory } = require("./fakegdk.js");

const LIBRARY_NAMES = ["xgameruntime.thunks.dll", "Microsoft.Xbox.Services.C.Thunks.dll", "libHttpClient.dll", "XCurl.dll"];
const SERVICE_LIBRARY_NAME = LIBRARY_NAMES[1];
const libraryPath = process.env.XBOX_GDK_LIBRARY_PATH;
const options = { skip: process.platform !== "win32" || libraryPath === undefined };


//==============================================================================
// DLL 을 골라 둔 폴더에서 한 번 시작해 본다.
//==============================================================================
function probe(testContext, name, libraryNames, isAchievementEnabled, extraPath = "") {
	const libraryDirectory = createTemporaryDirectory(testContext, name);
	for (const libraryName of libraryNames) {
		fs.copyFileSync(path.join(libraryPath, libraryName), path.join(libraryDirectory, libraryName));
	}
	const environment = { ...process.env };
	const pathName = Object.keys(environment).find((key) => key.toLowerCase() === "path");
	environment[pathName] = extraPath + ";" + environment[pathName];
	const run = spawnSync(process.execPath, [path.join(__dirname, "realgdk", "probe.js"), libraryDirectory, String(isAchievementEnabled)], { encoding: "utf8", timeout: 60000, env: environment });
	assert.equal(run.status, 0, name + " " + run.status + " " + run.signal + " " + run.stderr);
	testContext.diagnostic(name + ": " + run.stdout.trim());
	const result = JSON.parse(run.stdout);
	const directories = Object.fromEntries(Object.entries(result.modules).map(([moduleName, modulePath]) => [moduleName, modulePath === null ? null : fs.realpathSync.native(path.dirname(modulePath))]));
	return { ...result, directories, libraryDirectory: fs.realpathSync.native(libraryDirectory) };
}


//==============================================================================
// 함수를 다 찾은 뒤까지 갔는지. (시작했거나, GDK 가 번호를 준 오류여야 한다)
//==============================================================================
function assertReachedRuntime(result) {
	if (result.startError === null) {
		assert.notEqual(result.signIn, "끝나지 않음");
	}
	else {
		assert.notEqual(result.startError.code, 0, JSON.stringify(result.startError));
	}
}


test("넷이 다 있는 폴더에서 함수를 다 찾고, 기대는 DLL 도 그 폴더의 것을 쓴다", options, (testContext) => {
	// PATH 앞쪽에 이름만 같은 다른 DLL 을 둔다. (골라 가면 함수가 없어 못 연다)
	const decoyDirectory = createTemporaryDirectory(testContext, "decoy");
	for (const libraryName of ["libHttpClient.dll", "XCurl.dll"]) {
		fs.copyFileSync(path.join(libraryPath, "xgameruntime.thunks.dll"), path.join(decoyDirectory, libraryName));
	}
	const result = probe(testContext, "full", LIBRARY_NAMES, true, decoyDirectory);
	assertReachedRuntime(result);
	for (const libraryName of LIBRARY_NAMES) {
		assert.equal(result.directories[libraryName], result.libraryDirectory, libraryName);
	}
});

test("도전 과제를 끄면 게이밍 런타임만 연다", options, (testContext) => {
	const result = probe(testContext, "runtime", LIBRARY_NAMES, false);
	assertReachedRuntime(result);
	assert.equal(result.directories["xgameruntime.thunks.dll"], result.libraryDirectory);
	assert.equal(result.modules[SERVICE_LIBRARY_NAME], null);
	assert.equal(result.modules["libHttpClient.dll"], null);
});

test("DLL 이 없으면 그 이름으로 notAvailable", options, (testContext) => {
	const empty = probe(testContext, "empty", [], true);
	assert.deepEqual([empty.startError.kind, empty.startError.code, empty.startError.operation], ["notAvailable", 0, "xgameruntime.thunks.dll"]);
	const lacking = probe(testContext, "lacking", LIBRARY_NAMES.slice(0, 2), true);
	assert.deepEqual([lacking.startError.kind, lacking.startError.code, lacking.startError.operation], ["notAvailable", 0, SERVICE_LIBRARY_NAME]);
});
