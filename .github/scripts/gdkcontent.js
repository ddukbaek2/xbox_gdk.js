//==============================================================================
// 꾸러미 확인에 쓰는 로고와 gdk.json 짓기. (.github/workflows/gdk.yml)
//   node gdkcontent.js <게임 폴더> <gdk.json 을 쓸 자리>
//
// 정해진 크기의 단색 로고 PNG 와 시험용 gdk.json 을 씁니다. 엑스박스 서비스의 번호는 꼴만 맞춘 가짜입니다.
//==============================================================================
"use strict";
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const LOGO_COLOR = [16, 124, 16, 255];
const LOGO_SIZES = [["store", 100, 100], ["150", 150, 150], ["44", 44, 44], ["480", 480, 480], ["splash", 1920, 1080]];
const [contentPath, configurationPath] = process.argv.slice(2);


//==============================================================================
// PNG 덩이 하나. (길이, 이름, 내용, CRC)
//==============================================================================
function createChunk(chunkName, data) {
	const body = Buffer.concat([Buffer.from(chunkName, "latin1"), data]);
	const chunk = Buffer.alloc(body.length + 8);
	chunk.writeUInt32BE(data.length, 0);
	body.copy(chunk, 4);
	chunk.writeUInt32BE(zlib.crc32(body) >>> 0, body.length + 4);
	return chunk;
}


//==============================================================================
// 단색 PNG. (RGBA 8 비트)
//==============================================================================
function createPng(width, height) {
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header.set([8, 6, 0, 0, 0], 8);
	const row = Buffer.alloc(1 + width * 4);
	for (let x = 0; x < width; ++x) {
		row.set(LOGO_COLOR, 1 + x * 4);
	}
	const pixels = Buffer.concat(new Array(height).fill(row));
	const signature = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
	return Buffer.concat([signature, createChunk("IHDR", header), createChunk("IDAT", zlib.deflateSync(pixels)), createChunk("IEND", Buffer.alloc(0))]);
}

fs.mkdirSync(path.join(contentPath, "logo"), { recursive: true });
for (const [fileName, width, height] of LOGO_SIZES) {
	fs.writeFileSync(path.join(contentPath, "logo", fileName + ".png"), createPng(width, height));
}
fs.writeFileSync(configurationPath, JSON.stringify({
	identityName: "XboxGdk.Check",
	publisher: "CN=XboxGdkCheck",
	version: "1.0.0.0",
	executable: "game.exe",
	displayName: "xbox_gdk.js check",
	publisherDisplayName: "xbox_gdk.js",
	storeLogo: "logo/store.png",
	square150x150Logo: "logo/150.png",
	square44x44Logo: "logo/44.png",
	square480x480Logo: "logo/480.png",
	splashScreenImage: "logo/splash.png",
	usesXboxServices: true,
	titleId: "00000001",
	msaAppId: "0000000000000001",
}, null, "\t"));
