-- Chạy toàn bộ file này trong Supabase → SQL Editor. Chạy lại nhiều lần cũng không mất dữ liệu.
-- Dòng cuối cùng hiện MẬT KHẨU QUẢN TRỊ (dùng để đăng nhập /admin). Đổi mật khẩu bằng:
--   update app_config set value = 'mat-khau-moi' where key = 'admin_key';
--
-- Trình duyệt không được đọc/ghi thẳng vào bảng (RLS bật, không có policy).
-- Mọi thao tác đi qua các hàm "security definer" bên dưới, nơi kiểm tra quyền và quy tắc.

create table if not exists app_config (key text primary key, value text not null);

create table if not exists events (
  id text primary key,
  title text not null,
  location text,
  organizer_name text not null,
  organizer_token text not null,
  finalized_slot_id bigint,
  created_at timestamptz not null default clock_timestamp()
);

create table if not exists guests (
  id text primary key,
  event_id text not null unique references events(id) on delete cascade,
  name text not null
);

create table if not exists slots (
  id bigint generated always as identity primary key,
  event_id text not null references events(id) on delete cascade,
  start_ms bigint not null,
  end_ms bigint not null,
  author text not null,
  accepted boolean not null default false,
  declined boolean not null default false
);

-- 'busy' / 'gbusy' = giờ bận của người tạo / của người được mời (khoá, không ai đề xuất được vào đó)
alter table slots drop constraint if exists slots_author_check;
alter table slots add constraint slots_author_check check (author in ('admin', 'guest', 'busy', 'gbusy'));

-- các lần nhập sai mật khẩu, để chặn dò mật khẩu
create table if not exists login_failures (at timestamptz not null default clock_timestamp());
alter table login_failures enable row level security;
revoke all on login_failures from anon, authenticated;

-- phân biệt lần sai của admin (mật khẩu) và của người được mời (câu hỏi xác minh)
alter table login_failures add column if not exists kind text not null default 'admin';

-- lời nhắn của người được mời trên một khung giờ đã trả lời
alter table slots add column if not exists comment text;

-- chi tiết do người tạo nhập cho khung giờ đề xuất: địa điểm, hoạt động, ghi chú
alter table slots add column if not exists place text;
alter table slots add column if not exists activity text;
alter table slots add column if not exists note text;

alter table app_config enable row level security;
alter table events enable row level security;
alter table guests enable row level security;
alter table slots enable row level security;
revoke all on app_config, events, guests, slots from anon, authenticated;

insert into app_config values ('admin_key', substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))
on conflict (key) do nothing;

-- ---------- hàm nội bộ (trình duyệt không gọi được) ----------

create or replace function lock_event(p_id text) returns events
language plpgsql security definer set search_path = public, pg_temp as $$
declare ev events;
begin
  select * into ev from events where id = p_id for update;
  if not found then raise exception 'Không tìm thấy buổi hẹn'; end if;
  return ev;
end $$;

