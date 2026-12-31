# 로컬 복제본 점검 — 반 유형마다 가상의 신규 학생을 넣어 실제 규칙으로 돌려 본다

2026-12-31 Alan — "앞으로 현장수강생들이 가입을 할텐데 제대로 작동하는지가 중요해. 수강증으로 등급에 맞게 배치 · 등급에 따른 숙제제출, LC음원듣기,
라이브방송보기, 다시보기영상 · 학생명단도 제대로 잘 들어가는지".

운영 DB 에 가상 학생을 넣어 볼 수는 없다. 그래서 **운영과 같은 틀**(마이그레이션을 전부 재생한 로컬 Postgres)에 **운영의 그 달 반 편성**을 옮기고,
반 유형마다 학생을 하나씩 넣어 그 학생으로 로그인했을 때(RLS 그대로) 무엇이 열리는지 본다. 운영 자료는 읽기만 한다.

## 순서

1. `./build.sh` — 로컬 PG 16 에 Supabase 대역(`00_stubs.sql` — auth · storage · cron · vault · net)을 깔고 `supabase/migrations/*.sql` 을 전부 재생한다.
   한 파일이라도 오류면 멈춘다. (PG 자료 폴더는 `/var/lib/postgresql/verify` — 세션 임시 폴더에 두면 권한이 다시 잠겨 서버가 죽는다.)
2. 운영에서 그 달 자료를 받는다 — `export-a.sql`(기수 · 강좌 · 반 · 달력 · 회차 수 · 배정 · LC 교재) · `export-b.sql`(그 달 수강증의 판독 값과 원문 견본).
   **조회만 한다.** 결과를 `$VERIFY_DIR/jan.json` · `$VERIFY_DIR/receipts.json` 으로 둔다 — **학생 이름 · 수강증 원문이 들어 있으니 저장소 밖에** 둔다(커밋 금지).
   다른 달은 두 조회의 `year = … and month = …` 만 고친다.
3. `VERIFY_DIR=… python3 load.py replica -7` — 그 자료를 복제본에 넣는다. 날짜는 며칠 옮겨(끝 인자, 7의 배수) **지금이 그 달 수업 기간 안**이 되게 한다
   (DB 시계를 못 바꾸니 자료를 옮긴다). 반은 트리거를 켠 채 넣어 **회차 · 담당 강사를 DB 가 스스로** 만들고, 운영의 회차 수 · 첫날 · 마지막 날과 견준다.
4. `select * from private.run_daily_status_transition()` — 매일 0시 작업을 실제로 돌린다 (예비등록 → 등록, 회원 · 졸업생 → 수강생).
5. `psql … -f seed.sql` — 모든 시간 반에 방송 링크 · 다시보기를 넣고, 가상 학생 만들기(`t.add_student` — 가입 트리거 → 앱의 반 배정과 같은 줄)와
   로그인한 학생이 보는 것(`t.report` — security invoker, RLS 그대로)을 만든다.
6. `VERIFY_DIR=… python3 sim.py replica` — 반 유형마다 학생을 넣고 열리는 반 · 방송 · 다시보기 · LC 음원을 **손으로 적은 기대값**과 견준다.
   반 유형 표(`TYPES`)와 반 id 는 그 달 것으로 고친다.
7. `VERIFY_DIR=… python3 export_world.py` 뒤, `*.verify.test.ts.txt` 두 개를 `src/__verify__/` 에 `.ts` 로 복사해 `VERIFY_DIR=… npx vitest run src/__verify__` —
   **실제 판독 · 대조 · 자동 승인 코드**에 수강증 원문과 반 유형별 수강증을, **실제 학생명단 · 숙제 칸 코드**에 복제본의 배정을 넣는다. 끝나면 `src/__verify__` 를 지운다(커밋 금지).

## 못 보는 것

- 브라우저 화면 · 실기기. Next 화면은 PostgREST · 로그인 서버가 없어 띄우지 못한다 — DB 규칙(RLS · 함수)과 순수 함수까지다.
- OCR. 수강증 **원문 글자**부터 돌린다 (사진 → 글자는 `npm run ocr:check`).
- 운영에만 있는 설정(환경변수 · 크론의 바깥 호출 · 유튜브 연결).
