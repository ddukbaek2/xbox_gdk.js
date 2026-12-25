//==============================================================================
// xbox_gdk.js
//
// 엑스박스 PC 의 Microsoft GDK 를 koffi 로 직접 부르는 Node.js, Electron 용 모듈입니다.
//   로그인은 XUser, 세이브 폴더는 XGameSaveFiles, 도전 과제는 엑스박스 서비스(XSAPI)로 합니다.
//   GDK 의 비동기 일은 운영체제 스레드 풀에서 돌고, 끝났는지는 runXboxFrame 이 물어봐서 풉니다. 콜백을 넘기지 않으므로 다른 스레드에서 자바스크립트가 불리지 않습니다.
// DLL 은 부르는 쪽이 자기 GDK 에서 게임 폴더로 옮겨 둡니다. 이 리포에는 GDK 의 파일이 없습니다.
//   게이밍 런타임: xgameruntime.thunks.dll (초기화, 작업 줄, 사용자, 세이브 폴더)
//   엑스박스 서비스: Microsoft.Xbox.Services.C.Thunks.dll (도전 과제, 앞 판 GDK 의 이름은 Microsoft.Xbox.Services.GDK.C.Thunks.dll)과 그것이 기대는 libHttpClient.dll, XCurl.dll
// 창과 화면은 부르는 쪽이 맡습니다. Electron 의 IPC 를 잇는 일만 attachElectron 으로 함께 둡니다.
// 함수의 꼴과 번호는 마이크로소프트의 공개 문서(learn.microsoft.com/gaming/gdk/docs/reference)를 따릅니다.
//==============================================================================
"use strict";
const fs = require("fs");
const path = require("path");

// 아직 끝나지 않음. (E_PENDING)
const RESULT_PENDING = 0x8000000A | 0;
// 그만둠. (E_ABORT, 사용자가 로그인 화면을 닫은 것도 이 값입니다)
const RESULT_ABORT = 0x80004004 | 0;
// 게이밍 런타임의 DLL 이 없음. (E_GAMERUNTIME_DLL_NOT_FOUND)
const RESULT_RUNTIME_LIBRARY_NOT_FOUND = 0x89240101 | 0;
// 게이밍 런타임이 오래됨. (E_GAMERUNTIME_VERSION_MISMATCH)
const RESULT_RUNTIME_VERSION_MISMATCH = 0x89240102 | 0;
// 게이밍 런타임이 기대는 것이 없음. (E_GAMERUNTIME_MISSING_DEPENDENCY)
const RESULT_RUNTIME_MISSING_DEPENDENCY = 0x89240107 | 0;
// MicrosoftGame.config 가 틀림. (E_GAMERUNTIME_GAMECONFIG_BAD_FORMAT)
const RESULT_RUNTIME_CONFIGURATION_BAD_FORMAT = 0x8924010B | 0;
// 사용자가 로그아웃함. (E_GAMEUSER_SIGNED_OUT)
const RESULT_USER_SIGNED_OUT = 0x89245101 | 0;
// 기본 사용자가 없음. (E_GAMEUSER_NO_DEFAULT_USER)
const RESULT_USER_NO_DEFAULT_USER = 0x89245106 | 0;
// 게임 등록 정보가 없거나 틀린 것의 첫 값과 끝 값. (E_GAMEUSER_NO_TITLE_ID ~ E_GAMEUSER_NO_MSAAPPID)
const RESULT_USER_CONFIGURATION_FIRST = 0x89245108 | 0;
const RESULT_USER_CONFIGURATION_LAST = 0x89245115 | 0;
// 바뀐 것이 없음. (HTTP_E_STATUS_NOT_MODIFIED, 도전 과제가 이미 그만큼 차 있습니다)
const RESULT_NOT_MODIFIED = 0x80190130 | 0;

// 작업 줄의 처리 방식: 부르는 쪽이 직접. (XTaskQueueDispatchMode::Manual)
const DISPATCH_MODE_MANUAL = 0;
// 작업 줄의 처리 방식: 운영체제 스레드 풀. (XTaskQueueDispatchMode::ThreadPool)
const DISPATCH_MODE_THREAD_POOL = 1;
// 작업 줄의 갈래: 끝남 알림. (XTaskQueuePort::Completion)
const TASK_QUEUE_PORT_COMPLETION = 1;
// 로그인 방식마다의 사용자 더하기. (XUserAddOptions 의 AddDefaultUserSilently, AddDefaultUserAllowingUI)
const USER_ADD_OPTIONS = { silent: 0x01, allowUi: 0x04 };
// 사용자의 상태: 로그아웃함. (XUserState::SignedOut)
const USER_STATE_SIGNED_OUT = 2;
// 이름의 갈래: 뒤 번호까지 붙인 새 게이머태그와 그 이름의 가장 긴 바이트 수. (XUserGamertagComponent::UniqueModern, XUserGamertagComponentUniqueModernMaxBytes)
const GAMERTAG_COMPONENT_UNIQUE_MODERN = 3;
const GAMERTAG_UNIQUE_MODERN_MAXIMUM_BYTES = 101;
// 세이브 폴더 경로를 받는 칸의 바이트 수. (경로는 MAX_PATH 260 글자 안이고 UTF-8 은 글자마다 셋까지입니다)
const SAVE_DIRECTORY_MAXIMUM_BYTES = 1024;
// 세이브 파일 이름의 가장 긴 글자 수. (XGameSaveFiles 의 파일 이름 한도)
const SAVE_FILE_NAME_MAXIMUM_LENGTH = 65;
// 쓰는 중인 세이브 파일의 이름 끝.
const SAVE_TEMPORARY_FILE_SUFFIX = "~";

