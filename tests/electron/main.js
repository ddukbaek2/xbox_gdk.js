//==============================================================================
// examples/electron 을 창 없이 돌려 보는 것. (진짜 Electron, 소리를 끕니다)
//
// 예제를 그대로 읽어 단추를 차례로 누르고, 화면에 적힌 결과를 XBOX_GDK_CHECK_PATH 의 파일에 적고 끝냅니다.
//==============================================================================
"use strict";
const { app, BrowserWindow } = require("electron");
const fs = require("fs");

const BUTTON_IDS = ["signInSilent", "signInAllowUi", "achievement", "openSave", "writeSave", "listSave", "readSave", "removeSave", "listSave"];
const checkPath = process.env.XBOX_GDK_CHECK_PATH;
const report = { electron: process.versions.electron, node: process.versions.node, isPackaged: app.isPackaged, executablePath: process.execPath, user: "", lines: [], isQuit: false };


//==============================================================================
// 결과 적기.
//==============================================================================
function writeReport() {
	fs.writeFileSync(checkPath, JSON.stringify(report, null, "\t"));
}


//==============================================================================
// 창 안에서 단추를 차례로 누른다. (한 줄이 늘 때까지 기다리고, 10 초 안에 늘지 않으면 그만둔다)
//==============================================================================
async function pressButtons(buttonIds) {
	const logElement = document.getElementById("log");
	const waitForLine = (count) => new Promise((resolve, reject) => {
		const startTime = Date.now();
		const timer = setInterval(() => {
			if (logElement.textContent.split("\n").length > count) {
				clearInterval(timer);
				resolve();
			}
			else if (Date.now() - startTime > 10000) {
				clearInterval(timer);
				reject(new Error("화면이 바뀌지 않았다: " + logElement.textContent));
			}
		}, 10);
	});
	await waitForLine(1);
	for (const [index, buttonId] of buttonIds.entries()) {
		document.getElementById(buttonId).click();
		await waitForLine(index + 2);
	}
	return { user: document.getElementById("user").textContent, lines: logElement.textContent.trim().split("\n") };
}

app.commandLine.appendSwitch("mute-audio");
BrowserWindow.prototype.show = () => {};
app.on("browser-window-created", (event, browserWindow) => {
	browserWindow.webContents.once("did-finish-load", async () => {
		try {
			Object.assign(report, await browserWindow.webContents.executeJavaScript("(" + pressButtons + ")(" + JSON.stringify(BUTTON_IDS) + ")"));
		}
		catch (error) {
			report.failure = String(error.stack);
		}
		writeReport();
		app.quit();
	});
});
// 앱이 끝까지 닫혔는지. (will-quit 에서 GDK 를 끝낸 뒤입니다)
app.on("quit", () => {
	report.isQuit = true;
	writeReport();
});

require("../../examples/electron/main.js");
