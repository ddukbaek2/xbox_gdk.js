//==============================================================================
// vanilla.js 의 플랫폼 서비스. (게임 창 쪽, 브라우저가 여는 ES 모듈)
//
// vanilla.js 를 품지 않습니다. 게임이 쓰는 vanilla.js 의 모듈을 넘기면, 그 PlatformService 를 이어받은 것을 줍니다.
// GDK 는 메인 프로세스에 있고, 여기서는 electron/preload.js 가 여는 다리(window.xboxBridge)만 부릅니다.
//
//   import * as vanilla from "./vanilla.js";
//   import { createXboxPlatformService } from "./xboxplatformservice.js";
//
//   engine.setPlatformService(createXboxPlatformService(vanilla)).catch((error) => {
//       console.log(error.kind);   // 엑스박스가 아니면 서비스 없이 돕니다.
//   });
//==============================================================================


//==============================================================================
// 플랫폼 서비스 하나 만들기.
//==============================================================================
/**
 * @param { object } vanilla 게임이 쓰는 vanilla.js 의 모듈. (import * as vanilla)
 * @param { object } [xboxBridge] preload 가 여는 다리. (없으면 window.xboxBridge)
 * @returns { object } vanilla.PlatformService 를 이어받은 객체. (Engine.setPlatformService 에 넘깁니다)
 */
export function createXboxPlatformService(vanilla, xboxBridge = globalThis.xboxBridge) {
	const XboxPlatformService = createXboxPlatformServiceClass(vanilla);
	return new XboxPlatformService(xboxBridge);
}


//==============================================================================
// 플랫폼 서비스의 클래스 만들기. (더 이어받을 때 씁니다)
//==============================================================================
/**
 * @param { object } vanilla 게임이 쓰는 vanilla.js 의 모듈. (import * as vanilla)
 * @returns { Function } vanilla.PlatformService 를 이어받은 클래스. (생성자에 다리를 넘깁니다)
 */