// DLL 의 이름. (앞의 것부터 엽니다)
const RUNTIME_LIBRARY_NAMES = ["xgameruntime.thunks.dll"];
const SERVICE_LIBRARY_NAMES = ["Microsoft.Xbox.Services.C.Thunks.dll", "Microsoft.Xbox.Services.GDK.C.Thunks.dll"];
// 엑스박스 서비스 DLL 이 기대는 DLL. (먼저 열어야 하는 차례)
const SERVICE_DEPENDENCY_LIBRARY_NAMES = ["XCurl.dll", "libHttpClient.dll", "libHttpClient.GDK.dll"];
// 연 DLL 을 프로그램이 끝날 때까지 두게 하는 표시. (GetModuleHandleExW 의 GET_MODULE_HANDLE_EX_FLAG_PIN)
const MODULE_HANDLE_PIN = 0x1;

// Electron 에서 끝난 일을 물어보는 간격. (밀리초)
const ELECTRON_FRAME_MILLISECONDS = 1000 / 60;

let koffi = null;
// XAsyncBlock 의 꼴. (끝날 때까지 자리가 그대로여야 해서 koffi.alloc 으로 잡습니다)
let asyncBlockType = null;
let runtimeFunctions = null;
let serviceFunctions = null;
// 작업 줄. (일은 스레드 풀, 끝남은 runXboxFrame. 시작하지 않았으면 null)
let taskQueue = null;
let isRuntimeInitialized = false;
let isServiceInitialized = false;
let configurationId = "";
// 로그인한 사용자. ({ userHandle, userNumber, user, serviceContext, serviceContextCode }, 없으면 null)
let signedInUser = null;
let userChangedListener = null;
// 끝나기를 기다리는 일. ({ asyncBlock, textPointer, readResult, resolve, reject })
let pendingOperations = [];


//==============================================================================
// 실패한 까닭의 갈래. (vanilla.js 의 PlatformServiceErrorKind 와 같은 값)
//==============================================================================
/** @enum { string } */
const XboxErrorKind = Object.freeze({
	notSupported: "notSupported", // 이 모듈이 하지 않는 일입니다.
	notAvailable: "notAvailable", // 쓸 수 없습니다. (DLL 이나 게이밍 서비스가 없습니다)
	notInitialized: "notInitialized", // 아직 시작하지 않았거나 이미 끝났습니다.
	notConfigured: "notConfigured", // 게임 등록 정보가 없거나 틀립니다.
	notSignedIn: "notSignedIn", // 로그인한 사용자가 없습니다. (화면 없이 로그인했는데 기본 사용자가 없는 것도 듭니다)
	cancelled: "cancelled", // 사용자가 닫았거나 끝내며 그만두었습니다.
	failed: "failed", // 그 밖의 실패입니다. (code 로 봅니다)
});


//==============================================================================
// 실패 하나.
//
//   kind        갈래. (XboxErrorKind 의 값)
//   code        GDK 가 준 오류 번호. (HRESULT, 부호 있는 32 비트 정수. 없으면 0)
//   operation   실패한 일의 이름. (DLL 을 못 열었으면 DLL 이름, 함수가 없으면 함수 이름)
//   cause       DLL 을 못 연 때 koffi 가 준 오류.
//==============================================================================
class XboxError extends Error {
	/**
	 * @param { string } kind
	 * @param { number } code
	 * @param { string } operation
	 * @param { Error } [cause]
	 */
	constructor(kind, code, operation, cause) {
		const codeText = code === 0 ? "" : " (0x" + (code >>> 0).toString(16).toUpperCase().padStart(8, "0") + ")";
		super(operation + ": " + kind + codeText, cause === undefined ? undefined : { cause });
		this.name = "XboxError";
		this.kind = kind;
		this.code = code;
		this.operation = operation;
	}
}


//==============================================================================
// GDK 의 오류 번호를 갈래로 나눈 오류.
//==============================================================================
/**
 * @param { number } resultCode
 * @param { string } operation
 * @returns { XboxError }
 */
function createError(resultCode, operation) {
	let kind = XboxErrorKind.failed;
	if (resultCode === RESULT_ABORT) {
		kind = XboxErrorKind.cancelled;
	}
	else if (resultCode === RESULT_USER_NO_DEFAULT_USER || resultCode === RESULT_USER_SIGNED_OUT) {
		kind = XboxErrorKind.notSignedIn;
	}
	else if (resultCode === RESULT_RUNTIME_LIBRARY_NOT_FOUND || resultCode === RESULT_RUNTIME_VERSION_MISMATCH || resultCode === RESULT_RUNTIME_MISSING_DEPENDENCY) {
		kind = XboxErrorKind.notAvailable;
	}
	else if (resultCode === RESULT_RUNTIME_CONFIGURATION_BAD_FORMAT || (resultCode >= RESULT_USER_CONFIGURATION_FIRST && resultCode <= RESULT_USER_CONFIGURATION_LAST)) {
		kind = XboxErrorKind.notConfigured;
	}
	return new XboxError(kind, resultCode, operation);
}


//==============================================================================
// 게이밍 런타임의 함수 선언. (xgameruntime.thunks.dll)
//
// 필드 이름마다 GDK 함수 이름, 돌려주는 꼴, 인자의 꼴입니다. 비동기 칸과, 끝날 때까지 살아 있어야 하는 글은 koffi.alloc 의 주소라 void * 로 받습니다.
//==============================================================================
/**
 * @returns { object }
 */
function declareRuntimeFunctions() {
	const pointerOut = koffi.out(koffi.pointer("void *"));
	return {
		runtimeInitialize: ["XGameRuntimeInitialize", "int32_t", []],
		runtimeUninitialize: ["XGameRuntimeUninitialize", "void", []],
		taskQueueCreate: ["XTaskQueueCreate", "int32_t", ["uint32_t", "uint32_t", pointerOut]],
		taskQueueDispatch: ["XTaskQueueDispatch", "bool", ["void *", "uint32_t", "uint32_t"]],
		taskQueueCloseHandle: ["XTaskQueueCloseHandle", "void", ["void *"]],
		asyncGetStatus: ["XAsyncGetStatus", "int32_t", ["void *", "bool"]],
		asyncCancel: ["XAsyncCancel", "void", ["void *"]],
		userAddAsync: ["XUserAddAsync", "int32_t", ["uint32_t", "void *"]],
		userAddResult: ["XUserAddResult", "int32_t", ["void *", pointerOut]],
		userCloseHandle: ["XUserCloseHandle", "void", ["void *"]],
		userGetId: ["XUserGetId", "int32_t", ["void *", koffi.out(koffi.pointer("uint64_t"))]],
		userGetGamertag: ["XUserGetGamertag", "int32_t", ["void *", "uint32_t", "size_t", "void *", "void *"]],
		userGetState: ["XUserGetState", "int32_t", ["void *", koffi.out(koffi.pointer("uint32_t"))]],
		userGetIsGuest: ["XUserGetIsGuest", "int32_t", ["void *", koffi.out(koffi.pointer("bool"))]],
		saveDirectoryAsync: ["XGameSaveFilesGetFolderWithUiAsync", "int32_t", ["void *", "void *", "void *"]],
		saveDirectoryResult: ["XGameSaveFilesGetFolderWithUiResult", "int32_t", ["void *", "size_t", "void *"]],
	};
}


