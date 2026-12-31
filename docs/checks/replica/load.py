#!/usr/bin/env python3
"""운영 1월 편성을 로컬 복제본에 넣는다. 날짜는 SHIFT 일 옮겨 '지금'이 1월 수업 기간 안이 되게 한다."""
import json, subprocess, sys, datetime as dt
import os
SP=os.environ['VERIFY_DIR']  # 운영에서 받은 자료를 두는 폴더 (저장소 밖 — 학생 이름이 든다)
DB=sys.argv[1] if len(sys.argv)>1 else 'replica'
SHIFT=int(sys.argv[2]) if len(sys.argv)>2 else -7
J=json.load(open(SP+'/jan.json',encoding='utf-8'))
def d(s): return None if s is None else (dt.date.fromisoformat(s)+dt.timedelta(days=SHIFT)).isoformat()
def q(v):
    if v is None: return 'null'
    if isinstance(v,bool): return 'true' if v else 'false'
    if isinstance(v,(int,float)): return str(v)
    if isinstance(v,(list,dict)): return "'"+json.dumps(v,ensure_ascii=False).replace("'","''")+"'"
    return "'"+str(v).replace("'","''")+"'"
sql=[]
A=sql.append
A("begin;")
# 사람 — 트리거 없이 그대로
A("set local session_replication_role = replica;")
people=J['staff']+J['students']
for p in people:
    A(f"insert into auth.users (id, email, raw_user_meta_data) values ({q(p['id'])}, {q(p['id'][:8]+'@example.test')}, {q({'name':p['name']})});")
    A(f"insert into public.profiles (id, name, role, subject, test_role) values ({q(p['id'])}, {q(p['name'])}, {q(p['role'])}, {q(p.get('subject'))}, {q(p.get('test_role'))});")
# 기준 자료
A("delete from public.courses;")
for c in J['courses']:
    A(f"insert into public.courses (id, code, name, course_type, target_score, is_active, program, includes_levels) values ({c['id']}, {q(c['code'])}, {q(c['name'])}, {q(c['course_type'])}, {q(c['target_score'])}, {q(c['is_active'])}, {q(c['program'])}, '{{{','.join(map(str,c['includes_levels']))}}}');")
A("delete from public.lc_audio_tracks; delete from public.lc_books;")
for b in J['lc_books']:
    A(f"insert into public.lc_books (id, level, book_set, lesson_offset) values ({b[0]}, {b[1]}, {q(b[2])}, {b[3]});")
    for day,n in (b[4] or {}).items():
        for i in range(n):
            A(f"insert into public.lc_audio_tracks (file_path, file_name, book_id, day, sort_order) values ('lc/{b[0]}/{day}/{i}.mp3', 'd{day}-{i}.mp3', {b[0]}, {int(day)}, {i});")
A("delete from public.textbook_items;")
for i in J['textbook_items']:
    A(f"insert into public.textbook_items (id, level, subject, book_set, name, price, active) values ({i[0]}, {i[1]}, {q(i[2])}, {q(i[3])}, {q(i[4])}, {i[5]}, {q(i[6])});")
A("set local session_replication_role = origin;")
# 기수 · 달력 · 반 — 트리거를 켜 둔다 (회차 · 담당 강사를 DB 가 스스로 만든다)
t=J['term']
A(f"insert into public.terms (id, year, month, enrollment_opens_at, closes_at) values ({t['id']}, {t['year']}, {t['month']}, {q(d(t['enrollment_opens_at']))}, {q(d(t['closes_at']))});")
for date,track in J['class_dates']:
    A(f"insert into public.term_class_dates (term_id, date, track) values ({t['id']}, {q(d(date))}, {q(track)});")
cols="id,course_id,bundle_id,track,start_time,end_time,time_block,enrollment_opens_at,closes_at,target_sessions,instructor_id,capacity,tuition,status,live_tuition,book_set,recorded,live_to_replay,subject,first_subject,second_start"
for s in J['sections']:
    s=list(s); s[7]=d(s[7]); s[8]=d(s[8])
    A(f"insert into public.class_sections ({cols},term_id) overriding system value values ({', '.join(q(v) for v in s)}, {t['id']});")
# 학생의 등록 · 배정 — 운영 그대로 (개강 전 preliminary) 넣고, 뒤에서 매일 0시 작업을 돌린다
A("set local session_replication_role = replica;")
for o in J['orders']:
    A(f"insert into public.enrollment_orders (id, user_id, status, activates_on, access_until, months) overriding system value values ({o[0]}, {q(o[1])}, {q(o[2])}, {q(d(o[3]))}, {q(d(o[4]))}, {o[6]});")
for e in J['enrollments']:
    A(f"insert into public.enrollments (id, student_id, section_id, mode, order_id, status) overriding system value values ({e[0]}, {q(e[1])}, {e[2]}, {q(e[3])}, {e[4]}, 'active');")
A("set local session_replication_role = origin;")
for tbl in ('class_sections','enrollment_orders','enrollments','lc_books','textbook_items','courses'):
    A(f"select setval(pg_get_serial_sequence('public.{tbl}','id'), (select max(id) from public.{tbl}));")
A("commit;")
open(SP+'/load.sql','w',encoding='utf-8').write('\n'.join(sql)+'\n')
r=subprocess.run(['psql','-h','/var/run/postgresql','-p','54329','-U','postgres','-q','-At','-v','ON_ERROR_STOP=1','-d',DB,'-f',SP+'/load.sql'],capture_output=True,text=True)
print((r.stdout+r.stderr)[-1500:] or 'load ok')
# 회차 대조 — 운영의 (회차 수, 첫날, 마지막 날) 과 같은가
import collections
out=subprocess.run(['psql','-h','/var/run/postgresql','-p','54329','-U','postgres','-q','-At','-d',DB,'-c',"select section_id, count(*), min(date), max(date) from public.session_dates group by 1"],capture_output=True,text=True).stdout
local={int(a):(int(b),c,e) for a,b,c,e in (l.split('|') for l in out.strip().splitlines())}
bad=[(k,v,local.get(int(k))) for k,v in J['sessions'].items() if local.get(int(k))!=(v[0],d(v[1]),d(v[2]))]
print('회차 대조: 반', len(J['sessions']), '개 중 다른 것', len(bad), bad[:5])
