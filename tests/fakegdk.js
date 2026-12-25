//==============================================================================
// 시험에 쓰는 가짜 GDK. (vanilla-engine 의 gdk.rs 시험에 있는 가짜 함수 표와 같은 동작)
//
// koffi 의 load 만 바꿔치기합니다. xbox_gdk.js 는 DLL 을 열고 이름으로 함수를 찾는 길을 그대로 지나고, 메모리(alloc, encode, decode)는 진짜 koffi 를 씁니다.
//==============================================================================
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("node:assert/strict");
const koffi = require("koffi");

const RESULT_OK = 0;
const RESULT_PENDING = 0x8000000A | 0;
const RESULT_ABORT = 0x80004004 | 0;
const TASK_QUEUE = 0x10n;
const USER_HANDLE = 0x20n;
const SERVICE_CONTEXT = 0x30n;
const USER_NUMBER = 2814639011617876;
const LIBRARY_DIRECTORY = path.resolve("fake-gdk");


//==============================================================================
// 가짜 GDK 하나와, 그것을 여는 새 xbox_gdk.js.
//==============================================================================
function createFakeGdk() {
	const fake = {
		callList: [], // 부른 차례. (끝내는 차례를 봅니다)
		statusMap: new Map(), // 비동기 칸마다의 상태 번호.
		runtimeInitializeCode: RESULT_OK,
		serviceInitializeCode: RESULT_OK,
		contextCreateCode: RESULT_OK,
		nextStatus: RESULT_OK, // 새 비동기 일의 처음 상태.
		openHandleCount: 0, // 열린 손잡이의 수. (사용자, 컨텍스트, 작업 줄)
		userState: 0,
		saveDirectory: "",
		missingSymbolName: "", // 없는 것으로 칠 함수 이름.
		missingLibraryNames: [], // 없는 것으로 칠 DLL 이름.
		loadedLibraryNames: [], // 연 DLL 의 이름.
		allocatedCount: 0, // 놓지 않은 네이티브 메모리의 수.
		allocatedTypes: [],
		declarations: {},
	};

	const startAsync = (asyncBlock, name) => {
		fake.statusMap.set(asyncBlock, fake.nextStatus);
		fake.callList.push(name);
		return RESULT_OK;
	};
	const functions = {
		XGameRuntimeInitialize: () => {
			fake.callList.push("runtimeInitialize");
			return fake.runtimeInitializeCode;
		},
		XGameRuntimeUninitialize: () => {
			fake.callList.push("runtimeUninitialize");
		},
		XTaskQueueCreate: (workMode, completionMode, taskQueueOut) => {
			assert.deepEqual([workMode, completionMode], [1, 0]);
			taskQueueOut[0] = TASK_QUEUE;
			fake.openHandleCount += 1;
			return RESULT_OK;
		},
		XTaskQueueDispatch: (taskQueue, port, timeout) => {
			assert.deepEqual([taskQueue, port, timeout], [TASK_QUEUE, 1, 0]);
			return false;
		},
		XTaskQueueCloseHandle: () => {
			fake.callList.push("taskQueueCloseHandle");
			fake.openHandleCount -= 1;
		},
		XAsyncGetStatus: (asyncBlock) => {
			assert.ok(fake.statusMap.has(asyncBlock));
			return fake.statusMap.get(asyncBlock);
		},
		XAsyncCancel: (asyncBlock) => {
			if (fake.statusMap.get(asyncBlock) === RESULT_PENDING) {
				fake.statusMap.set(asyncBlock, RESULT_ABORT);
			}
		},
		XUserAddAsync: (addOptions, asyncBlock) => {
			assert.equal(koffi.decode(asyncBlock, "void *"), TASK_QUEUE);
			return startAsync(asyncBlock, "userAdd " + addOptions);
		},
		XUserAddResult: (asyncBlock, userHandleOut) => {
			userHandleOut[0] = USER_HANDLE;
			fake.openHandleCount += 1;
			return RESULT_OK;
		},
		XUserCloseHandle: () => {
			fake.callList.push("userCloseHandle");
			fake.openHandleCount -= 1;
		},
		XUserGetId: (userHandle, userNumberOut) => {
			userNumberOut[0] = USER_NUMBER;
			return RESULT_OK;
		},
		XUserGetGamertag: (userHandle, component, size, name) => {
			assert.deepEqual([component, size, name.length], [3, 101, 101]);
			name.write("바닐라#1234\0", "utf8");
			return RESULT_OK;
		},
		XUserGetState: (userHandle, userStateOut) => {
			userStateOut[0] = fake.userState;
			return RESULT_OK;
		},
		XUserGetIsGuest: (userHandle, isGuestOut) => {
			isGuestOut[0] = false;
			return RESULT_OK;
		},
		XGameSaveFilesGetFolderWithUiAsync: (userHandle, configurationId, asyncBlock) => {
			return startAsync(asyncBlock, "saveDirectory " + koffi.decode.string(configurationId));
		},
		XGameSaveFilesGetFolderWithUiResult: (asyncBlock, size, pathBytes) => {
			assert.equal(size, 1024);
			pathBytes.write(fake.saveDirectory + "\0", "utf8");
			return RESULT_OK;
		},
		XblInitialize: (initializeArguments) => {
			assert.equal(initializeArguments.queue, TASK_QUEUE);
			fake.callList.push("serviceInitialize " + initializeArguments.serviceConfigurationId);
			return fake.serviceInitializeCode;
		},
		XblCleanupAsync: (asyncBlock) => {
			fake.nextStatus = RESULT_OK;
			return startAsync(asyncBlock, "serviceCleanup");
		},
		XblContextCreateHandle: (userHandle, serviceContextOut) => {
			if (fake.contextCreateCode < 0) {
				return fake.contextCreateCode;
			}
			serviceContextOut[0] = SERVICE_CONTEXT;
			fake.openHandleCount += 1;
			return RESULT_OK;
		},
		XblContextCloseHandle: () => {
			fake.callList.push("contextCloseHandle");
			fake.openHandleCount -= 1;
		},
		XblAchievementsUpdateAchievementAsync: (serviceContext, userNumber, achievementId, progressPercent, asyncBlock) => {
			return startAsync(asyncBlock, "achievement " + userNumber + " " + koffi.decode.string(achievementId) + " " + progressPercent);
		},
	};

	const fakeKoffi = {
		...koffi,
		alloc: (type, count) => {
			fake.allocatedCount += 1;
			fake.allocatedTypes.push(type);
			return koffi.alloc(type, count);
		},
		free: (pointer) => {
			fake.allocatedCount -= 1;
			koffi.free(pointer);
		},
		load: (libraryPath) => {
			if (libraryPath === "kernel32.dll") {
				return koffi.load(libraryPath);
			}
			assert.ok(path.isAbsolute(libraryPath));
			const libraryName = path.basename(libraryPath);
			if (fake.missingLibraryNames.includes(libraryName)) {
				throw new Error("Failed to load shared library: " + libraryName);
			}
			fake.loadedLibraryNames.push(libraryName);
			return {
				func: (symbolName, returnType, argumentTypes) => {
					if (symbolName === fake.missingSymbolName) {
						throw new Error("Cannot find function '" + symbolName + "' in shared library");
					}
					assert.ok(functions[symbolName] !== undefined, symbolName);
					fake.declarations[symbolName] = { returnType, argumentTypes };
					return functions[symbolName];
				},
			};
		},
	};

	// 시험마다 상태가 새것인 모듈을 읽습니다.
	const modulePath = require.resolve("../xbox_gdk.js");
	const koffiPath = require.resolve("koffi");
	delete require.cache[modulePath];
	const koffiModule = require.cache[koffiPath];
	require.cache[koffiPath] = { ...koffiModule, exports: fakeKoffi };
	const xboxApi = require("../xbox_gdk.js");
	const initialize = (options) => {
		// koffi 는 initXbox 가 처음 불릴 때 읽습니다.
		const previousModule = require.cache[koffiPath];
		require.cache[koffiPath] = { ...koffiModule, exports: fakeKoffi };
		try {
			xboxApi.initXbox({ libraryDirectory: LIBRARY_DIRECTORY, serviceConfigurationId: "scid-test", isAchievementEnabled: true, ...options });
		}
		finally {
			require.cache[koffiPath] = previousModule;
		}
	};
	require.cache[koffiPath] = koffiModule;
	return { fake, xboxApi, initialize };
}


//==============================================================================
// 약속이 지금 풀렸는지. ({ value } 나 { error }, 아직이면 null)
//==============================================================================
async function peekPromise(promise) {
	const waiting = {};
	const settled = await Promise.race([
		promise.then((value) => ({ value }), (error) => ({ error })),
		new Promise((resolve) => setImmediate(resolve, waiting)),
	]);
	return settled === waiting ? null : settled;
}


//==============================================================================
// 빈 임시 폴더. (시험이 끝나면 지웁니다)
//==============================================================================
function createTemporaryDirectory(testContext, name) {
	const directory = fs.mkdtempSync(path.join(require("os").tmpdir(), "xbox-gdk-" + name + "-"));
	testContext.after(() => {
		fs.rmSync(directory, { recursive: true, force: true });
	});
	return directory;
}


module.exports = { RESULT_OK, RESULT_PENDING, RESULT_ABORT, createFakeGdk, peekPromise, createTemporaryDirectory };