//==============================================================================
// 엑스박스 서비스의 함수 선언. (Microsoft.Xbox.Services.C.Thunks.dll)
//==============================================================================
/**
 * @returns { object }
 */
function declareServiceFunctions() {
	// XblInitArgs. (서비스가 스스로 도는 일의 작업 줄과 서비스 구성 번호)
	const initializeArgumentsType = koffi.struct({
		queue: "void *",
		serviceConfigurationId: "const char *",
	});
	return {
		serviceInitialize: ["XblInitialize", "int32_t", [koffi.pointer(initializeArgumentsType)]],
		serviceCleanupAsync: ["XblCleanupAsync", "int32_t", ["void *"]],
		contextCreateHandle: ["XblContextCreateHandle", "int32_t", ["void *", koffi.out(koffi.pointer("void *"))]],
		contextCloseHandle: ["XblContextCloseHandle", "void", ["void *"]],
		achievementUpdateAsync: ["XblAchievementsUpdateAchievementAsync", "int32_t", ["void *", "uint64_t", "void *", "uint32_t", "void *"]],
	};
}


//==============================================================================
// 연 DLL 을 프로그램이 끝날 때까지 두기. (윈도우)
//
// koffi 는 참조가 없어지면 DLL 을 내립니다. 게이밍 런타임의 스레드가 남아 있는데 프로그램이 끝나며 내려지면 무너질 수 있어 붙들어 둡니다.
//==============================================================================
/**
 * @param { string } libraryPath
 */
function pinLibrary(libraryPath) {
	if (process.platform !== "win32") {
		return;
	}
	const systemLibrary = koffi.load("kernel32.dll");
	const getModuleHandle = systemLibrary.func("GetModuleHandleExW", "int", ["uint32_t", "str16", koffi.out(koffi.pointer("void *"))]);
	getModuleHandle(MODULE_HANDLE_PIN, libraryPath, [null]);
}


//==============================================================================
// DLL 열기. (절대 경로로만 엽니다. 하나도 못 열면 첫 이름을 담아 던집니다)
//==============================================================================
/**
 * @param { string } libraryDirectory
 * @param { string[] } libraryNames
 * @returns { object }
 */
function openLibrary(libraryDirectory, libraryNames) {
	let cause;
	for (const libraryName of libraryNames) {
		const libraryPath = path.join(libraryDirectory, libraryName);
		try {
			const library = koffi.load(libraryPath);
			pinLibrary(libraryPath);
			return library;
		}
		catch (error) {
			if (cause === undefined || fs.existsSync(libraryPath)) {
				cause = error;
			}
		}
	}
	throw new XboxError(XboxErrorKind.notAvailable, 0, libraryNames[0], cause);
}


//==============================================================================
// 엑스박스 서비스 DLL 이 기대는 DLL 을 먼저 열기.
//
// 윈도우는 절대 경로로 연 DLL 이라도 그것이 기대는 DLL 은 실행 파일 폴더와 PATH 에서 찾습니다. 개발 중의 electron.exe 는 다른 폴더에 있으므로,
// 같은 폴더의 것을 먼저 열어 두고 그것을 쓰게 합니다. 없는 파일은 넘어가고, 서비스 DLL 을 열 때 못 열면 그때 알립니다.
//==============================================================================
/**
 * @param { string } libraryDirectory
 */
function openServiceDependencies(libraryDirectory) {
	for (const libraryName of SERVICE_DEPENDENCY_LIBRARY_NAMES) {
		if (fs.existsSync(path.join(libraryDirectory, libraryName))) {
			openLibrary(libraryDirectory, [libraryName]);
		}
	}
}


//==============================================================================
// 연 DLL 에서 함수 표 채우기. (하나라도 없으면 그 함수 이름을 담아 던집니다)
//==============================================================================
/**
 * @param { object } library
 * @param { object } declarations
 * @returns { object }
 */
function loadFunctionTable(library, declarations) {
	const functionTable = {};
	for (const [fieldName, [symbolName, returnType, argumentTypes]] of Object.entries(declarations)) {
		try {
			functionTable[fieldName] = library.func(symbolName, returnType, argumentTypes);
		}
		catch (error) {
			throw new XboxError(XboxErrorKind.notAvailable, 0, symbolName, error);
		}
	}
	return functionTable;
}


//==============================================================================
// 함수 표 채우기. (이미 있으면 그대로)
//==============================================================================
/**
 * @param { string } libraryDirectory
 * @param { boolean } isAchievementEnabled
 */
function loadFunctions(libraryDirectory, isAchievementEnabled) {
	if (koffi === null) {
		koffi = require("koffi");
	}
	if (asyncBlockType === null) {
		// 포인터 셋(작업 줄, 콜백에 넘길 값, 콜백)과 GDK 가 쓰는 포인터 넷 크기의 칸. 콜백은 쓰지 않아 비워 둡니다.
		asyncBlockType = koffi.struct({
			queue: "void *",
			context: "void *",
			callback: "void *",
			internal: koffi.array("void *", 4),
		});
	}
	if (runtimeFunctions === null) {
		runtimeFunctions = loadFunctionTable(openLibrary(libraryDirectory, RUNTIME_LIBRARY_NAMES), declareRuntimeFunctions());
	}
	if (isAchievementEnabled && serviceFunctions === null) {
		openServiceDependencies(libraryDirectory);
		serviceFunctions = loadFunctionTable(openLibrary(libraryDirectory, SERVICE_LIBRARY_NAMES), declareServiceFunctions());
	}
}


