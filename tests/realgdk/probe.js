//==============================================================================
// 진짜 GDK 의 DLL 로 시작해 보고 결과를 JSON 한 줄로 찍기. (realgdk.test.js 가 프로세스마다 한 번씩 띄웁니다)
//   node tests/realgdk/probe.js <DLL 폴더> <도전 과제를 쓰는지 true 나 false>
//==============================================================================
"use strict";
const koffi = require("koffi");
const xboxApi = require("../../xbox_gdk.js");

const MODULE_NAMES = ["xgameruntime.thunks.dll", "Microsoft.Xbox.Services.C.Thunks.dll", "libHttpClient.dll", "XCurl.dll"];
const SIGN_IN_MILLISECONDS = 30000;


//==============================================================================
// 프로세스에 올라온 DLL 의 경로. (없으면 null)
//==============================================================================
function readModulePath(moduleName) {
	const systemLibrary = koffi.load("kernel32.dll");
	const getModuleHandle = systemLibrary.func("GetModuleHandleW", "void *", ["str16"]);
	const getModuleFileName = systemLibrary.func("GetModuleFileNameW", "uint32_t", ["void *", "void *", "uint32_t"]);
	const moduleHandle = getModuleHandle(moduleName);
	if (moduleHandle === null) {
		return null;
	}
	const pathBytes = Buffer.alloc(1024);
	const pathLength = getModuleFileName(moduleHandle, pathBytes, pathBytes.length / 2);
	return pathBytes.toString("utf16le", 0, pathLength * 2);
}


//==============================================================================
// 오류를 JSON 에 담을 꼴로.
//==============================================================================
function describeError(error) {
	return { name: error.name, kind: error.kind, code: error.code, operation: error.operation, message: error.message, cause: error.cause === undefined ? null : error.cause.message };
}


//==============================================================================
// 시작하고, 됐으면 화면 없는 로그인이 끝날 때까지 본다.
//==============================================================================
async function run() {
	const [libraryDirectory, isAchievementEnabled] = process.argv.slice(2);
	const result = { startError: null, signIn: null, modules: {} };
	try {
		xboxApi.initXbox({ libraryDirectory, serviceConfigurationId: "00000000-0000-0000-0000-000000000000", isAchievementEnabled: isAchievementEnabled === "true" });
	}
	catch (error) {
		result.startError = describeError(error);
	}
	for (const moduleName of MODULE_NAMES) {
		result.modules[moduleName] = readModulePath(moduleName);
	}
	if (result.startError === null) {
		const frameTimer = setInterval(xboxApi.runXboxFrame, 16);
		const timeout = new Promise((resolve) => setTimeout(resolve, SIGN_IN_MILLISECONDS, "끝나지 않음"));
		result.signIn = await Promise.race([xboxApi.signIn("silent").catch(describeError), timeout]);
		clearInterval(frameTimer);
	}
	xboxApi.shutdownXbox();
	console.log(JSON.stringify(result));
}

run();
