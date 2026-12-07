# 타자 빨리쓰기 (아이스브레이킹)

- 교육생 휴대폰: https://stat-typing-1207.vercel.app/
- 강의장 스크린(진행): https://stat-typing-1207.vercel.app/screen — ⚙️ 를 누르고 비밀번호 입력

## 구조
- `src/` 원본 코드, `public/` 실제로 배포되는 파일 (`node build.mjs` 로 `public/js` 생성)
- `database.rules.json` Firebase Realtime Database 규칙 (Firebase 콘솔에 붙여넣기)
- `test/load-test.mjs` 40명 동시 접속 시험, `test/reset.mjs` 데이터 초기화

GitHub 기본 브랜치에 올리면 Vercel이 자동으로 다시 배포합니다.
