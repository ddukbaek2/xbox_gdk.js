//==============================================================================
// 엑스박스에 붙어 보는 가장 짧은 예제. (Node.js, 윈도우)
//
// 이 폴더에 자기 GDK 의 DLL 넷을 두고 칩니다. (xgameruntime.thunks.dll, Microsoft.Xbox.Services.C.Thunks.dll, libHttpClient.dll, XCurl.dll)
//   node examples/node/smoke.js <서비스 구성 번호>
// 로그인까지 되려면 게이밍 서비스가 깔려 있고, node.exe 옆에 게임 등록 정보(MicrosoftGame.config)가 있어야 합니다. 없으면 까닭을 찍고 끝납니다.
//==============================================================================
"use strict";
const xboxApi = require("../../xbox_gdk.js");

const serviceConfigurationId = process.argv[2] || "00000000-0000-0000-0000-000000000000";


//==============================================================================
// 로그인하고 세이브 하나를 쓰고 읽기.
//==============================================================================
async function run() {
	const user = await xboxApi.signIn("allowUi");
	console.log("사용자:", user.displayName);
	const saveDirectory = await xboxApi.openSaveDirectory();
	console.log("쓰기:", xboxApi.writeSaveText(saveDirectory, "smoke", "안녕"));
	console.log("읽기:", xboxApi.readSaveText(saveDirectory, "smoke"));
}

try {
	xboxApi.initXbox({ libraryDirectory: __dirname, serviceConfigurationId, isAchievementEnabled: true });
}
catch (error) {
	console.log("엑스박스에 붙지 못했습니다:", error.message);
	process.exit(1);
}

// 끝난 일은 runXboxFrame 이 풉니다. 자주 불러야 합니다.
const frameTimer = setInterval(xboxApi.runXboxFrame, 1000 / 60);
run().catch((error) => {
	console.log("실패:", error.message);
}).finally(() => {
	clearInterval(frameTimer);
	xboxApi.shutdownXbox();
	console.log("끝");
});
