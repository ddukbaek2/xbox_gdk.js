//==============================================================================
// 가짜 GDK 로 보는 시험. (앞의 열은 vanilla-engine 의 gdkfunctions.rs, gdk.rs 시험과 같은 것을 봅니다)
//==============================================================================
"use strict";
const fs = require("fs");
const path = require("path");
const test = require("node:test");
const assert = require("node:assert/strict");
const koffi = require("koffi");
const { RESULT_OK, RESULT_PENDING, RESULT_ABORT, createFakeGdk, peekPromise, createTemporaryDirectory } = require("./fakegdk.js");


//==============================================================================
// 로그인까지 한 것.
//==============================================================================
async function createSignedIn(options) {
	const created = createFakeGdk();
	created.initialize(options);
	const signIn = created.xboxApi.signIn("silent");
	created.xboxApi.runXboxFrame();
	await signIn;
	return created;
}


test("GDK 에 넘기는 꼴의 크기와 자리가 맞는다", async () => {
	const { fake } = await createSignedIn();
	const pointerSize = koffi.sizeof("void *");
	const asyncBlockType = fake.allocatedTypes[0];
	assert.equal(koffi.sizeof(asyncBlockType), pointerSize * 7);
	assert.equal(koffi.offsetof(asyncBlockType, "callback"), pointerSize * 2);
	assert.equal(koffi.offsetof(asyncBlockType, "internal"), pointerSize * 3);
	const initializeArgumentsType = koffi.type(fake.declarations.XblInitialize.argumentTypes[0]).ref;
	assert.equal(koffi.sizeof(initializeArgumentsType), pointerSize * 2);
});

test("없는 함수가 있으면 그 이름을 알린다", () => {
	const { fake, initialize } = createFakeGdk();
	fake.missingSymbolName = "XblContextCreateHandle";
	assert.throws(() => initialize(), { name: "XboxError", kind: "notAvailable", code: 0, operation: "XblContextCreateHandle" });
	assert.deepEqual(fake.callList, []);
});

test("로그인은 일이 끝난 뒤의 runXboxFrame 에서 풀린다", async () => {
	const { fake, xboxApi, initialize } = createFakeGdk();
	fake.nextStatus = RESULT_PENDING;
	initialize();
	const signIn = xboxApi.signIn("allowUi");
	xboxApi.runXboxFrame();
	assert.equal(await peekPromise(signIn), null);
	assert.equal(xboxApi.getSignedInUser(), null);
	for (const asyncBlock of fake.statusMap.keys()) {
		fake.statusMap.set(asyncBlock, RESULT_OK);
	}
	xboxApi.runXboxFrame();
	const user = await signIn;
	assert.deepEqual(user, { id: "2814639011617876", displayName: "바닐라#1234", isGuest: false });
	assert.deepEqual(xboxApi.getSignedInUser(), user);
	assert.ok(fake.callList.includes("userAdd 4"));
});

test("로그인이 안 된 까닭을 갈래로 나눈다", async () => {
	const cases = [[0x89245106 | 0, "notSignedIn"], [RESULT_ABORT, "cancelled"], [0x89245108 | 0, "notConfigured"], [0x89245115 | 0, "notConfigured"], [0x89245116 | 0, "failed"], [0x80070005 | 0, "failed"]];
	for (const [statusCode, kind] of cases) {
		const { fake, xboxApi, initialize } = createFakeGdk();
		fake.nextStatus = statusCode;
		initialize();
		const signIn = xboxApi.signIn("silent");
		xboxApi.runXboxFrame();
		await assert.rejects(signIn, { name: "XboxError", kind, code: statusCode, operation: "signIn" });
		assert.ok(fake.callList.includes("userAdd 1"));
		assert.equal(fake.allocatedCount, 0);
	}
});

test("두 번 로그인해도 손잡이는 하나만 든다", async () => {
	const { fake, xboxApi, initialize } = createFakeGdk();
	initialize();
	const firstSignIn = xboxApi.signIn("silent");
	const secondSignIn = xboxApi.signIn("silent");
	xboxApi.runXboxFrame();
	assert.deepEqual(await firstSignIn, await secondSignIn);
	// 작업 줄, 사용자, 컨텍스트 하나씩.
	assert.equal(fake.openHandleCount, 3);
});

