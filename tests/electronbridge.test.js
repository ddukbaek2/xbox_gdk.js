//==============================================================================
// 게임 창에서 메인 프로세스까지 잇는 시험. (Electron 자리만 가짜입니다. preload.js, attachElectron, xboxplatformservice.js 는 그대로 돌립니다)
//==============================================================================
"use strict";
const fs = require("fs");
const Module = require("module");
const { EventEmitter } = require("events");
const test = require("node:test");
const assert = require("node:assert/strict");
const { RESULT_OK, RESULT_PENDING, createFakeGdk, peekPromise, createTemporaryDirectory } = require("./fakegdk.js");


//==============================================================================
// vanilla.js 의 자리. (이 모듈이 쓰는 다섯 이름만. 진짜 vanilla.js 로는 vanillachrome.test.js 가 봅니다)
//==============================================================================
class PlatformServiceError extends Error {
	constructor(kind, code, operation) {
		super(operation + ": " + kind);
		Object.assign(this, { kind, code, operation });
	}
}
const standInVanilla = {
	PlatformService: class {},
	PlatformServiceError,
	PlatformServiceErrorKind: { notAvailable: "notAvailable", notInitialized: "notInitialized", cancelled: "cancelled", failed: "failed" },
	PlatformUser: class {
		constructor(id, displayName, isGuest) {
			Object.assign(this, { id, displayName, isGuest });
		}
	},
	SaveStorage: class {},
};


//==============================================================================
// 가짜 Electron 하나. (주고받는 값은 진짜처럼 구조화 복제로 옮깁니다)
//==============================================================================
function createFakeElectron() {
	const handlers = new Map();
	const ipcMain = new EventEmitter();
	ipcMain.handle = (channel, handler) => {
		assert.ok(!handlers.has(channel));
		handlers.set(channel, handler);
	};
	const app = new EventEmitter();
	const sender = new EventEmitter();
	const rendererEvents = new EventEmitter();
	sender.send = (channel, ...values) => {
		rendererEvents.emit(channel, {}, ...structuredClone(values));
	};
	const ipcRenderer = {
		on: (channel, listener) => rendererEvents.on(channel, listener),
		invoke: async (channel, ...values) => structuredClone(await handlers.get(channel)({ sender }, ...structuredClone(values))),
		sendSync: (channel, ...values) => {
			const event = { sender };
			ipcMain.emit(channel, event, ...structuredClone(values));
			assert.ok(Object.hasOwn(event, "returnValue"), "returnValue 를 채우지 않으면 창이 멈춘다");
			return structuredClone(event.returnValue);
		},
	};
	const exposed = {};
	const contextBridge = {
		exposeInMainWorld: (name, value) => {
			exposed[name] = value;
		},
	};
	const loadPreload = () => {
		const originalLoad = Module._load;
		Module._load = (request, ...rest) => (request === "electron" ? { contextBridge, ipcRenderer } : originalLoad(request, ...rest));
		try {
			delete require.cache[require.resolve("../electron/preload.js")];
			require("../electron/preload.js");
		}
		finally {
			Module._load = originalLoad;
		}
		return exposed.xboxBridge;
	};
	return { ipcMain, app, sender, loadPreload };
}


//==============================================================================
// 메인 프로세스에 잇고 창 쪽 서비스를 만든다.
//==============================================================================
async function createAttached(testContext, prepare = () => {}) {
	const { fake, xboxApi, initialize } = createFakeGdk();
	const electron = createFakeElectron();
	prepare(fake);
	// 가짜 koffi 를 읽게 먼저 시작한다. (attachElectron 안의 initXbox 는 이미 시작했으면 그대로 둔다)
	let isStarted = true;
	try {
		initialize();
	}
	catch (error) {
		isStarted = false;
	}
	const startError = xboxApi.attachElectron(electron.ipcMain, electron.app, { serviceConfigurationId: "scid-test", isAchievementEnabled: true });
	assert.equal(startError === null, isStarted);
	testContext.after(() => {
		electron.app.emit("will-quit");
	});
	const { createXboxPlatformService } = await import("../vanilla/xboxplatformservice.js");
	const xboxBridge = electron.loadPreload();
	return { fake, xboxApi, electron, startError, xboxBridge, service: createXboxPlatformService(standInVanilla, xboxBridge) };
}


