//==============================================================================
// Electron 에서 쓰는 예제. (게임 창)
//
// 다리(window.xboxBridge)를 단추로 하나씩 불러 봅니다. 결과는 { value, error } 로 오고, 실패도 화면에 적습니다.
// vanilla.js 로 만든 게임은 다리를 직접 부르지 않고 vanilla/xboxplatformservice.js 를 끼웁니다.
//==============================================================================
"use strict";
const SAVE_KEY = "example.slot";
const ACHIEVEMENT_ID = "1";

const bridge = window.xboxBridge;
const userElement = document.getElementById("user");
const logElement = document.getElementById("log");
let saveDirectoryNumber = null;


//==============================================================================
// 한 줄 적기.
//==============================================================================
function writeLog(name, result) {
	logElement.textContent += name + ": " + JSON.stringify(result) + "\n";
}


//==============================================================================
// 로그인한 사용자 보이기.
//==============================================================================
function showUser(user) {
	userElement.textContent = user === null ? "로그인하지 않음" : "로그인: " + user.displayName;
}


//==============================================================================
// 단추 잇기. (누르면 부르고 결과를 적습니다)
//==============================================================================
function bindButton(buttonId, run) {
	document.getElementById(buttonId).addEventListener("click", async () => {
		writeLog(buttonId, await run());
	});
}


//==============================================================================
// 세이브 단추 잇기. (폴더를 연 뒤에만)
//==============================================================================
function bindSaveButton(buttonId, run) {
	bindButton(buttonId, () => {
		return saveDirectoryNumber === null ? "세이브 폴더를 먼저 엽니다" : run();
	});
}


//==============================================================================
// 로그인하기.
//==============================================================================
async function signIn(signInMode) {
	const result = await bridge.signIn(signInMode);
	if (result.error === null) {
		showUser(result.value);
	}
	return result;
}

bindButton("signInSilent", () => signIn("silent"));
bindButton("signInAllowUi", () => signIn("allowUi"));
bindButton("achievement", () => bridge.setAchievementProgress(ACHIEVEMENT_ID, 100));
bindButton("openSave", async () => {
	const result = await bridge.openSaveDirectory();
	if (result.error === null) {
		saveDirectoryNumber = result.value;
	}
	return result;
});
bindSaveButton("writeSave", () => bridge.writeSaveText(saveDirectoryNumber, SAVE_KEY, "저장한 때 " + new Date().toISOString()));
bindSaveButton("readSave", () => bridge.readSaveText(saveDirectoryNumber, SAVE_KEY));
bindSaveButton("listSave", () => bridge.listSaveKeys(saveDirectoryNumber, ""));
bindSaveButton("removeSave", () => {
	bridge.removeSaveText(saveDirectoryNumber, SAVE_KEY);
	return "지움";
});

bridge.setUserChangedListener(() => {
	showUser(null);
	writeLog("userChanged", "기기에서 로그아웃했습니다");
});
bridge.start().then((result) => {
	writeLog("start", result);
	showUser(result.value);
});
