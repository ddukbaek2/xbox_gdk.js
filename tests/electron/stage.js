//==============================================================================
// examples/electron 을 앱 폴더 하나로 옮기기. (묶는 도구에 넘기거나 electron 으로 바로 띄웁니다)
//   node tests/electron/stage.js <앱 폴더>
//==============================================================================
"use strict";
const fs = require("fs");
const path = require("path");

const REPOSITORY_DIRECTORY = path.join(__dirname, "..", "..");
const COPIED_PATHS = ["xbox_gdk.js", "LICENSE", "electron", "examples/electron", "tests/electron", "node_modules/koffi", "node_modules/@koromix"];


//==============================================================================
// 옮기기.
//==============================================================================
/**
 * @param { string } appDirectory
 */
function stageElectronApp(appDirectory) {
	for (const copiedPath of COPIED_PATHS) {
		fs.cpSync(path.join(REPOSITORY_DIRECTORY, copiedPath), path.join(appDirectory, copiedPath), { recursive: true });
	}
	const { version, dependencies } = JSON.parse(fs.readFileSync(path.join(REPOSITORY_DIRECTORY, "package.json"), "utf8"));
	fs.writeFileSync(path.join(appDirectory, "package.json"), JSON.stringify({ name: "xbox-gdk-check", version, main: "tests/electron/main.js", dependencies }, null, "\t"));
}

if (require.main === module) {
	stageElectronApp(path.resolve(process.argv[2]));
}

module.exports = { stageElectronApp };
