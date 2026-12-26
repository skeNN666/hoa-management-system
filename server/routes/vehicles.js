/*
 * 10. Машин бүртгэл · зочны түр эрх · харуулын шалгалт
 *   GET    /api/vehicles?q=&status=        оршин суугч — өөрийн айлын машин + зочны эрх · админ — бүгд
 *   POST   /api/vehicles                   { plate, make, color } оршин суугч (хүлээгдэнэ) ·
 *                                          админ { unit: '5-34', plate, … } (шууд батлагдана)
 *   PATCH  /api/vehicles/:id               (админ) { status: 'active'|'rejected', note }
 *   DELETE /api/vehicles/:id               өөрийн айлын оршин суугч эсвэл админ
 *   POST   /api/guest-passes               (оршин суугч) { plate, guest, hours: 1–72 }
 *   DELETE /api/guest-passes/:id           өөрийн айлын оршин суугч эсвэл админ
 *   GET    /api/gate/check?plate=          (админ, «Харуул» ангиллын ажилтан) → оршин суугч | зочин | хүлээгдэж буй | бүртгэлгүй
 *   GET    /api/gate/log                   (админ, харуул) сүүлийн шалгалтууд
 */
const db = require('../db');
const C = require('../lib/core');
const { notify } = require('../lib/notify');
const { bad, conflict, notFound, forbid, clean, int, unitKey } = require('../lib/util');

const MAX_CARS = 3; // айлд
const MAX_GUESTS = 5; // айлд нэг зэрэг идэвхтэй зочны эрх

/** '1234 уба' → '1234УБА' (зай, зураас авна, том үсэг). Буруу бол null. */
function normPlate(s) {
  const p = String(s || '')
    .toUpperCase()
    .replace(/[\s\-–.]/g, '');
  return /^[0-9A-ZА-ЯЁӨҮ]{4,10}$/.test(p) ? p : null;
}
/** '1234УБА' → '1234 УБА' (харуулах) */
const showPlate = (p) => String(p || '').replace(/^(\d{4})([А-ЯЁӨҮA-Z]{2,3})$/, '$1 $2');

const STATUS = ['pending', 'active', 'rejected'];

/** Харуул эсэх: админ, эсвэл «Харуул» ангилалтай ажилтан */
const isGuard = (me) =>
  me.role === 'admin' || (me.role === 'staff' && (me.cats || []).includes('Харуул'));

/** units.plate (хуучин, нэг машины талбар — Орон сууц хуудсанд харагддаг)-ийг батлагдсан машинтай тааруулна */
async function syncUnitPlate(q, unitId) {
  const { rows } = await q(
    "select plate from vehicles where unit_id = $1 and status = 'active' order by id limit 1",
    [unitId],
  );
  await q('update units set plate = $2 where id = $1', [unitId, rows[0] ? showPlate(rows[0].plate) : '']);
}

const slotOf = async (q, unitId) =>
  (
    await q('select slot_id from slot_rentals where unit_id = $1 and end_at is null limit 1', [
      unitId,
    ])
  ).rows[0]?.slot_id || null;

const outCar = (v) => ({
  id: v.id,
  plate: showPlate(v.plate),
  make: v.make,
  color: v.color,
  status: v.status,
  note: v.note,
  b: v.b,
  n: v.n,
  unit_id: v.unit_id,
  slot: v.slot_id || null,
  created_at: v.created_at,
  decided_by: v.decided_by || '',
});
const outPass = (g) => ({
  id: g.id,
  plate: showPlate(g.plate),
  guest: g.guest,
  valid_from: g.valid_from,
  valid_to: g.valid_to,
  b: g.b,
  n: g.n,
});

async function residentUnit(q, me) {
  if (!me.unit_id) throw bad('Таны бүртгэл айлтай холбогдоогүй байна');
  const u = (await q('select * from units where id = $1 and cx_id = $2', [me.unit_id, me.cx_id]))
    .rows[0];
  if (!u) throw bad('Айл олдсонгүй');
  return u;
}

