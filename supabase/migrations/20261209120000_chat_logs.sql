-- 수업 도우미 챗봇 대화 기록 (2026-12-09 Alan — "대화내용은 강사가 직접확인할 수 있으면 좋겠어. 주로 어떤것들을 물어봤고 어떻게 답변했는지
-- 알아야지 수정이 가능해서")
--
-- - 질문 하나와 그 답 하나가 한 줄이다. **누가 물었는지는 남기지 않는다** — 계정 · IP · 이름 없이 묻는 사람의 갈래(방문자 · 회원 · 수강생 · 강사)만.
--   같은 창에서 이어 물은 것은 화면이 만든 무작위 값(conversation)으로 묶는다 (사람과 잇지 않는다).
-- - 쓰기는 서버(service_role)만 — `/api/chat` 이 답을 다 보낸 뒤 적는다. 읽기는 **강사 · 관리자만**(is_staff — 조교 화면이 아니다, 등급 체계 9).
-- - **90일이 지난 줄은 지운다** — 서버가 적을 때마다 함께 지운다 (`src/lib/chat-log.ts`). 개인정보처리방침 · 챗봇 창 안내와 같은 기간이다.
-- 새 표 = RLS + 정책 + grant 를 이 파일 하나에 (CLAUDE.md 보안). 두 번 돌아도 된다.

create table if not exists public.chat_logs (
  id           bigint generated always as identity primary key,
  created_at   timestamptz not null default now(),
  conversation uuid,
  turn         smallint not null default 1 check (turn between 1 and 40),
  asker        text not null check (asker in ('visitor', 'member', 'student', 'staff')),
  question     text not null check (char_length(question) between 1 and 500),
  answer       text not null default '' check (char_length(answer) <= 12000),
  outcome      text not null default 'ok' check (outcome in ('ok', 'refusal', 'error'))
);

create index if not exists chat_logs_created_at_idx on public.chat_logs (created_at desc);
create index if not exists chat_logs_conversation_idx on public.chat_logs (conversation);

alter table public.chat_logs enable row level security;
revoke all on public.chat_logs from public, anon, authenticated;
grant select on public.chat_logs to authenticated;
grant all on public.chat_logs to service_role;

drop policy if exists "chat_logs: 강사·관리자 조회" on public.chat_logs;
create policy "chat_logs: 강사·관리자 조회" on public.chat_logs
  for select to authenticated using ((select private.is_staff()));
