-- СӨХ Platform — үндсэн схем (Cloudflare D1 / SQLite). Бүх хүснэгт cx_id (хотхон)-оор тусгаарлагдана.
-- Neon Postgres-ийн 001_init + 002_files_r2 + 003_meters-ийг нэгтгэсэн.
--   • Цаг (…_at): ISO-8601 UTC текст  'YYYY-MM-DDTHH:MM:SS.sssZ'  (текстээр харьцуулахад зөв эрэмбэлэгдэнэ)
--   • Огноо (YYYY-MM-DD), сар (YYYY-MM): Улаанбаатарын цагаар текст
--   • JSON (layout, settings, items, cats …): JSON текст — server/db.js уншихдаа задлана
--   • boolean: 0 / 1 — server/db.js true/false болгоно
-- Ажиллуулах: npm run d1:migrate (Cloudflare) · локал Node-д server/db.js автоматаар.

create table complexes (
  id text primary key,
  name text not null,
  sokh text not null default '',
  district text not null default '',
  color text not null default '#0A72B8',
  layout text,                                   -- засварласан map (null → кодонд байгаа анхных)
  settings text not null default '{}',           -- нэхэмжлэл, SLA, сан, ус алдалт, зогсоол
  ver integer not null default 0,                -- өөрчлөлт бүрт +1 (client sync)
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

create table units (
  id integer primary key autoincrement,
  cx_id text not null references complexes(id) on delete cascade,
  b integer not null,
  n integer not null,
  floor integer not null default 1,
  owner text not null default '',
  tenant text not null default '',
  phone text not null default '',
  plate text not null default '',
  fee integer not null default 0 check (fee >= 0),
  active integer not null default 1,
  unique (cx_id, b, n)
);

create table accounts (
  id text primary key,
  cx_id text not null references complexes(id) on delete cascade,
  role text not null check (role in ('admin', 'staff', 'resident')),
  login text not null,
  login_key text not null,
  name text not null,
  phone text not null default '',
  pw text not null,
  status text not null default 'active' check (status in ('pending', 'active', 'rejected', 'disabled')),
  unit_id integer references units(id) on delete set null,
  b integer,
  u integer,
  fam integer,
  pos text not null default '',
  cats text not null default '[]',               -- JSON массив
  note text not null default '',
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  created_by text not null default '',
  decided_at text,
  decided_by text not null default '',
  unique (cx_id, role, login_key)
);
create index accounts_cx on accounts (cx_id, role, status);
create index accounts_unit on accounts (unit_id);

create table sessions (
  token_hash text primary key,
  account_id text not null references accounts(id) on delete cascade,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at text not null,
  ip text not null default '',
  ua text not null default ''
);
create index sessions_acc on sessions (account_id);

create table rate_limits (
  key text primary key,
  n integer not null,
  reset_at text not null
);

create table otps (
  id integer primary key autoincrement,
  account_id text not null references accounts(id) on delete cascade,
  code_hash text not null,
  expires_at text not null,
  tries integer not null default 0,
  used integer not null default 0,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index otps_acc on otps (account_id, id desc);

create table counters (
  cx_id text not null,
  name text not null,
  n integer not null,
  primary key (cx_id, name)
);

-- Зураг R2-д (r2_key); data (blob) нь зөвхөн R2 binding-гүй локал Node-д
create table files (
  id text primary key,
  cx_id text not null references complexes(id) on delete cascade,
  mime text not null,
  size integer not null,
  data blob,
  r2_key text,
  public integer not null default 0,
  created_by text not null default '',
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  constraint files_has_body check (data is not null or r2_key is not null)
);

/* ---------- төлбөр ---------- */
create table invoices (
  id integer primary key autoincrement,
  cx_id text not null references complexes(id) on delete cascade,
  unit_id integer not null references units(id) on delete cascade,
  code text not null,
  month text not null,
  amount integer not null check (amount >= 0),
  paid integer not null default 0,
  items text not null default '[]',
  due_date text not null,
  status text not null default 'unpaid' check (status in ('unpaid', 'paid', 'void')),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  paid_at text,
  unique (unit_id, month)
);
create index invoices_cx on invoices (cx_id, month);
create index invoices_open on invoices (cx_id, status);

create table payments (
  id integer primary key autoincrement,
  cx_id text not null references complexes(id) on delete cascade,
  unit_id integer references units(id) on delete set null,
  amount integer not null check (amount > 0),
  channel text not null,
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'cancelled')),
  provider text not null default '',
  provider_ref text,
  provider_data text not null default '{}',
  payer text not null default '',
  ebarimt text,
  month text,
  created_by text not null default '',
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  paid_at text
);
create index payments_cx on payments (cx_id, status, paid_at desc);
create index payments_unit on payments (unit_id, created_at desc);
create unique index payments_ref on payments (provider, provider_ref) where provider_ref is not null;

