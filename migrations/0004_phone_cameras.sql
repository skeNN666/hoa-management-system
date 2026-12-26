-- Утасны камер: админ QR / холбоосоор утсаа холбоход утасны камер WebRTC-ээр шууд дамжуулна.
--   cameras.kind += 'phone'; pair_token — утасны нууц түлхүүр; seen_at — утас сүүлд холбогдсон цаг
--   camera_rtc — WebRTC signaling (админы offer ↔ утасны answer), богино хугацаанд л хадгална
-- SQLite check constraint-ийг өөрчилж болохгүй тул хүснэгтийг дахин үүсгэнэ.
pragma defer_foreign_keys = on;

create table cameras_new (
  id integer primary key autoincrement,
  cx_id text not null references complexes(id) on delete cascade,
  name text not null,
  location text not null default '',
  kind text not null default 'mjpeg' check (kind in ('mjpeg', 'image', 'video', 'hls', 'embed', 'phone')),
  stream_url text not null default '',
  image_url text not null default '',
  image_file_id text references files(id) on delete set null,
  enabled integer not null default 1,
  status text not null default 'unknown' check (status in ('online', 'offline', 'unknown')),
  status_note text not null default '',
  checked_at text,
  last_ok_at text,
  sort integer not null default 0,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  pair_token text,
  seen_at text
);
insert into cameras_new (id, cx_id, name, location, kind, stream_url, image_url, image_file_id, enabled,
  status, status_note, checked_at, last_ok_at, sort, created_at, updated_at)
  select id, cx_id, name, location, kind, stream_url, image_url, image_file_id, enabled,
    status, status_note, checked_at, last_ok_at, sort, created_at, updated_at from cameras;
drop table cameras;
alter table cameras_new rename to cameras;
create index cameras_cx on cameras (cx_id, location, sort, id);
create unique index cameras_pair on cameras (pair_token) where pair_token is not null;

create table camera_rtc (
  id text primary key,
  cam_id integer not null references cameras(id) on delete cascade,
  offer text not null,
  answer text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  answered_at text
);
create index camera_rtc_cam on camera_rtc (cam_id, created_at);