//==============================================================================
// 시작했는지 보기. (아니면 notInitialized 로 던집니다)
//==============================================================================
/**
 * @param { string } operation
 */
function requireReady(operation) {
	if (runtimeFunctions === null || taskQueue === null) {
		throw new XboxError(XboxErrorKind.notInitialized, 0, operation);
	}
}


//==============================================================================
// 서비스 구성 번호가 있는지 보기. (비었거나 널 글자가 들었으면 notConfigured 로 던집니다)
//==============================================================================
/**
 * @param { string } operation
 */
function requireConfigurationId(operation) {
	if (configurationId === "" || configurationId.includes("\0")) {
		throw new XboxError(XboxErrorKind.notConfigured, 0, operation);
	}
}


//==============================================================================
// 비동기 일에 쓸 칸. (네이티브 메모리에 잡아 끝날 때까지 자리를 옮기지 않습니다. 다 쓰면 koffi.free 로 놓습니다)
//==============================================================================
/**
 * @returns { bigint }
 */
function createAsyncBlock() {
	const asyncBlock = koffi.alloc(asyncBlockType, 1);
	koffi.encode(asyncBlock, asyncBlockType, {
		queue: taskQueue,
		context: null,
		callback: null,
		internal: [null, null, null, null],
	});
	return asyncBlock;
}


//==============================================================================
// GDK 에 넘길 글. (일이 끝날 때까지 주소가 살아 있게 네이티브 메모리에 둡니다. 다 쓰면 koffi.free 로 놓습니다)
//==============================================================================
/**
 * @param { string } text
 * @returns { bigint }
 */
function createText(text) {
	const textBytes = Buffer.from(text + "\0", "utf8");
	const textPointer = koffi.alloc("uint8_t", textBytes.length);
	koffi.encode(textPointer, "uint8_t", textBytes, textBytes.length);
	return textPointer;
}


//==============================================================================
// 비동기 일 시작. (끝나면 runXboxFrame 이 풉니다. 시작부터 실패했으면 GDK 가 칸을 쓰지 않으니 바로 놓고 거절합니다)
//==============================================================================
/**
 * @param { string } operation 실패를 알릴 이름.
 * @param { string | null } text GDK 에 넘길 글.
 * @param { function(bigint, bigint | null): number } start 비동기 칸과 글의 주소로 GDK 함수를 부르는 것.
 * @param { function(bigint, number): any } readResult 끝난 칸과 상태 번호에서 결과를 읽는 것. (실패면 던집니다)
 * @returns { Promise<any> }
 */
function startOperation(operation, text, start, readResult) {
	return new Promise((resolve, reject) => {
		const asyncBlock = createAsyncBlock();
		const textPointer = text === null ? null : createText(text);
		const pendingOperation = { asyncBlock, textPointer, readResult, resolve, reject };
		const resultCode = start(asyncBlock, textPointer);
		if (resultCode < 0) {
			releaseOperation(pendingOperation);
			reject(createError(resultCode, operation));
			return;
		}
		pendingOperations.push(pendingOperation);
	});
}


//==============================================================================
// 비동기 일의 메모리 놓기. (GDK 가 다 쓴 뒤에만 부릅니다)
//==============================================================================
/**
 * @param { object } pendingOperation
 */
function releaseOperation(pendingOperation) {
	koffi.free(pendingOperation.asyncBlock);
	if (pendingOperation.textPointer !== null) {
		koffi.free(pendingOperation.textPointer);
	}
}


//==============================================================================
// 끝난 일의 결과를 읽어 약속을 풀고 메모리를 놓습니다.
//==============================================================================
/**
 * @param { object } pendingOperation
 * @param { number } statusCode
 */
function finishOperation(pendingOperation, statusCode) {
	try {
		pendingOperation.resolve(pendingOperation.readResult(pendingOperation.asyncBlock, statusCode));
	}
	catch (error) {
		pendingOperation.reject(error);
	}
	releaseOperation(pendingOperation);
}


//==============================================================================
// 널 글자까지의 UTF-8 글. (널이 없으면 전체)
//==============================================================================
/**
 * @param { Buffer } bytes
 * @returns { Buffer }
 */
function cutAtNull(bytes) {
	const nullIndex = bytes.indexOf(0);
	return nullIndex < 0 ? bytes : bytes.subarray(0, nullIndex);
}


//==============================================================================
// 깨지지 않은 UTF-8 글 읽기. (깨졌으면 null)
//==============================================================================
/**
 * @param { Buffer } bytes
 * @returns { string | null }
 */
function decodeStrictText(bytes) {
	const text = bytes.toString("utf8");
	return Buffer.from(text, "utf8").equals(bytes) ? text : null;
}


//==============================================================================
// 게이머태그 읽기. (못 읽으면 빈 글, 로그인 자체는 된 것입니다)
//==============================================================================
/**
 * @param { bigint } userHandle
 * @returns { string }
 */
function readGamertag(userHandle) {
	const nameBytes = Buffer.alloc(GAMERTAG_UNIQUE_MODERN_MAXIMUM_BYTES);
	const resultCode = runtimeFunctions.userGetGamertag(userHandle, GAMERTAG_COMPONENT_UNIQUE_MODERN, nameBytes.length, nameBytes, null);
	return resultCode < 0 ? "" : cutAtNull(nameBytes).toString("utf8");
}


//==============================================================================
// 로그인 결과 읽기. (먼저 끝난 로그인이 있으면 새 손잡이를 놓고 그 사용자를 돌려줍니다)
//==============================================================================
/**
 * @param { bigint } asyncBlock
 * @param { number } statusCode
 * @returns { object }
 */
