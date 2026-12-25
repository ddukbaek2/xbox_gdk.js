//==============================================================================
// 진짜 koffi 로 네이티브 함수를 부르는 시험. (fakegdk.c 를 그때 컴파일해 GDK 의 DLL 이름으로 둡니다. 컴파일러가 없거나 윈도우면 건너뜁니다)
//==============================================================================
"use strict";
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const test = require("node:test");
const assert = require("node:assert/strict");
const xboxApi = require("../xbox_gdk.js");
const { createTemporaryDirectory } = require("./fakegdk.js");

const isCompilerFound = process.platform !== "win32" && spawnSync("cc", ["--version"]).status === 0;


//==============================================================================
// 약속이 풀릴 때까지 프레임을 돌린다. (사이마다 자바스크립트 메모리를 어질러 자리가 옮겨질 틈을 준다)
//==============================================================================
async function runUntilSettled(promise) {
	let isSettled = false;
	const settle = () => {
		isSettled = true;
	};
	promise.then(settle, settle);
	while (!isSettled) {
		xboxApi.runXboxFrame();
		Array.from({ length: 1000 }, (value, index) => Buffer.from("garbage " + index));
		if (globalThis.gc !== undefined) {
			globalThis.gc();
		}
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
	return promise;
}


test("비동기 칸과 글이 끝날 때까지 살아 있고, 인자가 GDK 의 꼴대로 간다", { skip: !isCompilerFound }, async (testContext) => {
	const libraryDirectory = createTemporaryDirectory(testContext, "native");
	const saveDirectory = createTemporaryDirectory(testContext, "nativesave");
	const libraryPath = path.join(libraryDirectory, "xgameruntime.thunks.dll");
	const compiled = spawnSync("cc", ["-shared", "-fPIC", "-o", libraryPath, path.join(__dirname, "fakegdk.c"), "-lpthread"], { encoding: "utf8" });
	assert.equal(compiled.status, 0, compiled.stderr);
	// 같은 파일을 두 이름으로 연다. (작업 줄의 주소를 두 DLL 이 같이 본다)
	fs.symlinkSync(libraryPath, path.join(libraryDirectory, "Microsoft.Xbox.Services.C.Thunks.dll"));
	process.env.FAKE_GDK_SAVE_DIRECTORY = saveDirectory;
	xboxApi.initXbox({ libraryDirectory, serviceConfigurationId: "scid-네이티브", isAchievementEnabled: true });
	const user = await runUntilSettled(xboxApi.signIn("silent"));
	// 가장 큰 사용자 번호도 끝자리까지 그대로다.
	assert.deepEqual(user, { id: "18446744073709551615", displayName: "바닐라#1234", isGuest: true });
	await runUntilSettled(xboxApi.setAchievementProgress("도전 7", 100));
	await assert.rejects(xboxApi.setAchievementProgress("다른 것", 100), { kind: "failed", code: 0x80070057 | 0 });
	const openedDirectory = await runUntilSettled(xboxApi.openSaveDirectory());
	assert.equal(openedDirectory, saveDirectory + "/scid-네이티브");
	assert.equal(xboxApi.writeSaveText(openedDirectory, "slot", "글"), true);
	assert.equal(xboxApi.readSaveText(openedDirectory, "slot"), "글");
	const cancelled = xboxApi.openSaveDirectory();
	xboxApi.shutdownXbox();
	await assert.rejects(cancelled, { kind: "cancelled", code: 0x80004004 | 0 });
});