export function createXboxPlatformServiceClass(vanilla) {
	const { PlatformService, PlatformServiceError, PlatformServiceErrorKind, PlatformUser, SaveStorage } = vanilla;

	//==============================================================================
	// 세이브 저장소. (SaveGameManager.setStorage 에 그대로 넘깁니다)
	//==============================================================================
	class XboxSaveStorage extends SaveStorage {
		#xboxBridge; // 다리.
		#saveDirectoryNumber; // 메인 프로세스가 연 세이브 폴더의 번호.

		//==============================================================================
		// 생성.
		//==============================================================================
		constructor(xboxBridge, saveDirectoryNumber) {
			super();
			this.#xboxBridge = xboxBridge;
			this.#saveDirectoryNumber = saveDirectoryNumber;
		}

		//==============================================================================
		// 읽기. (없거나 못 읽으면 null)
		//==============================================================================
		readText(key) {
			return this.#xboxBridge.readSaveText(this.#saveDirectoryNumber, key);
		}

		//==============================================================================
		// 쓰기. (썼는지)
		//==============================================================================
		writeText(key, text) {
			return this.#xboxBridge.writeSaveText(this.#saveDirectoryNumber, key, text);
		}

		//==============================================================================
		// 지우기.
		//==============================================================================
		removeText(key) {
			this.#xboxBridge.removeSaveText(this.#saveDirectoryNumber, key);
		}

		//==============================================================================
		// 앞머리가 같은 키를 모두 읽기. (정렬한 목록)
		//==============================================================================
		listKeys(prefix) {
			return this.#xboxBridge.listSaveKeys(this.#saveDirectoryNumber, prefix);
		}
	}

	//==============================================================================
	// 엑스박스 PC 의 플랫폼 서비스.
	//==============================================================================
	return class XboxPlatformService extends PlatformService {
		#xboxBridge; // 다리. (엑스박스 판이 아니면 undefined)
		#isInitialized; // 시작했는지.
		#signedInUser; // 로그인한 사용자. (없으면 null)
		#isUserChanged; // 기기에서 로그아웃했는지. (takeUserChanged 가 꺼냅니다)
		#pendingRejects; // 기다리는 청을 거절하는 것. (끝낼 때 cancelled 로 풉니다)

		//==============================================================================
		// 생성.
		//==============================================================================
		constructor(xboxBridge = globalThis.xboxBridge) {
			super();
			this.#xboxBridge = xboxBridge;
			this.#isInitialized = false;
			this.#signedInUser = null;
			this.#isUserChanged = false;
			this.#pendingRejects = new Set();
		}

		//==============================================================================
		// 이름. (러스트 판과 같습니다)
		//==============================================================================
		getName() {
			return "gdk";
		}

		//==============================================================================
		// 시작. (메인 프로세스가 GDK 를 시작했는지 묻습니다. 못 했으면 그 까닭으로 거절합니다)
		//==============================================================================
		async initialize() {
			if (this.#isInitialized) {
				return;
			}
			if (this.#xboxBridge === undefined) {
				throw new PlatformServiceError(PlatformServiceErrorKind.notAvailable, 0, "initialize");
			}
			const { value, error } = await this.#xboxBridge.start();
			if (error !== null) {
				throw new PlatformServiceError(error.kind, error.code, error.operation);
			}
			this.#signedInUser = this.#createUser(value);
			this.#xboxBridge.setUserChangedListener(() => {
				this.#signedInUser = null;
				this.#isUserChanged = true;
			});
			this.#isInitialized = true;
		}

		//==============================================================================
		// 끝. (기다리는 청은 cancelled 로 거절합니다. GDK 는 앱이 닫힐 때 메인 프로세스가 끝냅니다)
		//==============================================================================
		shutdown() {
			if (!this.#isInitialized) {
				return;
			}
			this.#isInitialized = false;
			this.#signedInUser = null;
			this.#isUserChanged = false;
			this.#xboxBridge.setUserChangedListener(null);
			const pendingRejects = Array.from(this.#pendingRejects);
			this.#pendingRejects.clear();
			for (const rejectRequest of pendingRejects) {
				rejectRequest();
			}
		}

		//==============================================================================
		// 로그인.
		//==============================================================================
		async signIn(signInMode) {
			const user = await this.#request("signIn", () => this.#xboxBridge.signIn(signInMode));
			this.#signedInUser = this.#createUser(user);
			return this.#signedInUser;
		}

		//==============================================================================
		// 로그인한 사용자. (없으면 null)
		//==============================================================================
		getSignedInUser() {
			return this.#signedInUser;
		}

		//==============================================================================
		// 기기에서 로그아웃했는지 꺼내기. (한 번 참)
		//==============================================================================
		takeUserChanged() {
			const isUserChanged = this.#isUserChanged;
			this.#isUserChanged = false;
			return isUserChanged;
		}

		//==============================================================================
		// 도전 과제의 진행도 정하기.
		//==============================================================================
		async setAchievementProgress(achievementId, progressPercent) {
			await this.#request("setAchievementProgress", () => this.#xboxBridge.setAchievementProgress(achievementId, progressPercent));
		}

		//==============================================================================
		// 로그인한 사용자의 세이브 저장소. (클라우드와 맞춘 뒤 풀립니다)
		//==============================================================================
		async requestSaveStorage() {
			const saveDirectoryNumber = await this.#request("requestSaveStorage", () => this.#xboxBridge.openSaveDirectory());
			return new XboxSaveStorage(this.#xboxBridge, saveDirectoryNumber);
		}

		//==============================================================================
		// 메인 프로세스에 청하기. (끝나기 전에 shutdown 하면 cancelled 로 거절합니다)
		//==============================================================================
		#request(operation, startRequest) {
			return new Promise((resolve, reject) => {
				if (!this.#isInitialized) {
					reject(new PlatformServiceError(PlatformServiceErrorKind.notInitialized, 0, operation));
					return;
				}
				const rejectRequest = () => {
					reject(new PlatformServiceError(PlatformServiceErrorKind.cancelled, 0, operation));
				};
				this.#pendingRejects.add(rejectRequest);
				startRequest().then(({ value, error }) => {
					this.#pendingRejects.delete(rejectRequest);
					if (error === null) {
						resolve(value);
					}
					else {
						reject(new PlatformServiceError(error.kind, error.code, operation));
					}
				}, () => {
					this.#pendingRejects.delete(rejectRequest);
					reject(new PlatformServiceError(PlatformServiceErrorKind.failed, 0, operation));
				});
			});
		}

		//==============================================================================
		// 다리가 준 사용자를 vanilla.js 의 꼴로. (없으면 null)
		//==============================================================================
		#createUser(user) {
			return user === null ? null : new PlatformUser(user.id, user.displayName, user.isGuest);
		}
	};
}