function readSignInResult(asyncBlock, statusCode) {
	const operation = "signIn";
	if (statusCode < 0) {
		throw createError(statusCode, operation);
	}
	const userHandleOut = [null];
	const addResultCode = runtimeFunctions.userAddResult(asyncBlock, userHandleOut);
	if (addResultCode < 0) {
		throw createError(addResultCode, operation);
	}
	const userHandle = userHandleOut[0];
	if (signedInUser !== null) {
		runtimeFunctions.userCloseHandle(userHandle);
		return getSignedInUser();
	}
	const userNumberOut = [0];
	const idResultCode = runtimeFunctions.userGetId(userHandle, userNumberOut);
	if (idResultCode < 0) {
		runtimeFunctions.userCloseHandle(userHandle);
		throw createError(idResultCode, operation);
	}
	const isGuestOut = [false];
	const isGuestRead = runtimeFunctions.userGetIsGuest(userHandle, isGuestOut) >= 0;
	const user = {
		id: String(userNumberOut[0]),
		displayName: readGamertag(userHandle),
		isGuest: isGuestRead && isGuestOut[0] === true,
	};
	// 엑스박스 서비스 컨텍스트. (서비스를 안 쓰면 둘 다 그대로, 못 지었으면 오류 번호만)
	let serviceContext = null;
	let serviceContextCode = 0;
	if (serviceFunctions !== null && isServiceInitialized) {
		const serviceContextOut = [null];
		const contextResultCode = serviceFunctions.contextCreateHandle(userHandle, serviceContextOut);
		if (contextResultCode < 0) {
			serviceContextCode = contextResultCode;
		}
		else {
			serviceContext = serviceContextOut[0];
		}
	}
	signedInUser = { userHandle, userNumber: userNumberOut[0], user, serviceContext, serviceContextCode };
	return getSignedInUser();
}


//==============================================================================
// 세이브 폴더 결과 읽기.
//==============================================================================
/**
 * @param { bigint } asyncBlock
 * @param { number } statusCode
 * @returns { string }
 */
function readSaveDirectoryResult(asyncBlock, statusCode) {
	const operation = "openSaveDirectory";
	if (statusCode < 0) {
		throw createError(statusCode, operation);
	}
	const pathBytes = Buffer.alloc(SAVE_DIRECTORY_MAXIMUM_BYTES);
	const resultCode = runtimeFunctions.saveDirectoryResult(asyncBlock, pathBytes.length, pathBytes);
	if (resultCode < 0) {
		throw createError(resultCode, operation);
	}
	const saveDirectory = decodeStrictText(cutAtNull(pathBytes));
	if (saveDirectory === null || saveDirectory === "") {
		throw new XboxError(XboxErrorKind.failed, 0, operation);
	}
	return saveDirectory;
}


//==============================================================================
// 도전 과제 결과 읽기. (이미 그만큼 채운 도전 과제는 성공입니다)
//==============================================================================
/**
 * @param { bigint } asyncBlock
 * @param { number } statusCode
 */
function readAchievementResult(asyncBlock, statusCode) {
	if (statusCode < 0 && statusCode !== RESULT_NOT_MODIFIED) {
		throw createError(statusCode, "setAchievementProgress");
	}
}


//==============================================================================
// 사용자의 손잡이 놓기.
//==============================================================================
function releaseUser() {
	if (signedInUser === null) {
		return;
	}
	const releasedUser = signedInUser;
	signedInUser = null;
	if (releasedUser.serviceContext !== null) {
		serviceFunctions.contextCloseHandle(releasedUser.serviceContext);
	}
	runtimeFunctions.userCloseHandle(releasedUser.userHandle);
}


//==============================================================================
// 엑스박스 서비스 시작. (서비스 구성 번호는 이 부름이 끝날 때까지만 살아 있으면 됩니다. 서비스가 옮겨 적습니다)
//==============================================================================
function initializeService() {
	const operation = "XblInitialize";
	requireConfigurationId(operation);
	const resultCode = serviceFunctions.serviceInitialize({ queue: taskQueue, serviceConfigurationId: configurationId });
	if (resultCode < 0) {
		throw createError(resultCode, operation);
	}
	isServiceInitialized = true;
}


//==============================================================================
// 엑스박스 서비스 끝. (끝날 때까지 기다립니다)
//==============================================================================
function cleanupService() {
	if (!isServiceInitialized) {
		return;
	}
	isServiceInitialized = false;
	const asyncBlock = createAsyncBlock();
	if (serviceFunctions.serviceCleanupAsync(asyncBlock) >= 0) {
		runtimeFunctions.asyncGetStatus(asyncBlock, true);
	}
	koffi.free(asyncBlock);
}


//==============================================================================
// 시작. (DLL 을 열고 게이밍 런타임, 작업 줄, 엑스박스 서비스 차례로 켭니다)
//
// DLL 이나 게이밍 서비스가 없으면 까닭을 담은 XboxError 를 던집니다. 켠 것은 되돌립니다. (부르는 쪽은 서비스 없이 도는 길로 갑니다)
// 이미 시작했으면 그대로 둡니다. 한 번 연 DLL 은 프로그램이 끝날 때까지 둡니다.
//==============================================================================
/**
 * @param { object } [options]
 * @param { string } [options.libraryDirectory] DLL 이 있는 폴더. (없으면 실행 파일의 폴더)
 * @param { string } [options.serviceConfigurationId] 서비스 구성 번호(SCID). (세이브 폴더와 도전 과제에 씁니다. 비면 그 둘은 notConfigured 로 끝납니다)
 * @param { boolean } [options.isAchievementEnabled] 도전 과제를 쓰는지. (끄면 엑스박스 서비스의 DLL 을 열지 않습니다)
 */