test("세이브 폴더는 로그인한 뒤에만 받고, 서비스 구성 번호를 넘기며, GDK 가 준 폴더에 쓴다", async (testContext) => {
	const signedOut = createFakeGdk();
	signedOut.initialize();
	await assert.rejects(signedOut.xboxApi.openSaveDirectory(), { kind: "notSignedIn" });
	const { fake, xboxApi } = await createSignedIn();
	fake.saveDirectory = path.join(createTemporaryDirectory(testContext, "사용자"), "save");
	const openSaveDirectory = xboxApi.openSaveDirectory();
	assert.equal(fake.allocatedCount, 2);
	xboxApi.runXboxFrame();
	const saveDirectory = await openSaveDirectory;
	assert.equal(fake.allocatedCount, 0);
	assert.equal(saveDirectory, fake.saveDirectory);
	assert.equal(xboxApi.writeSaveText(saveDirectory, "slot", "text"), true);
	assert.equal(fs.readFileSync(path.join(fake.saveDirectory, "slot"), "utf8"), "text");
	assert.ok(fake.callList.includes("saveDirectory scid-test"));
});

test("도전 과제: 진행도는 100 까지, 이미 채운 것은 성공", async () => {
	const { fake, xboxApi } = await createSignedIn();
	fake.nextStatus = 0x80190130 | 0;
	const progress = xboxApi.setAchievementProgress("7", 150);
	xboxApi.runXboxFrame();
	assert.equal(await progress, undefined);
	assert.ok(fake.callList.includes("achievement 2814639011617876 7 100"));
	fake.nextStatus = 0x80070005 | 0;
	const failed = xboxApi.setAchievementProgress("7", 99.9);
	xboxApi.runXboxFrame();
	await assert.rejects(failed, { kind: "failed", code: 0x80070005 | 0, operation: "setAchievementProgress" });
	assert.ok(fake.callList.includes("achievement 2814639011617876 7 99"));
	assert.equal(fake.allocatedCount, 0);
});

test("로그아웃하면 사용자를 놓고 한 번 알린다", async () => {
	const { fake, xboxApi } = await createSignedIn();
	let changedCount = 0;
	xboxApi.setUserChangedListener(() => {
		assert.equal(xboxApi.getSignedInUser(), null);
		changedCount += 1;
	});
	xboxApi.runXboxFrame();
	assert.equal(changedCount, 0);
	fake.userState = 2;
	// 그 사용자의 손잡이를 쓰는 일이 남아 있으면 놓지 않는다.
	fake.nextStatus = RESULT_PENDING;
	const openSaveDirectory = xboxApi.openSaveDirectory();
	xboxApi.runXboxFrame();
	assert.equal(changedCount, 0);
	for (const asyncBlock of fake.statusMap.keys()) {
		fake.statusMap.set(asyncBlock, RESULT_ABORT);
	}
	xboxApi.runXboxFrame();
	await assert.rejects(openSaveDirectory, { kind: "cancelled" });
	assert.equal(changedCount, 1);
	assert.equal(xboxApi.getSignedInUser(), null);
	xboxApi.runXboxFrame();
	assert.equal(changedCount, 1);
	assert.equal(fake.openHandleCount, 1);
});

test("끝내면 남은 일은 cancelled 로 풀리고, 켠 차례의 거꾸로 놓으며, 두 번 끝내도 한 번만 놓는다", async () => {
	const { fake, xboxApi, initialize } = await createSignedIn();
	fake.nextStatus = RESULT_PENDING;
	const openSaveDirectory = xboxApi.openSaveDirectory();
	fake.callList = [];
	xboxApi.shutdownXbox();
	xboxApi.shutdownXbox();
	await assert.rejects(openSaveDirectory, { kind: "cancelled" });
	assert.equal(fake.openHandleCount, 0);
	assert.equal(fake.allocatedCount, 0);
	assert.deepEqual(fake.callList, ["contextCloseHandle", "userCloseHandle", "serviceCleanup", "taskQueueCloseHandle", "runtimeUninitialize"]);
	// 다시 시작할 수 있다.
	initialize();
	const signIn = xboxApi.signIn();
	xboxApi.runXboxFrame();
	assert.equal((await signIn).id, "2814639011617876");
	xboxApi.shutdownXbox();
	assert.equal(fake.openHandleCount, 0);
});

