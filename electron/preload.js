//==============================================================================
// Electron 게임 창의 앞단. (BrowserWindow 의 webPreferences.preload 에 이 파일을 넘깁니다)
//
// window.xboxBridge 를 엽니다. 메인 프로세스에서는 attachElectron 이 받습니다. contextIsolation 은 켜고 nodeIntegration 은 끕니다.
// 약속을 돌려주는 것은 모두 { value, error } 로 풀립니다. error 는 null 이거나 { kind, code, operation } 입니다. (Electron 이 오류에 붙인 칸을 버려서 나눠 담습니다)
//   start()                                     시작한 결과. value 는 로그인한 사용자(없으면 null), error 는 시작하지 못한 까닭.
//   signIn("silent" | "allowUi")                로그인. value 는 { id, displayName, isGuest }.
//   setAchievementProgress(id, percent)         도전 과제의 진행도.
//   openSaveDirectory()                         세이브 폴더 열기. value 는 아래 넷에 넘길 번호.
//   setUserChangedListener(listener)            기기에서 로그아웃했을 때 부를 것. (하나, null 이면 뺍니다)
// 아래 넷은 기다리지 않고 값을 줍니다.
//   readSaveText(number, key)                   세이브 글. (없으면 null)
//   writeSaveText(number, key, text)            썼는지.
//   removeSaveText(number, key)                 지우기.
//   listSaveKeys(number, prefix)                앞머리가 같은 키 목록.
//==============================================================================
"use strict";
const { contextBridge, ipcRenderer } = require("electron");

let userChangedListener = null;
ipcRenderer.on("xbox:userChanged", () => {
	if (userChangedListener !== null) {
		userChangedListener();
	}
});

contextBridge.exposeInMainWorld("xboxBridge", {
	start: () => {
		return ipcRenderer.invoke("xbox:start");
	},
	signIn: (signInMode) => {
		return ipcRenderer.invoke("xbox:signIn", signInMode);
	},
	setAchievementProgress: (achievementId, progressPercent) => {
		return ipcRenderer.invoke("xbox:setAchievementProgress", achievementId, progressPercent);
	},
	openSaveDirectory: () => {
		return ipcRenderer.invoke("xbox:openSaveDirectory");
	},
	setUserChangedListener: (listener) => {
		userChangedListener = listener;
	},
	readSaveText: (saveDirectoryNumber, key) => {
		return ipcRenderer.sendSync("xbox:readSaveText", saveDirectoryNumber, key);
	},
	writeSaveText: (saveDirectoryNumber, key, text) => {
		return ipcRenderer.sendSync("xbox:writeSaveText", saveDirectoryNumber, key, text);
	},
	removeSaveText: (saveDirectoryNumber, key) => {
		ipcRenderer.sendSync("xbox:removeSaveText", saveDirectoryNumber, key);
	},
	listSaveKeys: (saveDirectoryNumber, prefix) => {
		return ipcRenderer.sendSync("xbox:listSaveKeys", saveDirectoryNumber, prefix);
	},
});
