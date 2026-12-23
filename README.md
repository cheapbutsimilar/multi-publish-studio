# Content Publisher

**YouTube (Shorts/일반) · X · Instagram Reels · TikTok · Threads** 업로드 화면을 한 번에 자동 입력하는 크롬 확장 프로그램 (Manifest V3, Side Panel).

> **원칙: 자동 입력은 확장이, 최종 게시는 사람이.**
> 영상·썸네일 첨부, 제목·본문·태그·AI 라벨 입력까지만 대신 끝내고, **게시 / 공유 / 예약 버튼은 절대 누르지 않습니다.**
> 이미 로그인된 브라우저 세션을 그대로 쓰기 때문에 API 키·비밀번호가 필요 없고, 사람이 직접 게시하므로 봇 판정·제재 위험을 줄입니다.

---

## 주요 기능

| 영역 | 기능 |
| --- | --- |
| 📦 작업 패키지 | 영상(MP4/MOV), 16:9 · 9:16 · 4:5 · 1:1 커버, 제목, 설명글, 해시태그, YouTube 태그, AI 생성 라벨, 아동용 여부, Shorts/일반 형식, 예약 발행 옵션을 하나의 패키지로 저장 (여러 개 관리·복제) |
| 📁 폴더 불러오기 | 폴더를 고르면 MP4 + 썸네일(파일명 힌트 → 실제 비율 순으로 슬롯 자동 분류) + `meta.json` / `title.txt` / `description.txt` / `hashtags.txt` / `tags.txt` 자동 인식 — [예시](examples/sample-package) |
| 💾 JSON 입출력 | 메타데이터를 JSON 으로 내보내기/불러오기 (파일은 이름으로 참조) |
| ✂ 자동 크롭 프리뷰 | 원본 이미지 1장 또는 **영상의 특정 프레임**에서 4가지 비율을 동시에 미리보기. 비율별 초점(가로/세로)·확대 조정 후 플랫폼 권장 해상도(1280×720, 1080×1920, 1080×1350, 1080×1080)로 렌더 |
| ✍ 플랫폼별 자동 변환 | 원문 1개 → YouTube 장문 / X 280자(가중치: 한글·이모지 2, URL 23) / Instagram·TikTok 훅+해시태그 중심 / Threads 대화체+토픽 태그 1개. 글자 수 게이지, 경고, **직접 편집 모드**, 플랫폼별 커버 비율 지정 |
| 🔐 로그인 상태 확인 | 각 플랫폼의 세션 쿠키로 로그인 여부 표시, 클릭 시 해당 플랫폼 탭으로 이동 |
| 🚀 병렬 자동 입력 | 선택한 플랫폼 업로드 페이지를 동시에(또는 순차로) 열고 자동 입력. 열린 탭 재사용 / 새 창 옵션 |
| 📊 진행 대시보드 | 플랫폼 카드별 체크리스트 (✓ 영상 업로드 / 제목 / 본문 / 태그 / 커버 / AI 표기 / 예약) + 상태 `게시 대기 중`, [바로 보기] [재시도(실패 단계만)] [처음부터] [문제 로그 복사] |
| 🛡 안전장치 | 게시 계열 라벨(Post, Publish, Share, Schedule, 게시, 공유, 예약 …)과 알려진 게시 버튼 ID는 클릭 함수 차원에서 거부. 완료 후 게시 버튼을 주황색으로 **강조만** 하고 페이지에 안내 배너 표시 |
| 🔧 셀렉터 오버라이드 | 플랫폼 UI가 바뀌어도 설정에서 `"플랫폼.키": [셀렉터…]` JSON 으로 즉시 보정 (업데이트 대기 불필요) |
| 🌐 한국어 / English | UI·페이지 배너·AI 고지 문구 전환, 라이트/다크 모드 자동 |

## 플랫폼별 지원 현황

