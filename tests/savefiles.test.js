//==============================================================================
// 세이브 파일 시험. (앞의 셋은 vanilla-engine 의 foldersavestorage.rs 시험과 같은 것을 봅니다)
//==============================================================================
"use strict";
const fs = require("fs");
const path = require("path");
const test = require("node:test");
const assert = require("node:assert/strict");
const xboxApi = require("../xbox_gdk.js");
const { createTemporaryDirectory } = require("./fakegdk.js");


test("파일 이름에 못 쓰는 글자가 든 키도 그대로 돌아온다 (폴더 밖으로 나가지 않는다)", (testContext) => {
	const directory = createTemporaryDirectory(testContext, "roundtrip");
	for (const key of ["save.slot.a.0", "../밖", "a/b\\c:d", ".hidden", "끝.", "%41"]) {
		assert.equal(xboxApi.writeSaveText(directory, key, key), true, key);
		assert.equal(xboxApi.readSaveText(directory, key), key);
	}
	assert.equal(xboxApi.listSaveKeys(directory, "").length, 6);
	assert.equal(fs.readdirSync(directory).length, 6);
	xboxApi.removeSaveText(directory, "../밖");
	assert.equal(xboxApi.readSaveText(directory, "../밖"), null);
});

test("다시 쓰면 갈리고, 쓰다 만 임시 파일은 키로 보이지 않으며, 너무 긴 키는 쓰지 않는다", (testContext) => {
	const directory = createTemporaryDirectory(testContext, "overwrite");
	assert.equal(xboxApi.writeSaveText(directory, "slot", "one"), true);
	assert.equal(xboxApi.writeSaveText(directory, "slot", "two"), true);
	assert.equal(xboxApi.readSaveText(directory, "slot"), "two");
	fs.writeFileSync(path.join(directory, "broken~"), "half");
	assert.deepEqual(xboxApi.listSaveKeys(directory), ["slot"]);
	assert.equal(xboxApi.writeSaveText(directory, "k".repeat(64), "text"), true);
	assert.equal(xboxApi.writeSaveText(directory, "k".repeat(65), "text"), false);
	assert.equal(xboxApi.writeSaveText(directory, "", "text"), false);
	assert.equal(xboxApi.writeSaveText(directory, "\uD800", "text"), false);
});

test("폴더가 없으면 없는 것으로 읽는다", (testContext) => {
	const directory = path.join(createTemporaryDirectory(testContext, "missing"), "none");
	assert.equal(xboxApi.readSaveText(directory, "slot"), null);
	assert.deepEqual(xboxApi.listSaveKeys(directory, ""), []);
	xboxApi.removeSaveText(directory, "slot");
});

test("쓰지 못하면 앞의 기록이 남고 임시 파일을 치운다", (testContext) => {
	const directory = createTemporaryDirectory(testContext, "keep");
	assert.equal(xboxApi.writeSaveText(directory, "slot", "one"), true);
	// 임시 파일의 자리를 폴더로 막아 쓰기를 실패하게 한다.
	fs.mkdirSync(path.join(directory, "slot~"));
	assert.equal(xboxApi.writeSaveText(directory, "slot", "two"), false);
	assert.equal(xboxApi.readSaveText(directory, "slot"), "one");
	// 바꿔 끼울 자리를 폴더로 막으면 쓴 임시 파일을 지운다.
	fs.mkdirSync(path.join(directory, "other", "inside"), { recursive: true });
	assert.equal(xboxApi.writeSaveText(directory, "other", "two"), false);
	assert.equal(fs.existsSync(path.join(directory, "other~")), false);
});

test("깨진 글은 null, 맨 앞의 순서 표시(BOM)는 그대로", (testContext) => {
	const directory = createTemporaryDirectory(testContext, "text");
	fs.writeFileSync(path.join(directory, "broken"), Buffer.from([0x61, 0xFF, 0x62]));
	assert.equal(xboxApi.readSaveText(directory, "broken"), null);
	assert.equal(xboxApi.writeSaveText(directory, "mark", "\uFEFF글\0끝"), true);
	assert.equal(xboxApi.readSaveText(directory, "mark"), "\uFEFF글\0끝");
});

test("파일 이름이 vanilla-engine 의 FolderSaveStorage 가 지은 이름과 같다", (testContext) => {
	// 이름은 foldersavestorage.rs 를 그대로 빌드해 같은 키를 쓰게 하고 옮겨 적은 것이다.
	const fileNames = {
		"save.slot.a.0": "save.slot.a.0",
		"../밖": "%2E.%2F%EB%B0%96",
		"a/b\\c:d": "a%2Fb%5Cc%3Ad",
		".hidden": "%2Ehidden",
		"끝.": "%EB%81%9D%2E",
		"%41": "%2541",
		".": "%2E",
		"..": "%2E%2E",
		"a.": "a%2E",
		"Aa_-9": "Aa_-9",
		"~tail~": "%7Etail%7E",
		"한글키😀": "%ED%95%9C%EA%B8%80%ED%82%A4%F0%9F%98%80",
		"sp ace": "sp%20ace",
		"𐀀": "%F0%90%80%80",
		"～": "%EF%BD%9E",
		"\0": "%00",
	};
	const directory = createTemporaryDirectory(testContext, "parity");
	for (const key of Object.keys(fileNames)) {
		assert.equal(xboxApi.writeSaveText(directory, key, key), true);
	}
	assert.deepEqual(fs.readdirSync(directory).sort(), Object.values(fileNames).sort());
	// 키의 차례는 UTF-8 바이트 차례다. (자바스크립트의 글 차례로는 뒤의 둘이 뒤집힌다)
	const keys = xboxApi.listSaveKeys(directory, "");
	assert.ok(keys.indexOf("～") < keys.indexOf("𐀀"));
	assert.deepEqual(xboxApi.listSaveKeys(directory, "a"), ["a.", "a/b\\c:d"]);
});
