# 업데이트 기록

# 0.1.0 (2026-12-26)
- 처음 만든 판입니다. 엑스박스 PC 의 Microsoft GDK 를 koffi 로 직접 부릅니다. 부르는 차례, 끝나는 처리, 오류 가르기는 vanilla-engine 의 엑스박스 PC 구현과 같습니다
- `initXbox`, `runXboxFrame`, `shutdownXbox`: DLL 을 열고 게이밍 런타임, 작업 줄, 엑스박스 서비스 차례로 켭니다. 안 되면 까닭을 담아 던지고 켠 것을 되돌립니다. 끝난 일은 콜백 대신 `runXboxFrame` 이 물어봐서 풉니다
- `signIn`, `getSignedInUser`, `setUserChangedListener`: 화면 없는 로그인과 화면을 띄우는 로그인, 기기에서 로그아웃한 것 알리기
- `setAchievementProgress`: 도전 과제의 진행도. 이미 채운 것은 성공입니다
- `openSaveDirectory`, `readSaveText`, `writeSaveText`, `removeSaveText`, `listSaveKeys`: 엑스박스가 클라우드와 맞추는 폴더에 글을 읽고 씁니다. 파일 이름과 꼴이 vanilla-engine 의 `FolderSaveStorage` 와 같습니다
- `XboxError`, `XboxErrorKind`: 실패의 갈래(vanilla.js 의 `PlatformServiceErrorKind` 와 같은 일곱)와 GDK 의 오류 번호
- `attachElectron` 과 `electron/preload.js`: 메인 프로세스와 게임 창을 잇습니다. 창에는 `window.xboxBridge` 만 엽니다
- `vanilla/xboxplatformservice.js`: vanilla.js 의 `Engine.setPlatformService` 에 끼우는 플랫폼 서비스. vanilla.js 는 게임이 넘깁니다
- 예제: Node.js 로 붙어 보기, Electron 에서 로그인, 도전 과제, 세이브를 단추로 눌러 보기
- 진짜 계정으로 하는 로그인, 도전 과제, 클라우드 세이브는 아직 확인하지 못했습니다. 확인한 범위는 리드미의 '확인한 것과 확인하지 못한 것' 에 있습니다
