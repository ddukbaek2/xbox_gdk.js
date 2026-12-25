//==============================================================================
// 진짜 vanilla.js 에 끼워 보는 크롬 시험. (창을 띄우지 않고 소리를 끕니다)
//
// VANILLA_JS_PATH 에 vanilla.js 리포의 폴더를 넘겼을 때만 돕니다. 크롬의 자리가 다르면 CHROME_PATH 로 넘깁니다.
//   VANILLA_JS_PATH=<vanilla.js 폴더> node --test tests/vanillachrome.test.js
//==============================================================================
"use strict";
const fs = require("fs");
const http = require("http");
const path = require("path");
const { spawn } = require("child_process");
const test = require("node:test");
const assert = require("node:assert/strict");
const { createTemporaryDirectory } = require("./fakegdk.js");

const CHROME_PATHS = [
	process.env.CHROME_PATH,
	"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
	"C:/Program Files/Google/Chrome/Application/chrome.exe",
	"/usr/bin/google-chrome",
];
const chromePath = CHROME_PATHS.find((candidatePath) => candidatePath !== undefined && fs.existsSync(candidatePath));
const isReady = process.env.VANILLA_JS_PATH !== undefined && chromePath !== undefined;


//==============================================================================
// 페이지에서 도는 것. (가짜 다리를 끼운 서비스를 진짜 엔진에 넣는다)
//==============================================================================
async function runPage() {
	const vanilla = await import("/vanilla.js");
	const { createXboxPlatformService, createXboxPlatformServiceClass } = await import("/xboxplatformservice.js");
	const output = {};
	const saves = new Map();
	let userChangedListener = null;
	let startReply = { value: null, error: { kind: "notAvailable", code: 0x89240101 | 0, operation: "XGameRuntimeInitialize" } };
	const succeed = (value) => Promise.resolve({ value, error: null });
	const xboxBridge = {
		start: () => Promise.resolve(startReply),
		signIn: (signInMode) => signInMode === "silent" ? Promise.resolve({ value: null, error: { kind: "notSignedIn", code: 0x89245106 | 0, operation: "signIn" } }) : succeed({ id: "18446744073709551615", displayName: "바닐라#1234", isGuest: false }),
		setAchievementProgress: () => succeed(undefined),
		openSaveDirectory: () => succeed(3),
		setUserChangedListener: (listener) => {
			userChangedListener = listener;
		},
		readSaveText: (saveDirectoryNumber, key) => saves.get(saveDirectoryNumber + "|" + key) ?? null,
		writeSaveText: (saveDirectoryNumber, key, text) => {
			saves.set(saveDirectoryNumber + "|" + key, text);
			return true;
		},
		removeSaveText: (saveDirectoryNumber, key) => {
			saves.delete(saveDirectoryNumber + "|" + key);
		},
		listSaveKeys: (saveDirectoryNumber, prefix) => Array.from(saves.keys(), (name) => name.slice(name.indexOf("|") + 1)).filter((key) => key.startsWith(prefix)).sort(),
	};
	const readError = (promise) => promise.then(() => null, (error) => ({ isPlatformServiceError: error instanceof vanilla.PlatformServiceError, kind: error.kind, code: error.code, message: error.message }));

	const engineConfiguration = new vanilla.EngineConfiguration();
	engineConfiguration.useDevTools = false;
	engineConfiguration.defaultFontUrl = "";
	const engine = new vanilla.Engine(engineConfiguration);
	engine.run(new vanilla.UIScene());

	output.startError = await readError(engine.setPlatformService(createXboxPlatformService(vanilla, xboxBridge)));
	output.isEmptyAfterFailure = engine.getPlatformService() === null;
	output.missingBridge = await readError(engine.setPlatformService(createXboxPlatformService(vanilla)));

	startReply = { value: null, error: null };
	const XboxPlatformService = createXboxPlatformServiceClass(vanilla);
	await engine.setPlatformService(new XboxPlatformService(xboxBridge));
	const platformService = engine.getPlatformService();
	output.isPlatformService = platformService instanceof vanilla.PlatformService;
	output.name = platformService.getName();
	output.silentError = await readError(platformService.signIn(vanilla.PlatformSignInMode.silent));
	const user = await platformService.signIn(vanilla.PlatformSignInMode.allowUi);
	output.user = { isPlatformUser: user instanceof vanilla.PlatformUser, id: user.id, displayName: user.displayName, isGuest: user.isGuest };
	await platformService.setAchievementProgress("1", 100);

	const saveGameManager = new vanilla.SaveGameManager("check", 1);
	const saveStorage = await platformService.requestSaveStorage();
	output.isSaveStorage = saveStorage instanceof vanilla.SaveStorage;
	saveGameManager.setStorage(saveStorage);
	saveGameManager.save("slot1", { coins: 10 });
	saveGameManager.save("slot1", { coins: 11 });
	output.coins = saveGameManager.load("slot1").data.coins;
	output.slotCount = saveGameManager.listSlots().length;
	output.saveKeys = Array.from(saves.keys()).sort();

	// 기기에서 로그아웃하면 엔진이 페이지 이벤트로 한 번 알린다.
	output.changedUsers = [];
	const changed = new Promise((resolve) => {
		engine.addPageEventListener((pageEvent) => {
			if (pageEvent === vanilla.PageEvent.userChanged) {
				output.changedUsers.push(engine.getPlatformService().getSignedInUser());
				resolve();
			}
		});
	});
	userChangedListener();
	await changed;
	await new Promise((resolve) => setTimeout(resolve, 200));
	xboxBridge.signIn = () => new Promise(() => {});
	const waiting = readError(platformService.signIn(vanilla.PlatformSignInMode.allowUi));
	engine.removePlatformService();
	output.cancelled = await waiting;
	output.isListenerRemoved = userChangedListener === null;
	return output;
}