function initXbox(options = {}) {
	if (isRuntimeInitialized) {
		return;
	}
	const libraryDirectory = path.resolve(options.libraryDirectory === undefined ? path.dirname(process.execPath) : options.libraryDirectory);
	const isAchievementEnabled = options.isAchievementEnabled === true;
	configurationId = options.serviceConfigurationId === undefined ? "" : String(options.serviceConfigurationId);
	loadFunctions(libraryDirectory, isAchievementEnabled);
	const initializeCode = runtimeFunctions.runtimeInitialize();
	if (initializeCode < 0) {
		throw createError(initializeCode, "XGameRuntimeInitialize");
	}
	isRuntimeInitialized = true;
	const taskQueueOut = [null];
	const queueCode = runtimeFunctions.taskQueueCreate(DISPATCH_MODE_THREAD_POOL, DISPATCH_MODE_MANUAL, taskQueueOut);
	if (queueCode < 0) {
		shutdownXbox();
		throw createError(queueCode, "XTaskQueueCreate");
	}
	taskQueue = taskQueueOut[0];
	if (isAchievementEnabled) {
		try {
			initializeService();
		}
		catch (error) {
			shutdownXbox();
			throw error;
		}
	}
}


//==============================================================================
// 끝. (남은 일을 그만두게 하고 끝날 때까지 기다린 뒤, 켠 차례의 거꾸로 놓습니다)
//
// 앱이 닫힐 때 부릅니다. 남은 약속은 cancelled 로 거절됩니다. 다시 시작할 수 있습니다.
//==============================================================================
function shutdownXbox() {
	if (runtimeFunctions === null) {
		return;
	}
	const remainingOperations = pendingOperations;
	pendingOperations = [];
	for (const pendingOperation of remainingOperations) {
		runtimeFunctions.asyncCancel(pendingOperation.asyncBlock);
		const statusCode = runtimeFunctions.asyncGetStatus(pendingOperation.asyncBlock, true);
		finishOperation(pendingOperation, statusCode);
	}
	releaseUser();
	cleanupService();
	if (taskQueue !== null) {
		runtimeFunctions.taskQueueCloseHandle(taskQueue);
		taskQueue = null;
	}
	if (isRuntimeInitialized) {
		isRuntimeInitialized = false;
		runtimeFunctions.runtimeUninitialize();
	}
}


//==============================================================================
// 한 프레임. (끝남 알림을 돌리고, 끝난 일을 풀고, 로그아웃한 사용자를 놓습니다. 자주 부릅니다)
//==============================================================================
function runXboxFrame() {
	if (runtimeFunctions === null || taskQueue === null) {
		return;
	}
	while (runtimeFunctions.taskQueueDispatch(taskQueue, TASK_QUEUE_PORT_COMPLETION, 0)) {
		// 밀린 알림이 없을 때까지.
	}
	const checkingOperations = pendingOperations;
	pendingOperations = [];
	for (const pendingOperation of checkingOperations) {
		const statusCode = runtimeFunctions.asyncGetStatus(pendingOperation.asyncBlock, false);
		if (statusCode === RESULT_PENDING) {
			pendingOperations.push(pendingOperation);
			continue;
		}
		finishOperation(pendingOperation, statusCode);
	}
	// 그 사용자의 손잡이를 쓰는 일이 다 끝난 뒤에 놓습니다.
	if (signedInUser === null || pendingOperations.length > 0) {
		return;
	}
	const userStateOut = [0];
	const isStateRead = runtimeFunctions.userGetState(signedInUser.userHandle, userStateOut) >= 0;
	if (isStateRead && userStateOut[0] === USER_STATE_SIGNED_OUT) {
		releaseUser();
		if (userChangedListener !== null) {
			userChangedListener();
		}
	}
}


//==============================================================================
// 로그인. (이미 로그인했으면 그 사용자로 바로 끝납니다)
//
//   "silent"    화면 없이. 기본 사용자가 없으면 notSignedIn 으로 거절합니다.
//   "allowUi"   기본 사용자가 없으면 엑스박스의 로그인 화면을 띄웁니다. 사용자가 닫으면 cancelled 로 거절합니다.
//==============================================================================
/**
 * @param { "silent" | "allowUi" } [signInMode]
 * @returns { Promise<{ id: string, displayName: string, isGuest: boolean }> }
 */
async function signIn(signInMode = "silent") {
	const operation = "signIn";
	requireReady(operation);
	if (!Object.hasOwn(USER_ADD_OPTIONS, signInMode)) {
		throw new XboxError(XboxErrorKind.notSupported, 0, operation);
	}
	if (signedInUser !== null) {
		return getSignedInUser();
	}
	return startOperation(operation, null, (asyncBlock) => {
		return runtimeFunctions.userAddAsync(USER_ADD_OPTIONS[signInMode], asyncBlock);
	}, readSignInResult);
}


//==============================================================================
// 로그인한 사용자. (없으면 null)
//
// id 는 사용자 번호(XUID)의 글입니다. 자바스크립트의 수로는 끝자리가 어긋날 수 있어 글로 줍니다.
//==============================================================================
/**
 * @returns { { id: string, displayName: string, isGuest: boolean } | null }
 */
function getSignedInUser() {
	return signedInUser === null ? null : { ...signedInUser.user };
}


//==============================================================================
// 기기에서 로그아웃했을 때 부를 것. (runXboxFrame 안에서 부릅니다. null 이면 뺍니다)
//
// 부를 때 사용자는 이미 놓은 뒤라 getSignedInUser() 는 null 입니다. 게임이 부른 signIn 은 여기로 알리지 않습니다.
//==============================================================================
/**
 * @param { (function(): void) | null } listener
 */
function setUserChangedListener(listener) {
	userChangedListener = listener;
}


//==============================================================================
// 도전 과제의 진행도 정하기. (0 ~ 100, 100 이면 풀립니다. 이미 그만큼 채운 것이면 성공입니다)
//==============================================================================
/**
 * @param { string } achievementId 파트너 센터에 등록한 도전 과제 번호.
 * @param { number } progressPercent
 * @returns { Promise<void> }
 */
async function setAchievementProgress(achievementId, progressPercent) {
	const operation = "setAchievementProgress";
	requireReady(operation);
	if (serviceFunctions === null || !isServiceInitialized) {
		throw new XboxError(XboxErrorKind.notConfigured, 0, operation);
	}
	if (signedInUser === null) {
		throw new XboxError(XboxErrorKind.notSignedIn, 0, operation);
	}
	if (signedInUser.serviceContext === null) {
		throw createError(signedInUser.serviceContextCode, operation);
	}
	const achievementText = String(achievementId);
	if (achievementText.includes("\0")) {
		throw new XboxError(XboxErrorKind.notConfigured, 0, operation);
	}
	const { userNumber, serviceContext } = signedInUser;
	const sentPercent = Math.min(100, Math.max(0, Math.trunc(progressPercent) || 0));
	return startOperation(operation, achievementText, (asyncBlock, textPointer) => {
		return serviceFunctions.achievementUpdateAsync(serviceContext, userNumber, textPointer, sentPercent, asyncBlock);
	}, readAchievementResult);
}