| 단계 | YouTube Studio | X | Instagram | TikTok Studio | Threads |
| --- | --- | --- | --- | --- | --- |
| 영상 업로드 | ✅ | ✅ | ✅ (만들기 → 게시물 → 다음) | ✅ | ✅ |
| 제목 | ✅ (100자) | – | – | – | – |
| 본문 | ✅ (5,000자) | ✅ (280) | ✅ (2,200) | ✅ (4,000) | ✅ (500) |
| 태그 | ✅ 태그 칩 (500자) + 설명 해시태그 | 해시태그 검증 | 해시태그 검증 (최대 5) | 해시태그 검증 | 토픽 태그 1개 |
| 커버 | ✅ 맞춤 썸네일 (Shorts 제외) | – | ✅ 커버 사진 시도 → 실패 시 수동 | ✋ 수동 (전용 편집기) | – |
| AI 표기 | ✅ 변경/합성 콘텐츠 "예" | ✋ 본문 고지 문구 | ✅ AI 레이블 토글 | ✅ AI 생성 콘텐츠 토글 | ✋ 본문 고지 문구 |
| 예약 | ✋ 마지막 단계에서 직접 | ✋ | ✋ | ✋ | ✋ |
| 기타 | 아동용 여부 자동 응답, 세로·3분 이하 → `#Shorts` | | | | |

✋ = 체크리스트에 `직접 확인` 으로 표시됩니다 (값/시간 함께 표시).

## 설치 & 사용

```bash
npm install
```

```bash
npm run build
```

1. Chrome → `chrome://extensions` → **개발자 모드** ON → **압축해제된 확장 프로그램을 로드** → `dist/` 폴더 선택
2. 툴바의 Content Publisher 아이콘 클릭 → 사이드 패널 열림
3. **📦 패키지**: 영상·커버·제목·설명글·해시태그 입력 (또는 📁 폴더 불러오기)
4. **🚀 플랫폼**: 올릴 플랫폼 체크 → 🔐 로그인 상태 확인 → 미리보기로 플랫폼별 변환 결과 확인/수정 → ▶ 자동 입력 시작
5. **📊 진행 상황**: 모든 카드가 `게시 대기 중`이 되면 [바로 보기]로 각 탭을 검토하고 **강조된 게시 버튼을 직접 클릭**

## 스크립트

| 명령 | 설명 |
| --- | --- |
| `npm run build` | 타입체크 → Vite(사이드 패널·브리지) → esbuild(백그라운드 ESM, 콘텐츠 스크립트 IIFE) → `dist` 무결성 검사 |
| `npm run dev` | 사이드 패널 watch 빌드 |
| `npm test` | 텍스트 변환 단위 테스트 (Vitest) |
| `npm run e2e` | 빌드된 확장을 실제 Chromium 에 로드하고 **모의** X / YouTube 업로드 페이지(네트워크 가로채기, 실제 사이트 접속 없음)에서 폴더 불러오기 → 자동 크롭 → 자동 입력 → 게시 버튼 미클릭까지 검증 (Playwright 필요) |
| `npm run icons` | 아이콘 PNG 재생성 (의존성 없음) |

## 아키텍처

```
┌──────────────── Side Panel (React) ────────────────┐
│ 패키지 편집 · 크롭 · 플랫폼 변환 미리보기 · 대시보드 │
│  chrome.storage.local (패키지/설정/작업 상태)          │
│  IndexedDB (영상·이미지 Blob, 확장 origin)           │
└───────────────┬─────────────────────────────────────┘
                │ runtime.sendMessage (START / RETRY / FOCUS / CHECK_LOGIN …)
┌───────────────▼──── Background Service Worker ─────┐
│ 탭 열기/재사용 · 로드 대기 · 콘텐츠 스크립트 주입     │
│ 작업 상태 직렬화 저장 · 쿠키 기반 로그인 체크          │
│ 1회용 파일 토큰 발급 · 청크 전송(폴백)                │
└───────────────┬─────────────────────────────────────┘
                │ tabs.sendMessage(CP_FILL, payload)
┌───────────────▼──── Content Script (플랫폼 탭) ─────┐
│ 플랫폼 어댑터(youtube/x/instagram/tiktok/threads)     │
│  단계 실행기 → CP_STEP / CP_LOG / CP_DONE 보고         │
│  파일: 숨김 iframe(bridge.html) ─postMessage(File)→   │
│        DataTransfer → <input type=file> / drop        │
│  텍스트: paste 이벤트 → execCommand → native setter    │
│  게시 버튼: 강조만, 클릭 거부 가드                      │
└─────────────────────────────────────────────────────┘
```