test("진짜 vanilla.js 의 Engine.setPlatformService 에 끼워 쓴다", { skip: !isReady, timeout: 60000 }, async (testContext) => {
	const files = {
		"/": ["text/html", "<!doctype html><meta charset=\"utf-8\"><link rel=\"icon\" href=\"data:,\"><script type=\"module\">const run = " + runPage + ";\nconst result = await run().catch((error) => ({ failure: String(error.stack) }));\nawait fetch(\"/result\", { method: \"POST\", body: JSON.stringify(result) });</script>"],
		"/vanilla.js": ["text/javascript", fs.readFileSync(path.join(process.env.VANILLA_JS_PATH, "build", "vanilla.js"))],
		"/xboxplatformservice.js": ["text/javascript", fs.readFileSync(path.join(__dirname, "..", "vanilla", "xboxplatformservice.js"))],
	};
	let receiveResult = null;
	const received = new Promise((resolve) => {
		receiveResult = resolve;
	});
	const server = http.createServer((request, response) => {
		if (request.url === "/result") {
			const chunks = [];
			request.on("data", (chunk) => chunks.push(chunk));
			request.on("end", () => {
				response.end();
				receiveResult(JSON.parse(Buffer.concat(chunks).toString("utf8")));
			});
			return;
		}
		const file = files[request.url];
		response.writeHead(file === undefined ? 404 : 200, { "Content-Type": file === undefined ? "text/plain" : file[0] });
		response.end(file === undefined ? "" : file[1]);
	});
	await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
	const profileDirectory = createTemporaryDirectory(testContext, "chrome");
	const chrome = spawn(chromePath, ["--headless=new", "--mute-audio", "--no-first-run", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--user-data-dir=" + profileDirectory, "http://127.0.0.1:" + server.address().port + "/"], { stdio: "ignore" });
	const isChromeClosed = new Promise((resolve) => chrome.on("exit", resolve));
	try {
		const result = await received;
		assert.equal(result.failure, undefined);
		assert.deepEqual(result, {
			startError: { isPlatformServiceError: true, kind: "notAvailable", code: 0x89240101 | 0, message: "XGameRuntimeInitialize: notAvailable (0x89240101)" },
			isEmptyAfterFailure: true,
			missingBridge: { isPlatformServiceError: true, kind: "notAvailable", code: 0, message: "initialize: notAvailable" },
			isPlatformService: true,
			name: "gdk",
			silentError: { isPlatformServiceError: true, kind: "notSignedIn", code: 0x89245106 | 0, message: "signIn: notSignedIn (0x89245106)" },
			user: { isPlatformUser: true, id: "18446744073709551615", displayName: "바닐라#1234", isGuest: false },
			isSaveStorage: true,
			coins: 11,
			slotCount: 1,
			saveKeys: result.saveKeys,
			changedUsers: [null],
			cancelled: { isPlatformServiceError: true, kind: "cancelled", code: 0, message: "signIn: cancelled" },
			isListenerRemoved: true,
		});
		assert.ok(result.saveKeys.length > 0 && result.saveKeys.every((name) => name.startsWith("3|")));
	}
	finally {
		chrome.kill();
		await isChromeClosed;
		server.close();
	}
});
