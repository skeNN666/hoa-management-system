/*
 * СӨХ Platform — бүртгэлийн дүрэм (browser ба server/server.js хоёуланд ашиглана).
 * Зөвхөн жагсаалт дээр ажиллах цэвэр функцууд. Хаана хадгалах нь js/api.js, server-ийн ажил.
 *
 *   СӨХ (admin)  — өөрөө бүртгүүлнэ → шууд идэвхтэй
 *   Оршин суугч  — хүсэлт илгээнэ → 'pending' → админ батална
 *                  эсвэл админ өөрөө бүртгэнэ → шууд идэвхтэй
 *   Ажилтан      — зөвхөн админ үүсгэнэ (EMP-### дугаар автоматаар)
 *
 * Account: { id, role, cx, login, name, phone, pw, status, b, u, fam, pos, at, by, note, dAt }
 * Бүх функц { ok: true, acc, msg } эсвэл { ok: false, msg } буцаана.
 * Анхаар: hash нь demo түвшний. Бодит системд серверт bcrypt / scrypt ашиглана.
 */
(function (root) {
  const ROLES = ['admin', 'staff', 'resident'];

  /* ---------- жижиг туслахууд ---------- */
  const digits = (s) => String(s || '').replace(/\D/g, '');
  const clean = (s) => String(s || '').trim();
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const fail = (msg, extra) => Object.assign({ ok: false, msg }, extra);

  /** Нэвтрэх нэрийг харьцуулах хэлбэр: оршин суугч → утасны цифр, бусад → жижиг үсэг, зайгүй */
  const key = (role, login) =>
    role === 'resident' ? digits(login) : clean(login).toLowerCase().replace(/\s+/g, '');

  const find = (list, role, cx, login) =>
    list.find((a) => a.role === role && a.cx === cx && key(role, a.login) === key(role, login));

  /** Нууц үггүй хуулбар (жагсаалтад харуулах, серверээс буцаах) */
  const pub = (a) => {
    const o = Object.assign({}, a);
    delete o.pw;
    return o;
  };

  /** cyrb53 — давс + нууц үгийн hash. Өөрчилбөл хадгалсан бүх нууц үг ажиллахгүй болно. */
  function hash(pw, salt) {
    const str = String(salt) + ':' + String(pw);
    let h1 = 0xdeadbeef,
      h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }

  /* ---------- шалгалтууд: алдаа бол мессеж, зөв бол null ---------- */
  const rules = {
    name: (v) => (clean(v).length >= 2 ? null : 'Овог нэрээ бичнэ үү'),
    phone: (v) => (/^\d{8}$/.test(digits(v)) ? null : 'Утасны дугаар 8 оронтой байх ёстой'),
    pw: (v) => (String(v || '').length >= 6 ? null : 'Нууц үг дор хаяж 6 тэмдэгттэй байх ёстой'),
    pw2: (v, x) => (v === undefined || v === x.pw ? null : 'Нууц үг хоорондоо таарахгүй байна'),
    cx: (v) => (clean(v) ? null : 'Хотхоноо сонгоно уу'),
    b: (v) => (Number(v) > 0 ? null : 'Байраа сонгоно уу'),
    u: (v) => (Number(v) > 0 ? null : 'Тоотоо бичнэ үү'),
    pos: (v) => (clean(v) ? null : 'Албан тушаалаа бичнэ үү'),
    login: (v) =>
      /^[a-zA-Z0-9._-]{3,32}$/.test(clean(v))
        ? null
        : 'Нэвтрэх нэрэнд 3–32 латин үсэг, тоо ашиглана уу',
  };
  /** Жагсаасан талбаруудыг дарааллаар нь шалгаж, эхний алдааг буцаана */
  const firstError = (x, fields) => {
    for (const f of fields) {
      const e = rules[f](x[f], x);
      if (e) return e;
    }
    return null;
  };

  /** Шинэ бүртгэлийн нийтлэг хэсэг */
  const base = (role, cx, x) => ({
    id: uid(),
    role,
    cx: clean(cx),
    name: clean(x.name),
    phone: digits(x.phone),
    at: Date.now(),
  });
  const save = (list, acc, pw, msg) => {
    acc.pw = hash(pw, acc.id);
    list.push(acc);
    return { ok: true, acc, msg };
  };

  /* ---------- бүртгэл ---------- */

  /**
   * Оршин суугчийн хүсэлт эсвэл СӨХ-ийн бүртгэл.
   * x: { role, cx, name, phone, pw, pw2, login (admin), b, u, fam (resident) }
   */
  function register(list, x) {
    if (x.role === 'resident') return registerResident(list, x);
    if (x.role === 'admin') return registerAdmin(list, x);
    return fail('Ажилтны бүртгэлийг зөвхөн СӨХ-ийн админ үүсгэнэ');
  }

  function registerResident(list, x) {
    const err = firstError(x, ['name', 'cx', 'phone', 'pw', 'pw2', 'b', 'u']);
    if (err) return fail(err);
    const acc = base('resident', x.cx, x);

    const old = find(list, 'resident', acc.cx, acc.phone);
    if (old && old.status === 'pending')
      return fail('Энэ дугаараас хүсэлт ирсэн байна. СӨХ батлахыг хүлээнэ үү.');
    if (old && old.status !== 'rejected')
      return fail('Энэ дугаар бүртгэлтэй байна. Нэвтэрч орно уу.');
    if (old) list.splice(list.indexOf(old), 1); // татгалзсан хүсэлтийг шинээр солино

    Object.assign(acc, {
      login: acc.phone,
      b: Number(x.b),
      u: Number(x.u),
      fam: Math.max(1, Number(x.fam) || 1),
      status: 'pending',
    });
    return save(list, acc, x.pw, 'Хүсэлт илгээгдлээ. СӨХ баталсны дараа нэвтэрч болно.');
  }

  function registerAdmin(list, x) {
    const err = firstError(x, ['name', 'cx', 'phone', 'pw', 'pw2', 'login']);
    if (err) return fail(err);
    const acc = base('admin', x.cx, x);
    const login = clean(x.login);
    if (find(list, 'admin', acc.cx, login)) return fail('Энэ нэвтрэх нэрийг өөр хүн ашиглаж байна');
    Object.assign(acc, { login, status: 'active' });
    return save(list, acc, x.pw, 'СӨХ бүртгэгдлээ');
  }

  /** Админ оршин суугчийг өөрөө бүртгэнэ → шууд идэвхтэй */
  function createResident(list, cx, x, by) {
    const old = find(list, 'resident', cx, x.phone);
    if (old && old.status === 'pending')
      return fail('Энэ дугаараас хүсэлт ирсэн байна. «Хүсэлт» хэсэгт батална уу.');
    const r = registerResident(list, Object.assign({}, x, { cx, pw2: x.pw }));
    if (!r.ok) return r;
    Object.assign(r.acc, { status: 'active', by: by || '', dAt: Date.now() });
    return { ok: true, acc: r.acc, msg: 'Оршин суугч бүртгэгдлээ' };
  }

  /** Админ ажилтан үүсгэнэ → acc.login = EMP-### */
  function createStaff(list, cx, x, by) {
    const err = firstError(x, ['name', 'pos', 'phone', 'pw']);
    if (err) return fail(err);
    // demo ажилтнууд EMP-001…EMP-0xx-ийг ашигладаг тул 101-ээс эхэлнэ
    const used = list
      .filter((a) => a.role === 'staff' && a.cx === cx)
      .map((a) => Number(digits(a.login)) || 0);
    const n = Math.max(100, ...used) + 1;
    const acc = Object.assign(base('staff', cx, x), {
      cx,
      login: 'EMP-' + String(n).padStart(3, '0'),
      pos: clean(x.pos),
      status: 'active',
      by: by || '',
    });
    return save(list, acc, x.pw, acc.login + ' үүслээ');
  }

  /* ---------- батлах, нэвтрэх ---------- */

  const DECIDED = { active: 'Баталгаажлаа', rejected: 'Татгалзлаа', disabled: 'Идэвхгүй болголоо' };

  /** Хүсэлтийг батлах / татгалзах, бүртгэлийг идэвхгүй болгох. status: active | rejected | disabled */
  function decide(list, cx, id, status, note, by) {
    const a = list.find((x) => x.id === id && x.cx === cx);
    if (!a) return fail('Бүртгэл олдсонгүй');
    if (a.role === 'admin') return fail('СӨХ-ийн админы бүртгэлийг өөрчлөх боломжгүй');
    if (!DECIDED[status]) return fail('Буруу төлөв');
    Object.assign(a, { status, note: clean(note), by: by || '', dAt: Date.now() });
    return { ok: true, acc: a, msg: DECIDED[status] };
  }

  /** Нэвтрэх үед гарах мессеж (идэвхгүй төлөв бүрээр) */
  const BLOCKED = {
    pending: () => 'Таны хүсэлтийг СӨХ шалгаж байна. Баталсны дараа нэвтэрч болно.',
    rejected: (a) => 'Бүртгэлийн хүсэлт татгалзагдсан' + (a.note ? ': ' + a.note : '') + '.',
    disabled: () => 'Таны бүртгэл идэвхгүй байна. СӨХ-д хандана уу.',
  };

  /** Нэвтрэх шалгалт → { ok, acc } | { ok: false, msg, status } */
  function check(list, role, cx, login, pw) {
    if (!ROLES.includes(role)) return fail('Хэрэглэгчийн төрөл буруу байна');
    const a = find(list, role, cx, login);
    // нэр буруу уу, нууц үг буруу юу гэдгийг санаатайгаар ялгахгүй
    if (!a || a.pw !== hash(pw, a.id)) return fail('Нэвтрэх нэр эсвэл нууц үг буруу байна');
    if (BLOCKED[a.status]) return fail(BLOCKED[a.status](a), { status: a.status });
    return { ok: true, acc: a };
  }

  const Accounts = { register, createResident, createStaff, decide, check, pub, hash, key, digits };
  if (typeof module === 'object' && module.exports) module.exports = Accounts;
  else root.Accounts = Accounts;
})(typeof window !== 'undefined' ? window : this);