/** Дугаараар шалгах → { plate, result, unit, … } */
async function check(q, cx, plate) {
  const v = (
    await q(
      `select v.*, u.b, u.n from vehicles v join units u on u.id = v.unit_id
       where v.cx_id = $1 and v.plate = $2 and v.status <> 'rejected'`,
      [cx, plate],
    )
  ).rows[0];
  if (v && v.status === 'active')
    return {
      result: 'resident',
      unit_id: v.unit_id,
      unit: C.unitLabel(v.b, v.n),
      make: v.make,
      color: v.color,
      slot: await slotOf(q, v.unit_id),
    };
  const g = (
    await q(
      `select g.*, u.b, u.n from guest_passes g join units u on u.id = g.unit_id
       where g.cx_id = $1 and g.plate = $2 and g.cancelled_at is null
         and g.valid_from <= now() and g.valid_to > now() order by g.valid_to desc limit 1`,
      [cx, plate],
    )
  ).rows[0];
  if (g)
    return {
      result: 'guest',
      unit_id: g.unit_id,
      unit: C.unitLabel(g.b, g.n),
      guest: g.guest,
      valid_to: g.valid_to,
    };
  if (v)
    return {
      result: 'pending',
      unit_id: v.unit_id,
      unit: C.unitLabel(v.b, v.n),
      make: v.make,
      color: v.color,
    };
  return { result: 'unknown', unit_id: null };
}