```
src/
├─ shared/        types · platforms(제한·규칙·URL) · textTransform(변환/요약/카운트) · fileStore(IndexedDB) · storage · messages
├─ background/    서비스 워커 (오케스트레이션)
├─ content/       index(실행기) · dom(쿼리/입력/클릭 가드) · fileFetcher · overlay · adapters/*
├─ bridge/        bridge.html — IndexedDB 파일을 페이지로 넘기는 확장 origin iframe
└─ sidepanel/     App · components(PackageEditor, CoverCropper, PlatformPanel, Dashboard, SettingsPanel) · i18n · media
```

### 대용량 영상 전달 방식
콘텐츠 스크립트는 확장 origin 의 IndexedDB 에 접근할 수 없습니다. 그래서 백그라운드가 **1회용 토큰**(2분 만료, `storage.session`)을 발급하고, 콘텐츠 스크립트가 숨김 `bridge.html` iframe 을 띄우면 iframe 이 토큰을 검증한 뒤 `File` 객체 자체를 `postMessage` 로 넘깁니다(구조화 복제 — base64 변환 없음). iframe 이 차단되는 환경에서는 백그라운드를 통한 8 MB 청크 전송으로 자동 폴백합니다.

### 플랫폼 UI 변경 대응
셀렉터는 어댑터마다 여러 후보 + 텍스트(한/영) 매칭 + 오픈 Shadow DOM 탐색으로 찾습니다. 그래도 깨지면:
1. 대시보드에서 실패 단계의 **📋 문제 로그 복사** → 시도한 셀렉터와 URL 확인
2. 설정 → 셀렉터 오버라이드에 새 셀렉터를 넣고 **재시도** (해당 단계만 다시 실행)

| 키 예시 | 용도 |
| --- | --- |
| `youtube.title`, `youtube.description`, `youtube.tagsInput`, `youtube.thumbnailInput`, `youtube.fileInput`, `youtube.showMore` | YouTube Studio |
| `x.editor`, `x.fileInput` | X |
| `instagram.createButton`, `instagram.fileInput`, `instagram.caption` | Instagram |
| `tiktok.fileInput`, `tiktok.caption` | TikTok |
| `threads.createButton`, `threads.editor`, `threads.fileInput` | Threads |

## 참고 / 한계
- 각 플랫폼의 웹 UI는 예고 없이 바뀝니다. 자동 입력은 최선 노력(best-effort)이며, 실패한 단계는 체크리스트와 로그로 드러나도록 설계했습니다.
- Instagram 해시태그 최대 5개(2025-12 정책), Threads 토픽 태그 1개, YouTube 해시태그 15개 초과 시 전부 무시 등 규칙은 `src/shared/platforms.ts` 에서 조정할 수 있습니다.
- 자동화 사용은 각 플랫폼 이용약관을 확인하고 본인 계정에서 책임감 있게 사용하세요. 이 도구는 의도적으로 최종 게시를 사람에게 맡깁니다.

## License

이 저장소의 소스 코드는 [MIT License](LICENSE)로 제공됩니다.

이 확장은 각 대상 플랫폼(YouTube, X, Instagram, TikTok, Threads)의 업로드 화면에 자동으로 입력하는 도구입니다. 자동 입력·게시 자동화에는 각 플랫폼의 서비스 약관이 적용되며, 사용하기 전에 해당 약관을 확인하고 준수할 책임은 사용자에게 있습니다. 최종 게시 버튼은 의도적으로 사람이 직접 누르도록 되어 있습니다.