create table reminders (
  id integer primary key autoincrement,
  cx_id text not null references complexes(id) on delete cascade,
  unit_id integer not null references units(id) on delete cascade,
  kind text not null check (kind in ('manual', 'before', 'after')),
  month text not null,
  channel text not null default 'sms',
  created_by text not null default '',
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create unique index reminders_auto on reminders (unit_id, kind, month) where kind <> 'manual';

/* ---------- засварын хүсэлт ---------- */
create table requests (
  id integer primary key autoincrement,
  cx_id text not null references complexes(id) on delete cascade,
  code text not null,
  unit_id integer references units(id) on delete set null,
  b integer,
  n integer,
  title text not null,
  cat text not null,
  priority text not null default 'MED' check (priority in ('LOW', 'MED', 'HIGH')),
  descr text not null default '',
  status integer not null default 0 check (status between 0 and 4),
  assignee_id text references accounts(id) on delete set null,
  assignee_name text not null default '',
  source text not null default 'resident',
  ref text not null default '',                  -- 'light:L07', 'leak:12'
  created_by text references accounts(id) on delete set null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  status_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  resolved_at text,
  sla_alerted integer not null default 0,
  unique (cx_id, code)
);
create index requests_cx on requests (cx_id, status, created_at desc);
create index requests_asg on requests (assignee_id, status);

create table request_events (
  id integer primary key autoincrement,
  request_id integer not null references requests(id) on delete cascade,
  status integer not null,
  note text not null default '',
  by_id text,
  by_name text not null default '',
  at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index request_events_req on request_events (request_id, id);

create table request_photos (
  id integer primary key autoincrement,
  request_id integer not null references requests(id) on delete cascade,
  file_id text not null references files(id) on delete cascade,
  kind text not null check (kind in ('before', 'after')),
  by_id text,
  at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index request_photos_req on request_photos (request_id);

/* ---------- IoT: ус алдалт, гэрэл, зогсоол, тоолуур ---------- */
create table devices (
  id text primary key,
  cx_id text not null references complexes(id) on delete cascade,
  kind text not null check (kind in ('leak', 'valve', 'slot', 'light', 'meter')),
  ref text not null default '',                  -- 'b-n' (айл), 'P07' (зогсоол), 'L03' (гэрэл)
  secret_hash text not null,
  battery integer,
  last_seen text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index devices_ref on devices (cx_id, kind, ref);

create table device_commands (
  id integer primary key autoincrement,
  cx_id text not null references complexes(id) on delete cascade,
  device_id text not null references devices(id) on delete cascade,
  cmd text not null,
  payload text not null default '{}',
  status text not null default 'queued' check (status in ('queued', 'sent', 'done', 'failed')),
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  sent_at text,
  done_at text
);
create index device_commands_dev on device_commands (device_id, status);

create table leaks (
  id integer primary key autoincrement,
  cx_id text not null references complexes(id) on delete cascade,
  code text not null,
  unit_id integer references units(id) on delete set null,
  b integer not null,
  n integer not null,
  room text not null default '',
  device_id text references devices(id) on delete set null,
  status text not null default 'active' check (status in ('active', 'closed', 'fixing', 'fixed')),
  detected_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  notified_at text,
  closed_at text,
  assigned_at text,
  fixed_at text,
  assignee_id text references accounts(id) on delete set null,
  assignee_name text not null default '',
  request_id integer references requests(id) on delete set null
);
create index leaks_cx on leaks (cx_id, status, detected_at desc);

create table lights (
  cx_id text not null references complexes(id) on delete cascade,
  id text not null,
  loc text not null default '',
  x real not null default 0,
  z real not null default 0,
  status text not null default 'on' check (status in ('on', 'off', 'fixing')),
  request_id integer references requests(id) on delete set null,
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (cx_id, id)
);

-- state: 0 сул · 1 эзэлсэн (оршин суугч) · 2 зочин · 3 захиалсан
create table slots (
  cx_id text not null references complexes(id) on delete cascade,
  id text not null,
  zone text not null check (zone in ('p', 'g')),
  state integer not null default 0 check (state between 0 and 3),
  plate text not null default '',
  sensor text not null default 'ok' check (sensor in ('ok', 'low', 'off')),
  battery integer,
  active integer not null default 1,
  updated_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (cx_id, id)
);

create table slot_rentals (
  id integer primary key autoincrement,
  cx_id text not null,
  slot_id text not null,
  unit_id integer not null references units(id) on delete cascade,
  fee integer not null default 0 check (fee >= 0),
  start_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  end_at text,
  created_by text not null default '',
  foreign key (cx_id, slot_id) references slots(cx_id, id) on delete cascade
);
create unique index slot_rentals_slot on slot_rentals (cx_id, slot_id) where end_at is null;
create unique index slot_rentals_unit on slot_rentals (unit_id) where end_at is null;

create table slot_reservations (
  id integer primary key autoincrement,
  cx_id text not null,
  slot_id text not null,
  account_id text not null references accounts(id) on delete cascade,
  plate text not null default '',
  status text not null check (status in ('held', 'parked', 'done', 'expired', 'cancelled')),
  expires_at text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  arrived_at text,
  left_at text,
  foreign key (cx_id, slot_id) references slots(cx_id, id) on delete cascade
);
create unique index slot_res_acc on slot_reservations (account_id) where status in ('held', 'parked');
create unique index slot_res_slot on slot_reservations (cx_id, slot_id) where status in ('held', 'parked');

create table park_queue (
  id integer primary key autoincrement,
  cx_id text not null references complexes(id) on delete cascade,
  account_id text not null references accounts(id) on delete cascade,
  status text not null check (status in ('waiting', 'offered', 'done', 'cancelled')),
  slot_id text,
  offer_expires_at text,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create unique index park_queue_acc on park_queue (account_id) where status in ('waiting', 'offered');

-- Ус · дулаан · цахилгааны тоолуурын заалт (айл бүр, сар бүр). value — сарын сүүлийн хуримтлагдсан заалт.
create table meter_readings (
  id integer primary key autoincrement,
  cx_id text not null references complexes(id) on delete cascade,
  unit_id integer not null references units(id) on delete cascade,
  part text not null check (part in ('cold', 'hot', 'gcal', 'kwh')),
  month text not null,
  value real not null check (value >= 0),
  source text not null default 'manual' check (source in ('manual', 'resident', 'device', 'import')),
  by_id text,
  by_name text not null default '',
  read_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  unique (unit_id, part, month)
);
create index meter_readings_cx on meter_readings (cx_id, month);

/* ---------- санхүү, ил тод тайлан ---------- */
create table ledger (
  id integer primary key autoincrement,
  cx_id text not null references complexes(id) on delete cascade,
  code text not null,
  month text not null,
  date text not null,
  cat text not null,
  title text not null,
  amount integer not null check (amount > 0),
  vendor text not null default '',
  obligation_id integer,
  created_by text not null default '',
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index ledger_cx on ledger (cx_id, month);

create table obligations (
  id integer primary key autoincrement,
  cx_id text not null references complexes(id) on delete cascade,
  cat text not null,
  title text not null,
  amount integer not null check (amount > 0),
  due_date text not null default '',
  paid_at text,
  created_by text not null default '',
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

create table works (
  id integer primary key autoincrement,
  cx_id text not null references complexes(id) on delete cascade,
  code text not null,
  month text not null,
  date text not null,
  cat text not null,
  title text not null,
  location text not null default '',
  by_name text not null default '',
  source text not null default 'staff',
  request_id integer references requests(id) on delete set null,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index works_cx on works (cx_id, month);

create table reports (
  cx_id text not null references complexes(id) on delete cascade,
  month text not null,
  summary text not null default '{}',
  published_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  published_by text not null default '',
  primary key (cx_id, month)
);

/* ---------- мэдэгдэл, SMS, audit ---------- */
create table notifications (
  id integer primary key autoincrement,
  cx_id text not null references complexes(id) on delete cascade,
  account_id text not null references accounts(id) on delete cascade,
  kind text not null default 'acc',
  title text not null,
  body text not null default '',
  link text not null default '',
  unread integer not null default 1,
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index notifications_acc on notifications (account_id, id desc);

create table outbox (
  id integer primary key autoincrement,
  cx_id text,
  channel text not null check (channel in ('sms', 'push')),
  to_addr text not null,
  body text not null,
  status text not null default 'queued' check (status in ('queued', 'sent', 'failed')),
  tries integer not null default 0,
  error text not null default '',
  created_at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  sent_at text
);
create index outbox_q on outbox (status, id);

create table audit_log (
  id integer primary key autoincrement,
  cx_id text,
  account_id text,
  action text not null,
  entity text not null default '',
  entity_id text not null default '',
  data text not null default '{}',
  ip text not null default '',
  at text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
create index audit_cx on audit_log (cx_id, id desc);
