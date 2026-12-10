# 어등산 휴무 관리

날짜를 누르고 이름을 골라 근무(하우스) 또는 휴무를 등록하는 모바일 웹. 설치할 패키지 없음 (Node 22.13+, Python 3).

## 온라인 버전 (GitHub Pages + 구글 시트)

화면은 `docs/`, 저장은 구글 시트에 붙인 `apps-script/Code.gs`. 직원 명단과 비밀번호는 시트에만 있다.

1. https://sheets.new 로 새 시트 → 확장 프로그램 → Apps Script
2. `apps-script/Code.gs` 내용을 붙여넣고 저장 → 함수 `setup` 실행 (권한 허용)
3. 시트의 `설정` 탭 B1 에 비밀번호, `명단` 탭 A2 부터 이름
4. 배포 → 새 배포 → 웹 앱, 실행 계정 "나", 액세스 "모든 사용자"
5. 받은 `…/exec` 주소를 `docs/index.html` 의 `API_URL` 에 넣고 push

Code.gs 를 고치면 배포 → 배포 관리 → 새 버전으로 다시 배포해야 반영된다.

아래는 맥에서 직접 돌리는 로컬 버전.

## 실행

```sh
python3 import_roster.py 어등산휴무양식.xlsx   # 최초 1회: 11월 시트 명단 → data/roster.json
node server.js                                 # http://127.0.0.1:3000
```

같은 Wi-Fi 의 휴대폰에서 시험하려면 `HOST=0.0.0.0 node server.js` 후 `http://<컴퓨터 IP>:3000`.

## 비밀번호

`data/password.txt` 에 적은 공용 비밀번호 하나로 들어온다. 바꾸면 서버를 다시 켠다.
10분에 10번 틀리면 새 로그인이 잠시 잠긴다.

## 인터넷에서 접속

```sh
caffeinate -i node server.js                        # 맥이 잠들지 않게
cloudflared tunnel --url http://127.0.0.1:3000      # 다른 터미널. 출력되는 https 주소를 공유
```
임시 주소라서 터널을 다시 켜면 주소가 바뀐다. 맥이 켜져 있고 인터넷에 연결돼 있어야 한다.

## 데이터

- `data/roster.json` — 명단. 사람을 넣고 빼려면 이 파일을 고치고 서버를 다시 켠다.
- `data/attendance.db` — 휴무 기록 (SQLite). 백업은 서버를 끄고 이 파일을 복사.
- `data/` 와 엑셀은 `.gitignore` 에 있다.

## 표시

근무와 휴무는 날짜 수를 세기만 한다 (한도·정원 없음).
달력에서 선택한 이름의 근무일은 노란색, 휴무일은 빨간색.
휴무는 평일과 주말을 나눠 센다. 토·일과 공휴일은 주말 휴무.

공휴일은 `docs/holidays.json` (2025~2027년). 새 해나 임시공휴일은 이 파일에 추가하고 서버를 다시 켠다.

## 테스트

```sh
node --test
```