//==============================================================================
// 로그인한 사용자의 세이브 폴더 열기. (클라우드와 맞춘 뒤 폴더의 경로로 풀립니다)
//
// 이 폴더에 쓴 파일은 엑스박스가 클라우드와 맞춥니다. 받은 경로를 readSaveText, writeSaveText, removeSaveText, listSaveKeys 에 넘깁니다.
//==============================================================================
/**
 * @returns { Promise<string> }
 */
async function openSaveDirectory() {
	const operation = "openSaveDirectory";
	requireReady(operation);
	requireConfigurationId(operation);
	if (signedInUser === null) {
		throw new XboxError(XboxErrorKind.notSignedIn, 0, operation);
	}
	const { userHandle } = signedInUser;
	return startOperation(operation, configurationId, (asyncBlock, textPointer) => {
		return runtimeFunctions.saveDirectoryAsync(userHandle, textPointer, asyncBlock);
	}, readSaveDirectoryResult);
}


//==============================================================================
// 세이브의 키를 파일 이름으로.
//
// 영문, 숫자, 점, 줄표, 밑줄이 아닌 바이트는 %XX 로 바꿉니다. 맨 앞과 맨 뒤의 점도 숨긴 파일과 "." 이 되지 않게 바꿉니다.
// vanilla-engine 의 FolderSaveStorage 와 같은 이름이라, 같은 게임의 두 엔진 판이 같은 세이브를 읽습니다.
//==============================================================================
/**
 * @param { string } key
 * @returns { string }
 */
function encodeSaveFileName(key) {
	const keyBytes = Buffer.from(key, "utf8");
	let fileName = "";
	for (let byteIndex = 0; byteIndex < keyBytes.length; ++byteIndex) {
		const character = String.fromCharCode(keyBytes[byteIndex]);
		const isInnerDot = character === "." && byteIndex > 0 && byteIndex + 1 < keyBytes.length;
		if (isInnerDot || /^[A-Za-z0-9_-]$/.test(character)) {
			fileName += character;
		}
		else {
			fileName += "%" + keyBytes[byteIndex].toString(16).toUpperCase().padStart(2, "0");
		}
	}
	return fileName;
}


//==============================================================================
// 파일 이름을 세이브의 키로. (이 모듈이 지은 이름이 아니면 null)
//==============================================================================
/**
 * @param { string } fileName
 * @returns { string | null }
 */
function decodeSaveFileName(fileName) {
	const keyBytes = [];
	for (let nameIndex = 0; nameIndex < fileName.length; ++nameIndex) {
		if (fileName[nameIndex] === "%") {
			keyBytes.push(parseInt(fileName.slice(nameIndex + 1, nameIndex + 3), 16));
			nameIndex += 2;
		}
		else {
			keyBytes.push(fileName.charCodeAt(nameIndex));
		}
	}
	const key = decodeStrictText(Buffer.from(keyBytes));
	return key !== null && encodeSaveFileName(key) === fileName ? key : null;
}


//==============================================================================
// 세이브 파일의 경로. (키가 비었거나, 이름이 엑스박스의 한도를 넘거나, 짝이 안 맞는 글자가 들었으면 null)
//==============================================================================
/**
 * @param { string } saveDirectory
 * @param { string } key
 * @returns { string | null }
 */
function createSaveFilePath(saveDirectory, key) {
	const fileName = encodeSaveFileName(key);
	const isKeyKept = Buffer.from(key, "utf8").toString("utf8") === key;
	if (fileName === "" || fileName.length + SAVE_TEMPORARY_FILE_SUFFIX.length > SAVE_FILE_NAME_MAXIMUM_LENGTH || !isKeyKept) {
		return null;
	}
	return path.join(saveDirectory, fileName);
}


//==============================================================================
// 세이브 글 읽기. (없거나 못 읽으면 null)
//==============================================================================
/**
 * @param { string } saveDirectory openSaveDirectory 가 준 폴더.
 * @param { string } key
 * @returns { string | null }
 */
function readSaveText(saveDirectory, key) {
	const filePath = createSaveFilePath(saveDirectory, key);
	if (filePath === null) {
		return null;
	}
	try {
		return decodeStrictText(fs.readFileSync(filePath));
	}
	catch (error) {
		return null;
	}
}


//==============================================================================
// 세이브 글 쓰기. (썼는지)
//
// 임시 파일에 다 쓰고 디스크까지 내린 뒤 이름을 바꿔 끼웁니다. 쓰는 중에 꺼져도 앞의 기록이 남습니다.
// 키의 파일 이름이 길면(임시 파일 이름까지 65 글자를 넘으면) 쓰지 않고 false 입니다.
//==============================================================================
/**
 * @param { string } saveDirectory openSaveDirectory 가 준 폴더.
 * @param { string } key
 * @param { string } text
 * @returns { boolean }
 */
function writeSaveText(saveDirectory, key, text) {
	const filePath = createSaveFilePath(saveDirectory, key);
	if (filePath === null) {
		return false;
	}
	const temporaryPath = filePath + SAVE_TEMPORARY_FILE_SUFFIX;
	try {
		fs.mkdirSync(saveDirectory, { recursive: true });
		const fileDescriptor = fs.openSync(temporaryPath, "w");
		try {
			fs.writeFileSync(fileDescriptor, text, "utf8");
			fs.fsyncSync(fileDescriptor);
		}
		finally {
			fs.closeSync(fileDescriptor);
		}
		fs.renameSync(temporaryPath, filePath);
		return true;
	}
	catch (error) {
		removeFile(temporaryPath);
		return false;
	}
}