test("창에서 로그인, 도전 과제, 세이브까지 간다", async (testContext) => {
	const { fake, service, xboxBridge } = await createAttached(testContext);
	assert.equal(service.getName(), "gdk");
	await assert.rejects(service.signIn("silent"), { kind: "notInitialized" });
	await service.initialize();
	assert.ok(service instanceof standInVanilla.PlatformService);
	await assert.rejects(service.requestSaveStorage(), { kind: "notSignedIn", operation: "requestSaveStorage" });
	const user = await service.signIn("silent");
	assert.ok(user instanceof standInVanilla.PlatformUser);
	assert.deepEqual({ ...user }, { id: "2814639011617876", displayName: "바닐라#1234", isGuest: false });
	assert.equal(service.getSignedInUser(), user);
	await service.setAchievementProgress("7", 50);
	assert.ok(fake.callList.includes("achievement 2814639011617876 7 50"));

	fake.saveDirectory = createTemporaryDirectory(testContext, "bridge");
	const saveStorage = await service.requestSaveStorage();
	assert.ok(saveStorage instanceof standInVanilla.SaveStorage);
	assert.equal(saveStorage.writeText("slot/1", "글"), true);
	assert.equal(saveStorage.readText("slot/1"), "글");
	assert.equal(saveStorage.readText("slot/2"), null);
	assert.deepEqual(saveStorage.listKeys("slot"), ["slot/1"]);
	assert.deepEqual(fs.readdirSync(fake.saveDirectory), ["slot%2F1"]);
	saveStorage.removeText("slot/1");
	assert.deepEqual(saveStorage.listKeys(""), []);

	// 폴더마다 번호가 따로라, 다음 사용자의 폴더를 열어도 앞 저장소는 앞 폴더를 가리킨다.
	const firstDirectory = fake.saveDirectory;
	fake.saveDirectory = createTemporaryDirectory(testContext, "bridgesecond");
	const secondStorage = await service.requestSaveStorage();
	assert.equal(saveStorage.writeText("slot", "first"), true);
	assert.equal(secondStorage.readText("slot"), null);
	assert.deepEqual(fs.readdirSync(firstDirectory), ["slot"]);

	// 열지 않은 번호와 글이 아닌 값은 받지 않는다. (창은 멈추지 않는다)
	assert.equal(xboxBridge.readSaveText(9, "slot"), null);
	assert.equal(xboxBridge.readSaveText("length", "slot"), null);
	assert.equal(xboxBridge.writeSaveText(0, "slot", 5), false);
	assert.deepEqual(xboxBridge.listSaveKeys(-1, ""), []);
});

test("기기에서 로그아웃하면 창에 한 번 알리고, 다시 연 창은 로그인한 사용자를 이어받는다", async (testContext) => {
	const { fake, service, xboxBridge } = await createAttached(testContext);
	await service.initialize();
	await service.signIn("allowUi");
	const { createXboxPlatformService } = await import("../vanilla/xboxplatformservice.js");
	service.shutdown();
	assert.equal(service.getSignedInUser(), null);
	const reopened = createXboxPlatformService(standInVanilla, xboxBridge);
	await reopened.initialize();
	assert.equal(reopened.getSignedInUser().displayName, "바닐라#1234");
	assert.equal(reopened.takeUserChanged(), false);
	fake.userState = 2;
	await new Promise((resolve) => setTimeout(resolve, 60));
	assert.equal(reopened.getSignedInUser(), null);
	assert.equal(reopened.takeUserChanged(), true);
	assert.equal(reopened.takeUserChanged(), false);
	assert.equal(service.takeUserChanged(), false);
});

test("끝내면 기다리던 청은 cancelled 이고, 늦게 끝난 로그인은 넣지 않는다", async (testContext) => {
	const { fake, service, electron, xboxApi } = await createAttached(testContext);
	await service.initialize();
	fake.nextStatus = RESULT_PENDING;
	const signIn = service.signIn("allowUi");
	assert.equal(await peekPromise(signIn), null);
	service.shutdown();
	await assert.rejects(signIn, { kind: "cancelled", operation: "signIn" });
	for (const asyncBlock of fake.statusMap.keys()) {
		fake.statusMap.set(asyncBlock, RESULT_OK);
	}
	await new Promise((resolve) => setTimeout(resolve, 60));
	assert.equal(service.getSignedInUser(), null);
	assert.notEqual(xboxApi.getSignedInUser(), null);
	electron.app.emit("will-quit");
	assert.equal(fake.openHandleCount, 0);
});

test("시작하지 못한 까닭이 창까지 오고, 다리가 없으면 notAvailable", async (testContext) => {
	const { startError, service, xboxBridge } = await createAttached(testContext, (fake) => {
		fake.runtimeInitializeCode = 0x89240101 | 0;
	});
	assert.equal(startError.kind, "notAvailable");
	await assert.rejects(service.initialize(), { kind: "notAvailable", code: 0x89240101 | 0, operation: "XGameRuntimeInitialize" });
	assert.deepEqual(await xboxBridge.signIn("silent"), { value: null, error: { kind: "notInitialized", code: 0, operation: "signIn" } });
	service.shutdown();
	const { createXboxPlatformService } = await import("../vanilla/xboxplatformservice.js");
	await assert.rejects(createXboxPlatformService(standInVanilla).initialize(), { kind: "notAvailable", code: 0 });
});
