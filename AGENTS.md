# PixelStudio

Node.js 기반 웹 이미지 편집 툴. 이미지 crop, resize, 투명처리, AI 기반 처리 등을 브라우저에서 제공한다.

## 기술 스택

- **런타임**: Node.js
- **플랫폼**: 웹 (브라우저)
- **도메인**: 이미지 편집 / 처리

## 주요 기능

- 이미지 Crop (자르기)
- 이미지 Resize (크기 조정)
- 투명 처리 (배경 제거 등)
- AI 기반 이미지 처리
- 기타 이미지 편집 유틸리티

## 디렉토리 구조

```
src/
├── server.js              진입점
├── app.js                 Express 앱 / 라우터 / 에러 핸들러
├── routes/
│   ├── pages.js           GET /, /crop, /resize, /compress
│   └── api.js             POST /api/{metadata,crop,resize,compress}
├── services/              sharp 처리 로직 (crop/resize/compress)
├── middlewares/upload.js  multer memoryStorage + 20MB 제한
└── views/                 EJS (layout + 페이지 + partials)
public/
├── css/ (theme.css, app.css)
└── js/  (common.js, crop.js, resize.js, compress.js)
```

## 개발 가이드라인

### 코드 스타일
- 새 파일을 만들기 전에 기존 파일 수정을 우선 고려한다.
- 불필요한 주석은 작성하지 않는다. WHY가 드러나지 않는 경우에만 주석을 단다.
- 경계(외부 입력, 외부 API) 외에는 과도한 방어 코드를 넣지 않는다.

### 커밋 / PR
- 사용자가 명시적으로 요청하지 않는 한 커밋을 생성하지 않는다.
- 커밋 메시지는 "무엇"보다 "왜"에 초점을 둔다.

### 테스트
- UI/프런트엔드 변경은 브라우저에서 실제로 확인한 뒤 완료 보고한다.
- 타입 체크와 단위 테스트만으로 기능 동작을 판단하지 않는다.

### 작업 원칙
- 요청 범위를 벗어난 리팩터링·추상화는 추가하지 않는다.
- 파괴적 작업(파일/브랜치 삭제, force push 등)은 사용자 확인 후 수행한다.

## 실행 / 빌드

- 설치: `npm install`
- 설정: `configuration.example.json` → `configuration.json` 복사 후 수정 (git 제외). `port`, `sessionTtl`(`"12h"` 등), `users`(account/password 여러 개). 모든 페이지·API는 로그인 필요, 세션은 메모리 저장이라 재시작 시 재로그인
- 실행: `npm start` — 백그라운드 실행 (기본 포트 3000) — `http://localhost:3000`
- 로그: `npm run logs` (`logs/server.log` 추적) · 상태: `npm run status` · 중단: `npm stop`
- 포그라운드 실행: `npm run serve` · 개발: `npm run dev` (nodemon)

## 참고

- 프로젝트명: **PixelStudio (픽셀스튜디오)**