module.exports = (on) => {
  /* ---------- жагсаалт ---------- */
  on('GET', '/api/vehicles', async (c) => {
    const me = await c.need('admin', 'resident');
    const q = db.query;
    const p = [me.cx_id];
    let w = 'v.cx_id = $1';
    if (me.role === 'resident') w += ' and v.unit_id = $' + p.push(me.unit_id || 0);
    if (STATUS.includes(c.query.status)) w += ' and v.status = $' + p.push(c.query.status);
    const term = normPlate(c.query.q) || clean(c.query.q, 20).toUpperCase().replace(/\s/g, '');
    if (term) {
      const k = unitKey(c.query.q);
      if (k) w += ' and u.b = $' + p.push(k.b) + ' and u.n = $' + p.push(k.n);
      else w += ' and v.plate like $' + p.push('%' + term.replace(/[%_]/g, '') + '%');
    }
    const cars = await q(
      `select v.*, u.b, u.n, r.slot_id from vehicles v join units u on u.id = v.unit_id
       left join slot_rentals r on r.unit_id = v.unit_id and r.end_at is null
       where ${w} order by case v.status when 'pending' then 0 when 'active' then 1 else 2 end, u.b, u.n, v.id
       limit 500`,
      p,
    );
    const gp = [me.cx_id];
    const passes = await q(
      `select g.*, u.b, u.n from guest_passes g join units u on u.id = g.unit_id
       where g.cx_id = $1 ${me.role === 'resident' ? 'and g.unit_id = $' + gp.push(me.unit_id || 0) : ''}
         and g.cancelled_at is null and g.valid_to > now() order by g.valid_to limit 200`,
      gp,
    );
    const pending = (
      await q("select count(*) as n from vehicles where cx_id = $1 and status = 'pending'", [
        me.cx_id,
      ])
    ).rows[0].n;
    return {
      items: cars.rows.map(outCar),
      passes: passes.rows.map(outPass),
      pending: me.role === 'admin' ? pending : undefined,
      max: { cars: MAX_CARS, guests: MAX_GUESTS },
    };
  });

  /* ---------- машин нэмэх ---------- */
  on('POST', '/api/vehicles', async (c) => {
    const me = await c.need('admin', 'resident');
    const x = await c.json();
    const plate = normPlate(x.plate);
    if (!plate) throw bad('Улсын дугаараа зөв бичнэ үү · жишээ нь 1234 УБА');
    const make = clean(x.make, 40);
    const color = clean(x.color, 20);
    return db.tx(async (q) => {
      let unit;
      if (me.role === 'resident') unit = await residentUnit(q, me);
      else {
        const k = unitKey(x.unit);
        if (!k) throw bad('Тоотоо бичнэ үү · жишээ нь 5-34');
        unit = await C.unitByBN(q, me.cx_id, k.b, k.n);
        if (!unit) throw bad('Ийм айл бүртгэлгүй байна');
      }
      const ex = (
        await q('select * from vehicles where cx_id = $1 and plate = $2', [me.cx_id, plate])
      ).rows[0];
      if (ex && ex.status !== 'rejected')
        throw conflict(
          showPlate(plate) +
            (ex.unit_id === unit.id ? ' аль хэдийн бүртгэлтэй' : ' өөр айлд бүртгэлтэй байна · СӨХ-д хандана уу'),
        );
      const n = (
        await q("select count(*) as n from vehicles where unit_id = $1 and status <> 'rejected'", [
          unit.id,
        ])
      ).rows[0].n;
      if (n >= MAX_CARS) throw bad('Нэг айл ' + MAX_CARS + ' хүртэл машин бүртгүүлнэ');
      const status = me.role === 'admin' ? 'active' : 'pending';
      const decided = me.role === 'admin' ? me.name : null;
      let row;
      if (ex)
        row = (
          await q(
            `update vehicles set unit_id = $2, make = $3, color = $4, status = $5, note = '', created_by = $6,
               created_at = now(), decided_by = $7, decided_at = case when $7 is null then null else now() end
             where id = $1 returning *`,
            [ex.id, unit.id, make, color, status, me.login, decided],
          )
        ).rows[0];
      else
        row = (
          await q(
            `insert into vehicles (cx_id, unit_id, plate, make, color, status, created_by, decided_by, decided_at)
             values ($1, $2, $3, $4, $5, $6, $7, $8, case when $8 is null then null else now() end) returning *`,
            [me.cx_id, unit.id, plate, make, color, status, me.login, decided],
          )
        ).rows[0];
      if (status === 'active') await syncUnitPlate(q, unit.id);
      else
        await notify(
          q,
          me.cx_id,
          { role: 'admin' },
          {
            kind: 'acc',
            title: 'Машин бүртгүүлэх хүсэлт',
            body: showPlate(plate) + ' · ' + C.unitLabel(unit.b, unit.n),
            link: 'vehicles',
          },
        );
      await C.audit(q, c, 'vehicle.create', 'vehicle', row.id, { plate, status });
      await C.touch(q, me.cx_id);
      return {
        ...outCar({ ...row, b: unit.b, n: unit.n }),
        msg:
          status === 'active'
            ? showPlate(plate) + ' бүртгэгдлээ'
            : showPlate(plate) + ' илгээгдлээ · СӨХ баталгаажуулмагц мэдэгдэнэ',
      };
    });
  });

  /* ---------- батлах / татгалзах ---------- */
  on('PATCH', '/api/vehicles/:id', async (c) => {
    const me = await c.need('admin');
    const x = await c.json();
    if (!['active', 'rejected'].includes(x.status)) throw bad('Буруу төлөв');
    return db.tx(async (q) => {
      const v = (
        await q(
          'select v.*, u.b, u.n from vehicles v join units u on u.id = v.unit_id where v.id = $1 and v.cx_id = $2',
          [int(c.params.id, 1) || 0, me.cx_id],
        )
      ).rows[0];
      if (!v) throw notFound('Машин олдсонгүй');
      const note = clean(x.note, 200);
      const { rows } = await q(
        'update vehicles set status = $2, note = $3, decided_by = $4, decided_at = now() where id = $1 returning *',
        [v.id, x.status, note, me.name],
      );
      await syncUnitPlate(q, v.unit_id);
      await notify(
        q,
        me.cx_id,
        { unit: v.unit_id },
        x.status === 'active'
          ? { kind: 'ok', title: 'Машин бүртгэгдлээ', body: showPlate(v.plate), link: 'cars' }
          : {
              kind: 'warn',
              title: 'Машины бүртгэл татгалзагдлаа',
              body: showPlate(v.plate) + (note ? ' · ' + note : ''),
              link: 'cars',
            },
      );
      await C.audit(q, c, 'vehicle.' + (x.status === 'active' ? 'approve' : 'reject'), 'vehicle', v.id, {
        plate: v.plate,
      });
      await C.touch(q, me.cx_id);
      return { ...outCar({ ...rows[0], b: v.b, n: v.n }), ok: true };
    });
  });

  on('DELETE', '/api/vehicles/:id', async (c) => {
    const me = await c.need('admin', 'resident');
    return db.tx(async (q) => {
      const v = (
        await q('select * from vehicles where id = $1 and cx_id = $2', [
          int(c.params.id, 1) || 0,
          me.cx_id,
        ])
      ).rows[0];
      if (!v || (me.role === 'resident' && v.unit_id !== me.unit_id))
        throw notFound('Машин олдсонгүй');
      await q('delete from vehicles where id = $1', [v.id]);
      await syncUnitPlate(q, v.unit_id);
      await C.audit(q, c, 'vehicle.delete', 'vehicle', v.id, { plate: v.plate });
      await C.touch(q, me.cx_id);
      return { ok: true, msg: showPlate(v.plate) + ' хасагдлаа' };
    });
  });

  /* ---------- зочны түр эрх ---------- */
  on('POST', '/api/guest-passes', async (c) => {
    const me = await c.need('resident');
    const x = await c.json();
    const plate = normPlate(x.plate);
    if (!plate) throw bad('Зочны машины дугаарыг зөв бичнэ үү · жишээ нь 5678 УНА');
    const hours = int(x.hours, 1, 72) || 24;
    return db.tx(async (q) => {
      const unit = await residentUnit(q, me);
      const n = (
        await q(
          'select count(*) as n from guest_passes where unit_id = $1 and cancelled_at is null and valid_to > now()',
          [unit.id],
        )
      ).rows[0].n;
      if (n >= MAX_GUESTS) throw bad('Нэг зэрэг ' + MAX_GUESTS + ' хүртэл зочны эрх өгнө');
      const { rows } = await q(
        `insert into guest_passes (cx_id, unit_id, plate, guest, valid_to, created_by)
         values ($1, $2, $3, $4, now('+' || $5 || ' hours'), $6) returning *`,
        [me.cx_id, unit.id, plate, clean(x.guest, 60), hours, me.login],
      );
      await C.audit(q, c, 'guest.create', 'guest_pass', rows[0].id, { plate, hours });
      await C.touch(q, me.cx_id);
      return {
        ...outPass({ ...rows[0], b: unit.b, n: unit.n }),
        msg: showPlate(plate) + ' · ' + hours + ' цагийн эрх өгөгдлөө',
      };
    });
  });

  on('DELETE', '/api/guest-passes/:id', async (c) => {
    const me = await c.need('admin', 'resident');
    return db.tx(async (q) => {
      const g = (
        await q('select * from guest_passes where id = $1 and cx_id = $2 and cancelled_at is null', [
          int(c.params.id, 1) || 0,
          me.cx_id,
        ])
      ).rows[0];
      if (!g || (me.role === 'resident' && g.unit_id !== me.unit_id))
        throw notFound('Зочны эрх олдсонгүй');
      await q('update guest_passes set cancelled_at = now() where id = $1', [g.id]);
      await C.touch(q, me.cx_id);
      return { ok: true, msg: showPlate(g.plate) + ' · эрх цуцлагдлаа' };
    });
  });

  /* ---------- харуул: дугаараар шалгах ---------- */
  on('GET', '/api/gate/check', async (c) => {
    const me = await c.need('admin', 'staff');
    if (!isGuard(me)) throw forbid('Зөвхөн харуул, админ шалгана');
    const plate = normPlate(c.query.plate);
    if (!plate) throw bad('Дугаараа зөв бичнэ үү · жишээ нь 1234 УБА');
    return db.tx(async (q) => {
      const r = await check(q, me.cx_id, plate);
      await q(
        'insert into gate_checks (cx_id, plate, result, unit_id, by_id, by_name) values ($1, $2, $3, $4, $5, $6)',
        [me.cx_id, plate, r.result, r.unit_id, me.id, me.name],
      );
      return { plate: showPlate(plate), ...r };
    });
  });

  on('GET', '/api/gate/log', async (c) => {
    const me = await c.need('admin', 'staff');
    if (!isGuard(me)) throw forbid('Зөвхөн харуул, админ');
    const { rows } = await db.query(
      `select g.*, u.b, u.n from gate_checks g left join units u on u.id = g.unit_id
       where g.cx_id = $1 order by g.id desc limit 30`,
      [me.cx_id],
    );
    return {
      items: rows.map((g) => ({
        id: g.id,
        plate: showPlate(g.plate),
        result: g.result,
        unit: g.b ? C.unitLabel(g.b, g.n) : '',
        by: g.by_name,
        at: g.at,
      })),
    };
  });
};

module.exports.normPlate = normPlate;
module.exports.showPlate = showPlate;
