-- Ус · дулаан · цахилгааны тоолуурын заалт (айл бүр, сар бүр).
-- value — тухайн сарын хамгийн сүүлийн (хуримтлагдсан) заалт. Сарын хэрэглээ = энэ сарын заалт − өмнөх заалт.
--   part: cold (хүйтэн ус, м³) · hot (халуун ус, м³) · gcal (дулаан, Гкал) · kwh (цахилгаан, кВт·ц)
--   source: manual (админ/ажилтан) · resident (оршин суугч өөрөө) · device (ухаалаг тоолуур) · import (CSV)
create table meter_readings (
  id serial primary key,
  cx_id text not null references complexes(id) on delete cascade,
  unit_id integer not null references units(id) on delete cascade,
  part text not null check (part in ('cold', 'hot', 'gcal', 'kwh')),
  month text not null,
  value numeric(14, 3) not null check (value >= 0),
  source text not null default 'manual' check (source in ('manual', 'resident', 'device', 'import')),
  by_id text,
  by_name text not null default '',
  read_at timestamptz not null default now(),
  unique (unit_id, part, month)
);
create index meter_readings_cx on meter_readings (cx_id, month);

-- ухаалаг тоолуур (ref = 'b-n') IoT төхөөрөмжийн төрөлд нэмэгдэнэ
alter table devices drop constraint devices_kind_check;
alter table devices add constraint devices_kind_check check (kind in ('leak', 'valve', 'slot', 'light', 'meter'));
