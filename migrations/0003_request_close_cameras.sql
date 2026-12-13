-- Migration number: 0003 	 Хүсэлт хаах (архив) + хотхоны камер
--
-- 1) Хүсэлт хаах: requests.status (0–4) хэвээр, хаагдсан эсэхийг тусдаа баганаар хадгална
--    (SQLite-д check constraint өөрчлөхөд хүснэгтийг дахин үүсгэх шаардлагатай тул).
--    close_kind: 'completed' — дууссан гэж баталгаажуулж хаасан · 'cancelled' — цуцалсан
alter table requests add column closed_at text;
alter table requests add column closed_by_id text;
alter table requests add column closed_by_name text not null default '';
alter table requests add column close_note text not null default '';
alter table requests add column close_kind text;
create index requests_closed on requests (cx_id, closed_at desc);

-- 2) Хотхоны камер (зөвхөн админ удирдана)
--    kind: mjpeg | image (snapshot, давтан шинэчилнэ) | video (mp4/webm) | hls (.m3u8) | embed (iframe)
--    status: online | offline | unknown — server-ийн шалгалтын (probe) сүүлийн үр дүн
create table cameras (
  id integer primary key autoincrement,
  cx_id text not null references complexes(id) on delete cascade,
  name text not null,
  location text not null default '',
  kind text not null default 'mjpeg' check (kind in ('mjpeg', 'image', 'video', 'hls', 'embed')),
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
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index cameras_cx on cameras (cx_id, location, sort, id);