create or replace function role_of(p_event events, p_token text, p_pid text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_token = p_event.organizer_token then return 'admin'; end if;
  if exists (select 1 from guests where event_id = p_event.id and id = p_pid) then return 'guest'; end if;
  raise exception 'Bạn chưa tham gia buổi hẹn này';
end $$;

-- Giờ làm việc: T2–T6, 9:00–18:00 giờ Việt Nam (UTC+7)
create or replace function overlaps_work_hours(p_start bigint, p_end bigint) returns boolean
language plpgsql immutable set search_path = public, pg_temp as $$
declare
  h constant bigint := 3600000;
  d bigint;
begin
  for d in ((p_start + 7 * h) / (24 * h)) .. ((p_end - 1 + 7 * h) / (24 * h)) loop
    if extract(dow from date '1970-01-01' + d::int) between 1 and 5
       and p_start < d * 24 * h + (18 - 7) * h
       and p_end > d * 24 * h + (9 - 7) * h then
      return true;
    end if;
  end loop;
  return false;
end $$;

create or replace function check_range(p_event_id text, p_role text, p_start bigint, p_end bigint, p_self bigint)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_start is null or p_end is null or p_start < 0 or p_start % 900000 <> 0 or p_end % 900000 <> 0 then
    raise exception 'Khung giờ không hợp lệ';
  end if;
  if p_end - p_start < 1800000 or p_end - p_start > 43200000 then
    raise exception 'Khung giờ phải dài từ 30 phút đến 12 giờ';
  end if;
  if overlaps_work_hours(p_start, p_end) then
    raise exception 'Giờ làm việc (T2–T6, 9:00–18:00) đã bị khoá';
  end if;
  if exists (select 1 from slots where event_id = p_event_id and author = p_role
             and id is distinct from p_self and start_ms < p_end and end_ms > p_start) then
    raise exception 'Trùng với khung giờ bạn đã tạo';
  end if;
  if p_role in ('busy', 'gbusy') and exists (select 1 from slots where event_id = p_event_id and author in ('admin', 'guest')
                                             and start_ms < p_end and end_ms > p_start) then
    raise exception 'Đang có khung giờ đề xuất ở đây, hãy xoá nó trước';
  end if;
  if p_role in ('admin', 'guest') and exists (select 1 from slots where event_id = p_event_id and author in ('busy', 'gbusy')
                                              and start_ms < p_end and end_ms > p_start) then
    raise exception 'Giờ này có người bận';
  end if;
end $$;

-- Trả về null nếu đúng mật khẩu, ngược lại là câu báo lỗi.
-- (Không "raise" khi sai, vì như vậy lần sai sẽ bị rollback và không đếm được.)
create or replace function check_password(p_password text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_real text;
begin
  select value into v_real from app_config where key = 'admin_key' for update; -- xử lý từng lần thử một
  delete from login_failures where at < clock_timestamp() - interval '15 minutes';
  if (select count(*) from login_failures where kind = 'admin') >= 10 then
    return 'Sai quá nhiều lần, thử lại sau 15 phút';
  end if;
  if p_password is distinct from v_real then
    insert into login_failures default values;
    return 'Sai mật khẩu';
  end if;
  return null;
end $$;

-- ---------- hàm cho trình duyệt ----------

-- Đăng nhập trang quản trị: trả về quyền quản trị của buổi hẹn mới nhất.
create or replace function admin_login(p_password text) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_err text := check_password(p_password);
  ev events;
begin
  if v_err is not null then return json_build_object('error', v_err); end if;
  select * into ev from events order by created_at desc limit 1;
  return json_build_object('id', ev.id, 'organizerToken', ev.organizer_token);
end $$;

create or replace function create_event(p_title text, p_location text, p_organizer_name text, p_admin_key text)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  v_token text := replace(gen_random_uuid()::text, '-', '');
  v_err text := check_password(p_admin_key);
begin
  if v_err is not null then return json_build_object('error', v_err); end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Thiếu tên buổi hẹn'; end if;
  if coalesce(trim(p_organizer_name), '') = '' then raise exception 'Thiếu tên của bạn'; end if;
  insert into events (id, title, location, organizer_name, organizer_token)
  values (v_id, left(trim(p_title), 100), nullif(left(trim(coalesce(p_location, '')), 200), ''),
          left(trim(p_organizer_name), 40), v_token);
  return json_build_object('id', v_id, 'organizerToken', v_token);
end $$;

-- Link mời là "/", luôn hiện buổi hẹn tạo gần nhất.
create or replace function current_event() returns json
language sql security definer set search_path = public, pg_temp as $$
  select json_build_object('id', (select id from events order by created_at desc limit 1));
$$;

create or replace function get_event(p_id text) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare ev events;
begin
  select * into ev from events where id = p_id;
  if not found then raise exception 'Không tìm thấy buổi hẹn'; end if;
  return json_build_object(
    'id', ev.id, 'title', ev.title, 'location', ev.location, 'organizerName', ev.organizer_name,
    'guestName', (select name from guests where event_id = ev.id),
    'finalizedSlotId', ev.finalized_slot_id,
    'slots', coalesce((select json_agg(json_build_object(
        'id', s.id, 'start', s.start_ms, 'end', s.end_ms, 'by', s.author,
        'accepted', s.accepted, 'declined', s.declined, 'comment', s.comment,
        'place', s.place, 'activity', s.activity, 'note', s.note) order by s.start_ms)
      from slots s where s.event_id = ev.id), '[]'::json));
end $$;

-- Người được mời phải trả lời đúng câu hỏi xác minh. Đáp án nằm trong app_config ('coa' hoặc 'khum'):
--   insert into app_config values ('guest_answer', 'coa')
--   on conflict (key) do update set value = excluded.value;
-- Đúng thì thiết bị / trình duyệt nào cũng vào cùng một vai. Sai thì phải đợi 5 phút.
drop function if exists join_event(text, text); -- bản cũ không hỏi gì, không được để lại
create or replace function join_event(p_id text, p_name text, p_answer text) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  ev events := lock_event(p_id);
  v_answer text := (select value from app_config where key = 'guest_answer');
  v_pid text;
begin
  if coalesce(trim(p_name), '') = '' then raise exception 'Thiếu tên'; end if;
  if v_answer is null then return json_build_object('error', 'Chưa đặt đáp án cho câu hỏi xác minh'); end if;
  if exists (select 1 from login_failures where kind = 'guest' and at > clock_timestamp() - interval '5 minutes') then
    return json_build_object('error', 'Vừa có câu trả lời sai, đợi 5 phút rồi thử lại nha');
  end if;
  if p_answer is distinct from v_answer then
    insert into login_failures (kind) values ('guest');
    return json_build_object('error', 'Hông đúng rồi, 5 phút nữa thử lại nha');
  end if;
  select id into v_pid from guests where event_id = ev.id;
  if v_pid is null then
    v_pid := replace(gen_random_uuid()::text, '-', '');
    insert into guests (id, event_id, name) values (v_pid, ev.id, left(trim(p_name), 40));
  end if;
  return json_build_object('participantId', v_pid);
end $$;

-- Mã lưu trong trình duyệt còn dùng được không (hết hiệu lực sau khi admin đặt lại).
create or replace function check_guest(p_id text, p_pid text) returns json
language sql security definer set search_path = public, pg_temp as $$
  select json_build_object('valid', exists (select 1 from guests where event_id = p_id and id = p_pid));
$$;

create or replace function add_slot(p_id text, p_start bigint, p_end bigint, p_token text default null, p_pid text default null)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  ev events := lock_event(p_id);
  v_role text := role_of(ev, p_token, p_pid);
  v_sid bigint;
begin
  if ev.finalized_slot_id is not null then raise exception 'Đã chốt giờ, hãy huỷ chốt để sửa'; end if;
  perform check_range(ev.id, v_role, p_start, p_end, null);
  if (select count(*) from slots where event_id = ev.id and author = v_role) >= 100 then
    raise exception 'Đã đạt giới hạn số khung giờ';
  end if;
  insert into slots (event_id, start_ms, end_ms, author) values (ev.id, p_start, p_end, v_role) returning id into v_sid;
  return json_build_object('id', v_sid);
end $$;

-- Đánh dấu giờ mình bận (người tạo hoặc người được mời).
drop function if exists add_busy(text, bigint, bigint, text);
create or replace function add_busy(p_id text, p_start bigint, p_end bigint, p_token text default null, p_pid text default null)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  ev events := lock_event(p_id);
  v_role text := role_of(ev, p_token, p_pid);
  v_author text := case v_role when 'admin' then 'busy' when 'guest' then 'gbusy' end;
  v_sid bigint;
begin
  if v_author is null then raise exception 'Bạn chưa tham gia buổi hẹn này'; end if;
  if ev.finalized_slot_id is not null then raise exception 'Đã chốt giờ, hãy huỷ chốt để sửa'; end if;
  perform check_range(ev.id, v_author, p_start, p_end, null);
  if (select count(*) from slots where event_id = ev.id and author = v_author) >= 100 then
    raise exception 'Đã đạt giới hạn số khung giờ';
  end if;
  insert into slots (event_id, start_ms, end_ms, author) values (ev.id, p_start, p_end, v_author) returning id into v_sid;
  return json_build_object('id', v_sid);
end $$;

-- Chỉ người tạo nhập chi tiết cho khung giờ mình đề xuất; người được mời chỉ xem.
create or replace function set_slot_details(p_id text, p_sid bigint, p_place text, p_activity text, p_note text, p_token text default null)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  ev events := lock_event(p_id);
begin
  if role_of(ev, p_token, null) <> 'admin' then raise exception 'Chỉ người tạo mới sửa được chi tiết'; end if;
  if length(p_place) > 200 or length(p_activity) > 200 or length(p_note) > 500 then raise exception 'Nội dung quá dài'; end if;
  update slots set place = nullif(trim(coalesce(p_place, '')), ''), activity = nullif(trim(coalesce(p_activity, '')), ''),
                   note = nullif(trim(coalesce(p_note, '')), '')
  where id = p_sid and event_id = ev.id and author = 'admin';
  if not found then raise exception 'Không tìm thấy khung giờ đề xuất'; end if;
  return json_build_object('ok', true);
end $$;

-- Kéo đổi giờ: chỉ người tạo khung; câu trả lời cũ bị xoá vì giờ đã khác.
create or replace function update_slot(p_id text, p_sid bigint, p_start bigint, p_end bigint, p_token text default null, p_pid text default null)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  ev events := lock_event(p_id);
  v_role text := role_of(ev, p_token, p_pid);
  s slots;
begin
  if ev.finalized_slot_id is not null then raise exception 'Đã chốt giờ, hãy huỷ chốt để sửa'; end if;
  select * into s from slots where id = p_sid and event_id = ev.id;
  if not found then raise exception 'Không tìm thấy khung giờ'; end if;
  if not (s.author = v_role or s.author = case v_role when 'admin' then 'busy' when 'guest' then 'gbusy' end) then raise exception 'Chỉ người tạo khung giờ mới sửa được'; end if;
  perform check_range(ev.id, s.author, p_start, p_end, s.id);
  update slots set start_ms = p_start, end_ms = p_end, accepted = false, declined = false, comment = null where id = s.id;
  return json_build_object('ok', true);
end $$;

create or replace function delete_slot(p_id text, p_sid bigint, p_token text default null, p_pid text default null)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  ev events := lock_event(p_id);
  v_role text := role_of(ev, p_token, p_pid);
  s slots;
begin
  if ev.finalized_slot_id is not null then raise exception 'Đã chốt giờ, hãy huỷ chốt để sửa'; end if;
  select * into s from slots where id = p_sid and event_id = ev.id;
  if not found then raise exception 'Không tìm thấy khung giờ'; end if;
  if not (s.author = v_role or s.author = case v_role when 'admin' then 'busy' when 'guest' then 'gbusy' end) then raise exception 'Chỉ người tạo khung giờ mới xoá được'; end if;
  delete from slots where id = s.id;
  return json_build_object('ok', true);
end $$;

create or replace function respond_slot(p_id text, p_sid bigint, p_status text, p_token text default null, p_pid text default null)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  ev events := lock_event(p_id);
  v_role text := role_of(ev, p_token, p_pid);
begin
  if v_role <> 'guest' then raise exception 'Chỉ người được mời mới đồng ý khung giờ'; end if;
  if ev.finalized_slot_id is not null then raise exception 'Đã chốt giờ'; end if;
  if p_status is null or p_status not in ('accepted', 'declined', 'pending') then raise exception 'Trạng thái không hợp lệ'; end if;
  update slots set accepted = (p_status = 'accepted'), declined = (p_status = 'declined')
  where id = p_sid and event_id = ev.id and author = 'admin';
  if not found then raise exception 'Không tìm thấy khung giờ'; end if;
  return json_build_object('ok', true);
end $$;

-- Lời nhắn: chỉ người được mời, sau khi đã đồng ý hoặc từ chối. Gửi chuỗi rỗng để xoá.
create or replace function comment_slot(p_id text, p_sid bigint, p_comment text, p_token text default null, p_pid text default null)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  ev events := lock_event(p_id);
  v_role text := role_of(ev, p_token, p_pid);
begin
  if v_role <> 'guest' then raise exception 'Chỉ người được mời mới gửi lời nhắn'; end if;
  if length(p_comment) > 500 then raise exception 'Lời nhắn tối đa 500 ký tự'; end if;
  update slots set comment = nullif(trim(coalesce(p_comment, '')), '')
  where id = p_sid and event_id = ev.id and author = 'admin' and (accepted or declined);
  if not found then raise exception 'Hãy trả lời khung giờ này trước'; end if;
  return json_build_object('ok', true);
end $$;

-- Admin xoá mọi thứ phía người được mời (dùng sau khi test); khung giờ admin đề xuất được giữ lại.
create or replace function reset_guest(p_id text, p_token text) returns json
language plpgsql security definer set search_path = public, pg_temp as $$
declare ev events := lock_event(p_id);
begin
  if p_token is distinct from ev.organizer_token then raise exception 'Chỉ người tạo mới đặt lại được'; end if;
  update events set finalized_slot_id = null where id = ev.id;
  delete from slots where event_id = ev.id and author in ('guest', 'gbusy');
  update slots set accepted = false, declined = false, comment = null where event_id = ev.id;
  delete from guests where event_id = ev.id;
  delete from login_failures where kind = 'guest';
  return json_build_object('ok', true);
end $$;

create or replace function finalize_slot(p_id text, p_sid bigint, p_token text default null, p_pid text default null)
returns json language plpgsql security definer set search_path = public, pg_temp as $$
declare
  ev events := lock_event(p_id);
  v_role text := role_of(ev, p_token, p_pid);
  s slots;
begin
  if v_role <> 'admin' then raise exception 'Chỉ người tạo mới chốt được giờ'; end if;
  if p_sid is not null then
    select * into s from slots where id = p_sid and event_id = ev.id;
    if not found then raise exception 'Không tìm thấy khung giờ'; end if;
    if s.author in ('busy', 'gbusy') then raise exception 'Đây là giờ bận, không chốt được'; end if;
    if s.author = 'admin' and not s.accepted then raise exception 'Bạn ấy chưa đồng ý khung giờ này'; end if;
  end if;
  update events set finalized_slot_id = p_sid where id = ev.id;
  return json_build_object('ok', true);
end $$;

revoke execute on function lock_event(text), role_of(events, text, text),
  overlaps_work_hours(bigint, bigint), check_range(text, text, bigint, bigint, bigint), check_password(text)
  from public, anon, authenticated;

grant execute on function admin_login(text), create_event(text, text, text, text), current_event(), get_event(text),
  join_event(text, text, text), check_guest(text, text), add_slot(text, bigint, bigint, text, text), add_busy(text, bigint, bigint, text, text), set_slot_details(text, bigint, text, text, text, text),
  update_slot(text, bigint, bigint, bigint, text, text), delete_slot(text, bigint, text, text),
  respond_slot(text, bigint, text, text, text), finalize_slot(text, bigint, text, text),
  comment_slot(text, bigint, text, text, text), reset_guest(text, text)
  to anon, authenticated;

notify pgrst, 'reload schema';

select value as mat_khau_quan_tri from app_config where key = 'admin_key';
