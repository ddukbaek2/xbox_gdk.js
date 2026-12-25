//==============================================================================
// 네이티브 메모리와 부르는 꼴을 보는 가짜 GDK. (nativecall.test.js 가 그때 컴파일합니다. 맥과 리눅스)
//
// 함수 이름, 인자, 구조체의 꼴은 마이크로소프트의 공개 문서를 보고 직접 적은 것입니다. GDK 의 파일이 아닙니다.
// 비동기 일은 다른 스레드에서 조금 뒤에 끝나고, 그때 비동기 칸과 넘겨받은 글을 읽습니다. 그 사이에 자리가 바뀌거나 놓였으면 결과가 달라집니다.
//==============================================================================
#include <pthread.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#define RESULT_OK 0
#define RESULT_PENDING ((int32_t)0x8000000A)
#define RESULT_ABORT ((int32_t)0x80004004)
#define RESULT_BAD_ARGUMENT ((int32_t)0x80070057)

typedef struct XAsyncBlock {
	void *queue;
	void *context;
	void (*callback)(struct XAsyncBlock *);
	void *internal[4];
} XAsyncBlock;

typedef struct {
	void *queue;
	const char *scid;
} XblInitArgs;

typedef struct {
	XAsyncBlock *asyncBlock;
	const char *text;
	char *result;
	volatile int32_t status;
	volatile bool isCancelled;
	pthread_t thread;
} Operation;

static int queueObject;
static int userObject;
static int contextObject;
static int dispatchCount = 0;
static char initializedText[64];

static void *runOperation(void *argument) {
	Operation *operation = argument;
	for (int waitCount = 0; waitCount < 50 && !operation->isCancelled; ++waitCount) {
		usleep(1000);
	}
	XAsyncBlock *asyncBlock = operation->asyncBlock;
	if (asyncBlock->queue != &queueObject || asyncBlock->context != NULL || asyncBlock->callback != NULL || asyncBlock->internal[0] != operation) {
		operation->status = RESULT_BAD_ARGUMENT;
	}
	else if (operation->isCancelled) {
		operation->status = RESULT_ABORT;
	}
	else {
		if (operation->text != NULL) {
			operation->result = strdup(operation->text);
		}
		operation->status = RESULT_OK;
	}
	return NULL;
}

static int32_t startOperation(XAsyncBlock *asyncBlock, const char *text) {
	Operation *operation = calloc(1, sizeof(Operation));
	operation->asyncBlock = asyncBlock;
	operation->text = text;
	operation->status = RESULT_PENDING;
	asyncBlock->internal[0] = operation;
	return pthread_create(&operation->thread, NULL, runOperation, operation) == 0 ? RESULT_OK : RESULT_BAD_ARGUMENT;
}

int32_t XGameRuntimeInitialize(void) {
	return RESULT_OK;
}

void XGameRuntimeUninitialize(void) {
}

int32_t XTaskQueueCreate(uint32_t workMode, uint32_t completionMode, void **queue) {
	*queue = &queueObject;
	dispatchCount = 2;
	return workMode == 1 && completionMode == 0 ? RESULT_OK : RESULT_BAD_ARGUMENT;
}

bool XTaskQueueDispatch(void *queue, uint32_t port, uint32_t timeout) {
	return queue == &queueObject && port == 1 && timeout == 0 && dispatchCount-- > 0;
}

void XTaskQueueCloseHandle(void *queue) {
}

int32_t XAsyncGetStatus(XAsyncBlock *asyncBlock, bool isWaiting) {
	Operation *operation = asyncBlock->internal[0];
	while (isWaiting && operation->status == RESULT_PENDING) {
		usleep(500);
	}
	return operation->status;
}

void XAsyncCancel(XAsyncBlock *asyncBlock) {
	((Operation *)asyncBlock->internal[0])->isCancelled = true;
}

int32_t XUserAddAsync(uint32_t options, XAsyncBlock *asyncBlock) {
	return options == 1 || options == 4 ? startOperation(asyncBlock, NULL) : RESULT_BAD_ARGUMENT;
}

int32_t XUserAddResult(XAsyncBlock *asyncBlock, void **user) {
	*user = &userObject;
	return RESULT_OK;
}

void XUserCloseHandle(void *user) {
}

int32_t XUserGetId(void *user, uint64_t *userNumber) {
	*userNumber = 18446744073709551615ULL;
	return user == &userObject ? RESULT_OK : RESULT_BAD_ARGUMENT;
}

int32_t XUserGetGamertag(void *user, uint32_t component, size_t size, char *gamertag, size_t *used) {
	return component == 3 && used == NULL && snprintf(gamertag, size, "바닐라#1234") < (int)size ? RESULT_OK : RESULT_BAD_ARGUMENT;
}

int32_t XUserGetState(void *user, uint32_t *state) {
	*state = 0;
	return RESULT_OK;
}

int32_t XUserGetIsGuest(void *user, bool *isGuest) {
	*isGuest = true;
	return RESULT_OK;
}

int32_t XGameSaveFilesGetFolderWithUiAsync(void *user, const char *configurationId, XAsyncBlock *asyncBlock) {
	return startOperation(asyncBlock, configurationId);
}

int32_t XGameSaveFilesGetFolderWithUiResult(XAsyncBlock *asyncBlock, size_t size, char *folder) {
	Operation *operation = asyncBlock->internal[0];
	const char *directory = getenv("FAKE_GDK_SAVE_DIRECTORY");
	return snprintf(folder, size, "%s/%s", directory, operation->result) < (int)size ? RESULT_OK : RESULT_BAD_ARGUMENT;
}

int32_t XblInitialize(const XblInitArgs *arguments) {
	snprintf(initializedText, sizeof(initializedText), "%s", arguments->scid);
	return arguments->queue == &queueObject && strlen(arguments->scid) > 0 ? RESULT_OK : RESULT_BAD_ARGUMENT;
}

int32_t XblCleanupAsync(XAsyncBlock *asyncBlock) {
	return startOperation(asyncBlock, NULL);
}

int32_t XblContextCreateHandle(void *user, void **context) {
	*context = &contextObject;
	return user == &userObject ? RESULT_OK : RESULT_BAD_ARGUMENT;
}

void XblContextCloseHandle(void *context) {
}

int32_t XblAchievementsUpdateAchievementAsync(void *context, uint64_t userNumber, const char *achievementId, uint32_t percent, XAsyncBlock *asyncBlock) {
	if (context != &contextObject || userNumber != 18446744073709551615ULL || (strcmp(achievementId, "도전 7") != 0 && strcmp(achievementId, "1") != 0) || percent != 100) {
		return RESULT_BAD_ARGUMENT;
	}
	return startOperation(asyncBlock, achievementId);
}