//==============================================================================
// 파일 지우기. (없으면 그대로)
//==============================================================================
/**
 * @param { string } filePath
 */
function removeFile(filePath) {
	try {
		fs.unlinkSync(filePath);
	}
	catch (error) {
		// 없거나 못 지우는 파일입니다.
	}
}


//==============================================================================
// 세이브 글 지우기.
//==============================================================================
/**
 * @param { string } saveDirectory openSaveDirectory 가 준 폴더.
 * @param { string } key
 */
function removeSaveText(saveDirectory, key) {
	const filePath = createSaveFilePath(saveDirectory, key);
	if (filePath !== null) {
		removeFile(filePath);
	}
}


//==============================================================================
// 앞머리가 같은 세이브의 키를 모두 읽기. (정렬한 목록, 쓰다 만 임시 파일은 뺍니다)
//==============================================================================
/**
 * @param { string } saveDirectory openSaveDirectory 가 준 폴더.
 * @param { string } [prefix]
 * @returns { string[] }
 */
function listSaveKeys(saveDirectory, prefix = "") {
	let fileNames = [];
	try {
		fileNames = fs.readdirSync(saveDirectory);
	}
	catch (error) {
		return [];
	}
	const keys = fileNames.map(decodeSaveFileName).filter((key) => key !== null && key.startsWith(prefix));
	// 러스트 판과 같은 차례. (UTF-8 바이트 차례)
	keys.sort((left, right) => Buffer.compare(Buffer.from(left, "utf8"), Buffer.from(right, "utf8")));
	return keys;
}


//==============================================================================
// Electron 의 메인 프로세스에 잇기. (시작하고, 초에 60 번 runXboxFrame 을 부르고, 게임 창의 청을 IPC 로 받고, 앱이 닫힐 때 끝냅니다)
//
// 게임 창은 electron/preload.js 가 여는 window.xboxBridge 로 부릅니다. 시작하지 못한 것도 창이 까닭을 알 수 있게 IPC 는 늘 잇습니다.
// 창에는 세이브 폴더의 경로 대신 번호를 줍니다. 창이 다른 폴더를 열지 못하고, 앞 사용자의 세이브 저장소는 앞 사용자의 폴더를 그대로 가리킵니다.
// setUserChangedListener 의 자리를 이 함수가 씁니다. (로그아웃을 창에 알리는 데)
//==============================================================================
/**
 * @param { object } ipcMain Electron 의 ipcMain.
 * @param { object } app Electron 의 app.
 * @param { object } options initXbox 에 넘길 설정.
 * @returns { XboxError | null } 시작하지 못한 까닭. (시작했으면 null)
 */
function attachElectron(ipcMain, app, options) {
	let startError = null;
	try {
		initXbox(options);
	}
	catch (error) {
		startError = error;
	}
	const saveDirectories = [];
	const gameWindows = new Set();

	// 창에 보낼 결과. (Electron 의 IPC 는 오류에 붙인 칸을 버리므로 값과 오류를 나눠 담습니다)
	const createReply = (value, error) => {
		if (error === null) {
			return { value, error: null };
		}
		if (error instanceof XboxError) {
			return { value: null, error: { kind: error.kind, code: error.code, operation: error.operation } };
		}
		return { value: null, error: { kind: XboxErrorKind.failed, code: 0, operation: String(error.message) } };
	};
	const handleRequest = (channel, request) => {
		ipcMain.handle(channel, async (event, ...values) => {
			try {
				return createReply(await request(...values), null);
			}
			catch (error) {
				return createReply(null, error);
			}
		});
	};
	// 창이 기다리지 않고 값을 받는 청. (returnValue 를 채우지 않으면 창이 멈추므로 실패해도 채웁니다)
	const handleSaveRequest = (channel, failedValue, request) => {
		ipcMain.on(channel, (event, saveDirectoryNumber, ...values) => {
			const saveDirectory = Number.isInteger(saveDirectoryNumber) ? saveDirectories[saveDirectoryNumber] : undefined;
			if (saveDirectory === undefined || !values.every((value) => typeof value === "string")) {
				event.returnValue = failedValue;
				return;
			}
			event.returnValue = request(saveDirectory, ...values);
		});
	};

	ipcMain.handle("xbox:start", (event) => {
		const gameWindow = event.sender;
		if (!gameWindows.has(gameWindow)) {
			gameWindows.add(gameWindow);
			gameWindow.once("destroyed", () => {
				gameWindows.delete(gameWindow);
			});
		}
		return createReply(getSignedInUser(), startError);
	});
	handleRequest("xbox:signIn", signIn);
	handleRequest("xbox:setAchievementProgress", setAchievementProgress);
	handleRequest("xbox:openSaveDirectory", async () => {
		const saveDirectory = await openSaveDirectory();
		if (!saveDirectories.includes(saveDirectory)) {
			saveDirectories.push(saveDirectory);
		}
		return saveDirectories.indexOf(saveDirectory);
	});
	handleSaveRequest("xbox:readSaveText", null, readSaveText);
	handleSaveRequest("xbox:writeSaveText", false, writeSaveText);
	handleSaveRequest("xbox:removeSaveText", null, (saveDirectory, key) => {
		removeSaveText(saveDirectory, key);
		return null;
	});
	handleSaveRequest("xbox:listSaveKeys", [], listSaveKeys);

	if (startError !== null) {
		return startError;
	}
	setUserChangedListener(() => {
		for (const gameWindow of gameWindows) {
			gameWindow.send("xbox:userChanged");
		}
	});
	const frameTimer = setInterval(runXboxFrame, ELECTRON_FRAME_MILLISECONDS);
	app.on("will-quit", () => {
		clearInterval(frameTimer);
		shutdownXbox();
	});
	return null;
}


module.exports = {
	XboxError,
	XboxErrorKind,
	initXbox,
	runXboxFrame,
	shutdownXbox,
	signIn,
	getSignedInUser,
	setUserChangedListener,
	setAchievementProgress,
	openSaveDirectory,
	readSaveText,
	writeSaveText,
	removeSaveText,
	listSaveKeys,
	attachElectron,
};