test("시작이 실패하면 켠 것만 되돌린다", async () => {
	const missing = createFakeGdk();
	missing.fake.runtimeInitializeCode = 0x89240101 | 0;
	assert.throws(() => missing.initialize(), { kind: "notAvailable", code: 0x89240101 | 0, operation: "XGameRuntimeInitialize", message: "XGameRuntimeInitialize: notAvailable (0x89240101)" });
	missing.xboxApi.shutdownXbox();
	assert.deepEqual(missing.fake.callList, ["runtimeInitialize"]);

	const refused = createFakeGdk();
	refused.fake.serviceInitializeCode = 0x80070057 | 0;
	assert.throws(() => refused.initialize(), { kind: "failed", operation: "XblInitialize" });
	await assert.rejects(refused.xboxApi.signIn("silent"), { kind: "notInitialized" });
	refused.xboxApi.shutdownXbox();
	assert.equal(refused.fake.openHandleCount, 0);
	assert.deepEqual(refused.fake.callList, ["runtimeInitialize", "serviceInitialize scid-test", "taskQueueCloseHandle", "runtimeUninitialize"]);
});

test("도전 과제를 끄면 엑스박스 서비스 DLL 을 열지 않는다", async () => {
	const { fake, xboxApi } = await createSignedIn({ isAchievementEnabled: false });
	assert.deepEqual(fake.loadedLibraryNames, ["xgameruntime.thunks.dll"]);
	await assert.rejects(xboxApi.setAchievementProgress("7", 100), { kind: "notConfigured", code: 0 });
	xboxApi.shutdownXbox();
	assert.ok(!fake.callList.includes("serviceCleanup"));
	assert.equal(fake.openHandleCount, 0);
});

test("DLL 은 새 이름부터 열고, 기대는 DLL 을 먼저 열며, 없으면 이름과 까닭을 알린다", (testContext) => {
	const libraryDirectory = createTemporaryDirectory(testContext, "library");
	for (const libraryName of ["libHttpClient.dll", "XCurl.dll"]) {
		fs.writeFileSync(path.join(libraryDirectory, libraryName), "");
	}
	const { fake, xboxApi, initialize } = createFakeGdk();
	fake.missingLibraryNames = ["Microsoft.Xbox.Services.C.Thunks.dll"];
	initialize({ libraryDirectory });
	assert.deepEqual(fake.loadedLibraryNames, ["xgameruntime.thunks.dll", "XCurl.dll", "libHttpClient.dll", "Microsoft.Xbox.Services.GDK.C.Thunks.dll"]);
	xboxApi.shutdownXbox();

	const missing = createFakeGdk();
	missing.fake.missingLibraryNames = ["xgameruntime.thunks.dll"];
	assert.throws(() => missing.initialize(), (error) => {
		assert.deepEqual([error.kind, error.code, error.operation], ["notAvailable", 0, "xgameruntime.thunks.dll"]);
		assert.match(error.cause.message, /Failed to load/);
		return true;
	});
	missing.xboxApi.runXboxFrame();
	missing.xboxApi.shutdownXbox();
});

test("번호가 비었거나 틀린 것은 notConfigured, 모르는 로그인 방식은 notSupported", async () => {
	const empty = createFakeGdk();
	assert.throws(() => empty.initialize({ serviceConfigurationId: "" }), { kind: "notConfigured", operation: "XblInitialize" });
	assert.equal(empty.fake.openHandleCount, 0);
	const { xboxApi, fake } = await createSignedIn({ serviceConfigurationId: "", isAchievementEnabled: false });
	await assert.rejects(xboxApi.openSaveDirectory(), { kind: "notConfigured" });
	const signedOut = createFakeGdk();
	signedOut.initialize();
	await assert.rejects(signedOut.xboxApi.signIn("other"), { kind: "notSupported" });
	assert.equal(fake.allocatedCount, 0);
	const refused = createFakeGdk();
	refused.fake.contextCreateCode = 0x80070005 | 0;
	refused.initialize();
	const signIn = refused.xboxApi.signIn();
	refused.xboxApi.runXboxFrame();
	await signIn;
	await assert.rejects(refused.xboxApi.setAchievementProgress("7", 1), { kind: "failed", code: 0x80070005 | 0 });
});
