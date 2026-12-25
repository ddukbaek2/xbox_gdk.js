<div align="center">

# xbox_gdk.js

**엑스박스 PC 의 Microsoft GDK 를 koffi 로 직접 부르는 Node.js, Electron 모듈**

[![version](https://img.shields.io/badge/version-0.1.0-107c10?style=flat-square)](UPDATE.md)
[![license](https://img.shields.io/badge/license-MIT-3f3f46?style=flat-square)](LICENSE)
[![platform](https://img.shields.io/badge/platform-Windows%20x64-3f3f46?style=flat-square)](#요구-사항)
[![dependencies](https://img.shields.io/badge/dependencies-koffi-3f3f46?style=flat-square)](package.json)

[빠른 시작](#빠른-시작) / [Electron 에서 쓰기](#electron-에서-쓰기) / [vanilla.js 에 끼우기](#vanillajs-에-끼우기) / [기능](#기능) / [개발 중에 띄우기](#개발-중에-띄우기) / [묶어서 내기](#묶어서-내기) / [업데이트 기록](UPDATE.md)

</div>

---

## 소개

xbox_gdk.js 는 마이크로소프트 스토어와 엑스박스 앱에 내는 PC 게임이 쓰는 Microsoft GDK 의 C 함수를 [koffi](https://koffi.dev/) 로 직접 부르는 작은 모듈입니다.

- **로그인.** 화면 없이 기본 사용자로 로그인하고, 없으면 엑스박스의 로그인 화면을 띄웁니다(`XUser`). 기기에서 로그아웃한 것도 알려 줍니다.
- **도전 과제.** 진행도를 보냅니다(엑스박스 서비스, `XblAchievementsUpdateAchievementAsync`).
- **클라우드 세이브.** 엑스박스가 클라우드와 맞추는 폴더를 받아(`XGameSaveFiles`) 글을 읽고 씁니다. 쓰는 중에 꺼져도 앞의 기록이 남습니다.
- **Electron 과 vanilla.js.** 메인 프로세스에 잇는 함수, preload 파일, [vanilla.js](https://github.com/ddukbaek2/vanilla.js) 의 플랫폼 서비스를 함께 둡니다.
- GDK 의 콜백을 쓰지 않습니다. 끝난 일은 `runXboxFrame()` 이 물어봐서 풀므로, 다른 스레드에서 자바스크립트가 불리지 않습니다.
- 의존성은 koffi 하나이고, 네이티브 모듈을 Electron 판마다 다시 빌드할 필요가 없습니다. (koffi 는 Node-API 를 씁니다)

DLL 이나 게이밍 서비스가 없으면 까닭을 담아 던질 뿐이라, 같은 게임을 다른 출시처에도 그대로 낼 수 있습니다.

## 요구 사항

| 준비할 것 | 어디에서 |
|---|---|
| Windows 64 비트와 게이밍 서비스 | 게임을 돌릴 기계 |
| Node.js 18 이상, 또는 Electron (메인 프로세스) | |
| Microsoft GDK 의 DLL 넷 | 마이크로소프트에서 받아 약관에 동의합니다. 설치한 폴더나 NuGet 꾸러미(`Microsoft.GDK.Windows`, `Microsoft.GDK.Core`)를 푼 폴더에서 옮깁니다 |
| 제품 등록 정보 | 파트너 센터의 제품 설정. 타이틀 번호, MSA 앱 번호, 서비스 구성 번호(SCID) 같은 값입니다 |

DLL 넷은 이렇습니다. 이 리포에는 들어 있지 않습니다. 게임과 함께만 배포하고 공개 저장소에 올리지 않습니다.

| DLL | 쓰는 곳 |
|---|---|
| `xgameruntime.thunks.dll` | 시작, 로그인, 세이브 폴더 |
| `Microsoft.Xbox.Services.C.Thunks.dll` | 도전 과제 (앞 판 GDK 의 이름 `Microsoft.Xbox.Services.GDK.C.Thunks.dll` 도 엽니다) |
| `libHttpClient.dll`, `XCurl.dll` | 도전 과제 DLL 이 기대는 것. 같은 폴더에 둡니다 |

맥과 리눅스에서는 `initXbox` 가 `notAvailable` 로 던집니다. 개발은 그 기계에서도 할 수 있습니다.

## 설치

```bash
npm install github:ddukbaek2/xbox_gdk.js#release
```

판을 고정하려면 태그로 적습니다.

```bash
npm install github:ddukbaek2/xbox_gdk.js#v0.1.0
```

git 서브모듈로 넣어 쓸 수도 있습니다. 그때는 쓰는 쪽에 `koffi` 를 설치합니다.

```bash
git submodule add -b release https://github.com/ddukbaek2/xbox_gdk.js.git libs/xbox_gdk.js
npm install koffi
```

## 빠른 시작

```js
const xboxApi = require("xbox_gdk.js");

xboxApi.initXbox({
	libraryDirectory: __dirname, // DLL 넷이 있는 폴더
	serviceConfigurationId: "00000000-0000-0000-0000-000000000000", // 파트너 센터의 SCID
	isAchievementEnabled: true,
});

// 끝난 일은 이 함수가 풉니다. 자주 불러야 합니다. (초에 60 번쯤)
setInterval(xboxApi.runXboxFrame, 1000 / 60);

const user = await xboxApi.signIn("allowUi");
await xboxApi.setAchievementProgress("1", 100);

const saveDirectory = await xboxApi.openSaveDirectory();
xboxApi.writeSaveText(saveDirectory, "slot1", "저장할 글");
```

`initXbox` 는 DLL 을 읽지 못하거나 게이밍 서비스가 없으면 까닭을 담아 던집니다. 받아서 엑스박스 없이 도는 길로 가면 됩니다. 켜다 만 것은 스스로 되돌립니다.

[examples/node/smoke.js](examples/node/smoke.js) 가 가장 짧은 예제입니다. (`node examples/node/smoke.js <SCID>`)

## Electron 에서 쓰기

GDK 는 메인 프로세스에서만 부릅니다. 게임 창에는 이 모듈의 preload 가 `window.xboxBridge` 로 필요한 것만 엽니다.

```js
const { app, BrowserWindow, ipcMain } = require("electron");
const xboxApi = require("xbox_gdk.js");

const startError = xboxApi.attachElectron(ipcMain, app, {
	libraryDirectory: path.dirname(process.execPath),
	serviceConfigurationId: SERVICE_CONFIGURATION_ID,
	isAchievementEnabled: true,
});
if (startError !== null) {
	console.log(startError.message); // 엑스박스 없이 돕니다.
}

const gameWindow = new BrowserWindow({
	webPreferences: {
		contextIsolation: true,
		nodeIntegration: false,
		preload: require.resolve("xbox_gdk.js/electron/preload.js"),
	},
});
```

- `attachElectron` 이 시작, 초에 60 번의 `runXboxFrame`, 창과 주고받는 IPC, 앱이 닫힐 때의 `shutdownXbox` 를 모두 맡습니다.
- 게임에 자기 preload 가 이미 있으면 그대로 두고, 앱이 준비된 뒤 `session.defaultSession.registerPreloadScript({ type: "frame", filePath: require.resolve("xbox_gdk.js/electron/preload.js") })` 로 함께 올립니다.
- 다리의 약속은 거절되지 않고 `{ value, error }` 로 풀립니다. Electron 이 오류에 붙인 칸(`kind`, `code`)을 버려서 나눠 담습니다.
- 창에는 세이브 폴더의 경로 대신 번호를 줍니다. 창이 다른 폴더를 열 수 없습니다.
- 게임 창의 스크립트 맨 바깥에서 `const xboxBridge` 를 선언하면 이미 있는 이름이라 오류가 납니다. 다른 이름으로 받습니다.

전체 예제는 [examples/electron](examples/electron) 에 있습니다. 로그인, 도전 과제, 세이브를 단추로 눌러 봅니다.

## vanilla.js 에 끼우기

[vanilla/xboxplatformservice.js](vanilla/xboxplatformservice.js) 는 게임 창이 여는 ES 모듈입니다. vanilla.js(0.4.4 부터)의 `PlatformService` 를 이어받은 것을 줍니다. vanilla.js 를 품지 않으므로 게임이 쓰는 모듈을 넘깁니다.

```js
import * as vanilla from "./vanilla.js";
import { createXboxPlatformService } from "./xboxplatformservice.js";

try {
	await engine.setPlatformService(createXboxPlatformService(vanilla));
	const platformService = engine.getPlatformService();
	const user = await platformService.signIn(vanilla.PlatformSignInMode.silent);
	saveGameManager.setStorage(await platformService.requestSaveStorage());
}
catch (error) {
	console.log(error.kind); // vanilla.PlatformServiceErrorKind 의 값
}
```

끼운 뒤에는 플랫폼을 가리지 않는 코드입니다. 기기에서 로그아웃하면 `PageEvent.userChanged` 가 옵니다. 클래스를 더 이어받으려면 `createXboxPlatformServiceClass(vanilla)` 를 씁니다.

세이브 파일의 이름과 꼴이 [vanilla-engine](https://github.com/ddukbaek2/vanilla-engine) 의 `FolderSaveStorage` 와 같습니다.

## 기능

| 함수 | 하는 일 |
|---|---|
| `initXbox({ libraryDirectory, serviceConfigurationId, isAchievementEnabled })` | DLL 을 열고 게이밍 런타임, 작업 줄, 엑스박스 서비스 차례로 켭니다. 안 되면 `XboxError` 를 던집니다. `libraryDirectory` 가 없으면 실행 파일의 폴더입니다. `isAchievementEnabled` 를 켜지 않으면 엑스박스 서비스의 DLL 을 열지 않습니다 |
| `runXboxFrame()` | 끝난 일을 풀고 로그아웃을 살핍니다. 자주 부릅니다 |
| `shutdownXbox()` | 남은 일을 그만두게 하고, 끝날 때까지 기다린 뒤 켠 차례의 거꾸로 놓습니다. (앱이 닫힐 때) |
| `signIn("silent" 나 "allowUi")` | 로그인합니다. `{ id, displayName, isGuest }` 로 풀립니다. `id` 는 사용자 번호(XUID)의 글입니다 |
| `getSignedInUser()` | 로그인한 사용자. (없으면 `null`) |
| `setUserChangedListener(listener)` | 기기에서 로그아웃했을 때 부를 것. (`runXboxFrame` 안에서 부릅니다) |
| `setAchievementProgress(id, percent)` | 도전 과제의 진행도. (0 ~ 100, 100 이면 풀림. 이미 그만큼 채운 것이면 성공) |
| `openSaveDirectory()` | 클라우드와 맞춘 세이브 폴더의 경로로 풀립니다 |
| `readSaveText(saveDirectory, key)` | 세이브 글. (없거나 못 읽으면 `null`) |
| `writeSaveText(saveDirectory, key, text)` | 세이브 글을 씁니다. (썼는지) |
| `removeSaveText(saveDirectory, key)` | 세이브 글을 지웁니다 |
| `listSaveKeys(saveDirectory, prefix)` | 앞머리가 같은 키 목록. (정렬) |
| `attachElectron(ipcMain, app, options)` | Electron 의 메인 프로세스에 잇습니다. 시작하지 못한 까닭이나 `null` 을 돌려줍니다 |

### 실패

모두 `XboxError` 입니다. `kind`, `code`(GDK 의 HRESULT, 없으면 0), `operation`(실패한 일의 이름)을 가집니다. DLL 을 못 열었으면 `cause` 에 윈도우가 준 말이 있습니다.

| kind | 뜻 |
|---|---|
| `notSupported` | 이 모듈이 하지 않는 일 |
| `notAvailable` | DLL 이나 게이밍 서비스가 없음. (`code` 가 0 이면 `operation` 이 못 연 DLL 이나 못 찾은 함수의 이름) |
| `notInitialized` | 아직 시작하지 않았거나 이미 끝남 |
| `notConfigured` | `MicrosoftGame.config` 나 서비스 구성 번호가 없거나 틀림 |
| `notSignedIn` | 로그인한 사용자가 없음 |
| `cancelled` | 사용자가 로그인 화면을 닫았거나 끝내며 그만둠 |
| `failed` | 그 밖의 실패. (`code` 로 봅니다) |

### 세이브

- 키 하나가 파일 하나입니다. 영문, 숫자, 점, 줄표, 밑줄이 아닌 바이트는 `%XX` 로 바꿉니다. 엑스박스의 파일 이름 한도가 65 글자라, 임시 파일 이름까지 그것을 넘는 키는 쓰지 않고 `false` 입니다.
- 임시 파일에 다 쓰고 디스크까지 내린 뒤 이름을 바꿔 끼웁니다.
- 엑스박스의 한도는 파일 하나 64 MB, 사용자마다 게임 하나 256 MB 입니다. 게임이 다시 활성화되면 `openSaveDirectory()` 를 다시 부르라고 [마이크로소프트의 문서](https://docs.xbox.com/build/core-features/common/game-save/xgamesavefiles)가 권합니다.

## 개발 중에 띄우기

게이밍 런타임은 게임 등록 정보(`MicrosoftGame.config`)가 있어야 어느 게임인지 압니다. 이 파일은 실행 파일과 같은 폴더에 둡니다. 개발 중에는 실행 파일이 `electron.exe` 이므로 이렇게 합니다.

1. `node_modules/electron/dist` 에 `MicrosoftGame.config` 를 둡니다. 값은 파트너 센터의 것을 쓰고 `<Executable Name="electron.exe" Id="Game" TargetDeviceFamily="PC"/>` 로 적습니다. `<TitleId>` 와 `<MSAAppId>` 도 적습니다.
2. DLL 넷은 `libraryDirectory` 로 넘기는 폴더에 둡니다. `electron.exe` 옆이 아니어도 됩니다.
3. 늘 하던 대로 `npx electron .` 으로 띄웁니다.

마이크로소프트의 문서에 따르면 2022 년 6 월 GDK 부터는 등록하지 않고 실행 파일을 인자와 함께 바로 띄워도 되고, 설정 파일이 맞으면 어떻게 띄워도 똑같이 돕니다. 시작 메뉴 아이콘까지 보려면 `wdapp register <폴더>` 로 등록합니다. ([띄우는 법](https://docs.xbox.com/tools/tools-pc/launching-on-pc), [등록](https://docs.xbox.com/tools/tools-pc/title-registration-pc), [설정 파일](https://docs.xbox.com/build/core-features/common/game-config/MicrosoftGameConfig-Overview))

`npm install` 로 Electron 을 다시 깔면 `dist` 가 새것이 되므로 설정 파일도 다시 둡니다. `MicrosoftGame.config` 가 없으면 게이밍 런타임 없이 도는 게임으로 봅니다.

## 묶어서 내기

스토어에 올리는 꾸러미(MSIXVC2)는 vanilla-engine 의 꾸러미 도구([tools/gdkpackage](https://github.com/ddukbaek2/vanilla-engine/tree/dev/tools/gdkpackage))로 묶습니다. 게임이 vanilla-engine 으로 만든 것이 아니어도 됩니다. 폴더 하나를 받아 묶는 도구입니다. 윈도우에서 합니다.

**1. 게임을 Electron 으로 묶습니다.** npm 은 그 운영체제의 koffi 만 깔기 때문에 이것도 윈도우에서 합니다.

```bash
npx @electron/packager . game --platform=win32 --arch=x64 --out=dist --asar.unpackDir="node_modules/@koromix" --ignore="\.lib$"
```

- koffi 의 네이티브 파일은 asar 밖에 있어야 읽힙니다. (`--asar.unpackDir`)
- koffi 의 꾸러미에 든 `koffi.lib` 는 빼야 합니다. 실행에는 쓰지 않는 파일인데, 들어 있으면 `makepkg` 의 제출 검사기가 확장자 때문에 실패로 봅니다. (`--ignore`)
- electron-builder 를 쓰면 `"asarUnpack": ["node_modules/@koromix/**"]` 와 `"files": ["**/*", "!**/*.lib"]` 로 두고, 설치 파일이 아니라 폴더(`win-unpacked`)를 씁니다. (electron-builder 로는 확인하지 않았습니다)

**2. 묶은 폴더에 로고 PNG 를 넣습니다.** 100x100, 150x150, 44x44, 480x480, 시작 화면 1920x1080 입니다.

**3. 파트너 센터의 값을 `gdk.json` 에 적습니다.** 로고 경로는 묶은 폴더 기준입니다. 도전 과제를 쓰면 `usesXboxServices` 를 켭니다.

```json
{
	"identityName": "Company.Game", "publisher": "CN=...", "version": "1.0.0.0", "executable": "game.exe",
	"displayName": "Game", "publisherDisplayName": "Company",
	"storeLogo": "logo/store.png", "square150x150Logo": "logo/150.png", "square44x44Logo": "logo/44.png", "square480x480Logo": "logo/480.png", "splashScreenImage": "logo/splash.png",
	"usesXboxServices": true, "titleId": "0123ABCD", "msaAppId": "0000000000000000", "storeId": "9NXXXXXXXXXX"
}
```

**4. 꾸러미 도구를 돌립니다.** vanilla-engine 리포를 받고 [러스트](https://www.rust-lang.org/)를 깐 뒤 그 폴더에서 칩니다.

```bash
cargo run -p vanilla-engine-gdkpackage -- gdk.json --content dist/game-win32-x64 --gdk C:\GDK --out dist/package
```

도구가 묶은 폴더에 `MicrosoftGame.config` 를 쓰고, GDK 폴더에서 DLL 을 찾아 `game.exe` 옆으로 옮긴 뒤 `makepkg` 로 묶습니다. 낼 폴더에 꾸러미(`.msixvc`)와 제출 검사 기록(`Validator_*.xml`)이 나옵니다.

**5. 개발 기계에 깔아 봅니다.** `wdapp install <꾸러미>` 로 깝니다. 4 까지 한 폴더의 `game.exe` 를 바로 띄워도 됩니다.

게임 안에서 DLL 의 폴더는 `app.isPackaged ? path.dirname(process.execPath) : <개발 중의 폴더>` 로 찾습니다.

`titleId` 와 `msaAppId` 를 주면 도구가 `AdvancedUserModel` 을 거짓으로 적습니다. 로그인한 사용자가 게임이 도는 동안 바뀌지 않는다는 뜻입니다. 이때는 `signIn("silent")` 을 씁니다. 로그인한 사용자가 없으면 윈도우가 게임을 끝내고 로그인을 돕는다고 [마이크로소프트의 문서](https://docs.xbox.com/reference/system/xuser/functions/xuseraddasync)에 적혀 있습니다.

## 확인한 것과 확인하지 못한 것

| 본 것 | 어디에서 |
|---|---|
| 부르는 차례, 끝나는 처리, 오류 가르기, 메모리 놓기 | 가짜 함수 표로 하는 `node --test` |
| 비동기 칸과 글이 끝날 때까지 살아 있는지, 인자의 꼴 | 같은 이름의 C 함수를 컴파일해 진짜 koffi 로 부르는 시험. (맥) |
| 예제가 로그인, 도전 과제, 세이브까지 도는지 | 진짜 Electron 45.8.2 와 위의 C 함수. (맥, asar 로 묶은 것도) |
| `Engine.setPlatformService` 에 끼워 `SaveGameManager` 로 저장하기 | 진짜 vanilla.js 와 헤드리스 크롬 |
| 진짜 DLL 을 열고 함수를 다 찾는지, 묶은 Electron 예제가 시작을 부르고 끝나는지, `makepkg` 의 제출 검사 | [.github/workflows/gdk.yml](.github/workflows/gdk.yml) (윈도우, GDK 2610.0.9661) |

확인하지 못한 것:

- **진짜 계정으로 하는 로그인, 도전 과제, 클라우드 세이브.** 게이밍 서비스와 등록한 게임, 시험 계정이 있는 윈도우에서 봐야 합니다.
- 로그인 화면과 클라우드 충돌 화면이 Electron 창 위에 어떻게 뜨는지.
- `electron.exe` 옆에 둔 `MicrosoftGame.config` 로 로그인까지 되는지. 위의 순서는 마이크로소프트의 문서를 따른 것입니다.
- 만든 꾸러미를 깔아 띄우는 것과 스토어 심사.

시험 돌리기:

```bash
npm install
npm test
VANILLA_JS_PATH=<vanilla.js 폴더> ELECTRON_PATH=<Electron 실행 파일> npm test
```

## 알려진 제한

- 윈도우 64 비트의 PC 게임만 다룹니다. 콘솔은 이 모듈의 범위가 아닙니다.
- 사용자는 한 명입니다. 여러 사용자를 함께 로그인하는 것은 없습니다.
- 도전 과제의 지금 상태 읽기, 순위표, 친구, 상점은 없습니다.
- `shutdownXbox()` 는 남은 일이 끝날 때까지 기다립니다. 그동안 메인 프로세스가 멈춥니다.

## 브랜치와 판

- `dev`: 만드는 곳. (기본 브랜치)
- `release`: 내보낸 판만 올립니다. 판마다 `v0.1.0` 같은 태그를 붙이고 [업데이트 기록](UPDATE.md)에 적습니다.

## 라이선스

[MIT](LICENSE).

- [koffi](https://koffi.dev/) 는 MIT 라이선스입니다. (Copyright (C) 2026 Niels Martignène) 게임에 넣어 배포할 때 `node_modules/koffi/LICENSE.txt` 의 고지를 함께 넣습니다.
- Microsoft GDK 와 그 DLL 은 마이크로소프트의 약관을 따릅니다. 이 리포에는 GDK 의 파일이 없습니다. 함수의 이름과 꼴은 마이크로소프트의 공개 문서를 보고 적었습니다.
