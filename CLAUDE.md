# 어등산 휴무 관리

직원들이 휴대폰에서 날짜를 누르고 이름을 골라 근무(하우스)·휴무를 등록하는 웹.
구조와 실행 방법은 @README.md 참고.

## 지금 상태
- 운영 중: https://hjtak-hub.github.io/eodeungsan (GitHub Pages, `docs/`)
- 저장: 구글 시트 + Apps Script (`apps-script/Code.gs`). 명단과 비밀번호는 시트에만 있다.
- `server.js` + `public/` 는 로컬 버전. 지금 운영에는 쓰지 않는다.

## 지켜야 할 것
- 이 저장소는 공개다. 직원 실명, 비밀번호, 엑셀, `data/` 는 절대 커밋하지 않는다.
- 화면은 한국어, 모바일 우선.
- `docs/` 는 main 에 push 하면 운영에 반영된다.
- `Code.gs` 는 push 만으로 반영되지 않는다. Apps Script 에 붙여넣고 배포 → 배포 관리 → 새 버전.
- 구글 시트와 Apps Script 는 소유자만 수정한다 (공유 "제한됨").

## 동작 규칙
- 근무·휴무는 날짜 수만 센다. 한도·정원으로 막지 않는다.
- 휴무는 평일과 주말을 나눠 센다. 토·일과 공휴일(`docs/holidays.json`)은 주말.

## 확인
`node --test`
