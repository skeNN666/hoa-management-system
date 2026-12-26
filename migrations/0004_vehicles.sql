-- Migration number: 0004 	 Машин бүртгэл · зочны түр эрх · харуулын шалгалт
--
-- plate: хэвийн болгосон улсын дугаар (зай, зураасгүй, том үсэг) — '1234УБА'. Харуулахдаа '1234 УБА'.
-- vehicles.status: pending — оршин суугч бүртгүүлсэн, админ батлаагүй · active · rejected
-- Нэг хотхонд нэг дугаар нэг л удаа (татгалзсан бүртгэлийг дахин илгээхэд шинэчилнэ).
create table vehicles (
  id integer primary key autoincrement,
  cx_id text not null references complexes(id) on delete cascade,
  unit_id integer not null references units(id) on delete cascade,
  plate text not null,
  make text not null default '',
  color text not null default '',
  status text not null default 'pending' check (status in ('pending', 'active', 'rejected')),
  note text not null default '',
  created_by text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  decided_by text,
  decided_at text,
  unique (cx_id, plate)
);
create index vehicles_unit on vehicles (unit_id);
create index vehicles_status on vehicles (cx_id, status);

-- Зочны машины түр эрх (оршин суугч өгнө, 1–72 цаг)
create table guest_passes (
  id integer primary key autoincrement,
  cx_id text not null references complexes(id) on delete cascade,
  unit_id integer not null references units(id) on delete cascade,
  plate text not null,
  guest text not null default '',
  valid_from text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  valid_to text not null,
  cancelled_at text,
  created_by text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index guest_passes_plate on guest_passes (cx_id, plate, valid_to);
create index guest_passes_unit on guest_passes (unit_id, valid_to);

-- Харуулын шалгалтын түүх (хаалган дээр дугаар оруулсан бүр)
-- result: resident | guest | pending | unknown
create table gate_checks (
  id integer primary key autoincrement,
  cx_id text not null references complexes(id) on delete cascade,
  plate text not null,
  result text not null check (result in ('resident', 'guest', 'pending', 'unknown')),
  unit_id integer references units(id) on delete set null,
  by_id text,
  by_name text not null default '',
  at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index gate_checks_at on gate_checks (cx_id, at desc);
