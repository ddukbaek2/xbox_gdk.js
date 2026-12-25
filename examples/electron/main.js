//==============================================================================
// Electron 에서 쓰는 예제. (메인 프로세스)
//
// GDK 는 메인 프로세스에서만 부릅니다. 게임 창에는 electron/preload.js 가 xboxBridge 로 필요한 것만 엽니다.
//   1. attachElectron 이 GDK 를 시작하고, 끝난 일을 초에 60 번 묻고, 창의 청을 IPC 로 받고, 앱이 닫힐 때 끝냅니다.
//   2. 시작하지 못하면 그 까닭을 돌려줍니다. 게임은 그대로 돕니다.
// DLL 넷과 MicrosoftGame.config 는 실행 파일 옆에 둡니다. (개발 중에는 DLL 은 이 폴더, MicrosoftGame.config 는 electron.exe 옆)
//==============================================================================
"use strict";
const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("path");
const xboxApi = require("../../xbox_gdk.js");

// 파트너 센터의 서비스 구성 번호(SCID). 자기 게임의 값으로 바꿉니다.
const SERVICE_CONFIGURATION_ID = "00000000-0000-0000-0000-000000000000";

const appDirectory = app.isPackaged ? path.dirname(process.execPath) : __dirname;
const startError = xboxApi.attachElectron(ipcMain, app, {
	libraryDirectory: appDirectory,
	serviceConfigurationId: SERVICE_CONFIGURATION_ID,
	isAchievementEnabled: true,
});
if (startError !== null) {
	console.log("엑스박스에 붙지 못했습니다: " + startError.message);
}

app.whenReady().then(() => {
	const mainWindow = new BrowserWindow({
		width: 960,
		height: 640,
		show: false,
		webPreferences: {
			contextIsolation: true,
			nodeIntegration: false,
			preload: path.join(__dirname, "..", "..", "electron", "preload.js"),
		},
	});
	mainWindow.once("ready-to-show", () => {
		mainWindow.show();
	});
	mainWindow.loadFile(path.join(__dirname, "index.html"));
});

app.on("window-all-closed", () => {
	app.quit();
});
