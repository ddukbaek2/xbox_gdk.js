//==============================================================================
// 제출 검사기의 기록 보기. (.github/workflows/gdk.yml)
//   node checkpackage.js <makepkg 가 낸 폴더>
//
// 경고와 실패를 찍고, 실패가 하나라도 있거나 꾸러미가 없으면 실패로 끝납니다.
//==============================================================================
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("node:assert/strict");

const outputPath = process.argv[2];
const fileNames = fs.readdirSync(outputPath);
const packageNames = fileNames.filter((fileName) => fileName.endsWith(".msixvc"));
const reportNames = fileNames.filter((fileName) => /^Validator_.*\.xml$/.test(fileName));
assert.equal(packageNames.length, 1, fileNames.join(", "));
assert.equal(reportNames.length, 1, fileNames.join(", "));

const reportText = fs.readFileSync(path.join(outputPath, reportNames[0]), "utf8");
const readField = (fieldName) => reportText.match(new RegExp("<" + fieldName + ">([^<]*)</" + fieldName + ">"))?.[1];
for (const line of reportText.split("\n").filter((reportLine) => /<(warning|failure)\b/i.test(reportLine))) {
	console.log(line.trim());
}
console.log("꾸러미 " + packageNames[0] + " " + fs.statSync(path.join(outputPath, packageNames[0])).size + " 바이트, " + readField("Subtype"));
console.log("제출 검사기: 실패 " + readField("TotalFailures") + ", 경고 " + readField("TotalWarnings") + ", 결과 " + readField("Result"));
assert.equal(readField("TotalFailures"), "0");
