-- Migration number: 0005 	 Өөрчлөлтийн бүртгэл (delta sync)
--
-- C.touch() бүр ver-ийг нэмэхдээ энд «юу өөрчлөгдсөн, хэнд хамаатай»-г бичнэ. /api/sync нь
-- client-ийн ver-ээс хойшхи мөрүүдээс тухайн хэрэглэгчид хамаатай хэсгүүдийг (reqs, pay …) л
-- буцаана → client бүтэн /api/boot биш зөвхөн тэр хэсгийг татна, хамааралгүй бол юу ч татахгүй.
-- scope: JSON [{ p: [хэсгүүд], r: [үүрэг], u: [айл], c: [ангилал], a: [данс] }] · null = бүгдэд, бүгд.
-- 2 хоногоос хуучин мөрийг өдөр бүрийн cron устгана (тэрнээс хойш орж ирээгүй client бүтнээр татна).
create table changes (
  cx_id text not null,
  ver integer not null,
  scope text,
  at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (cx_id, ver)
);
