# СӨХ Platform — HTML · CSS · JavaScript · Three.js

Ямар ч бэлэн framework ашиглаагүй (React, Next.js, Vue, Tailwind, Bootstrap, jQuery, icon сан байхгүй).
Ганц гадны файл нь **Three.js** (`vendor/three.min.js`, r147) — 3D зурахад л ашиглана.
Router, state store, DOM шинэчлэлт, icon, 3D камер удирдлага, 3D шошго бүгдийг өөрөө бичсэн.

## Ажиллуулах

**Backend-тэй (зөвлөмж):** `npm install && npm start` → http://localhost:8080 (доорх «Backend» хэсэг).

**Server-гүй демо:** **`index.html`**-ийг browser-оор шууд нээнэ — бүх өгөгдөл browser-ийн localStorage-д.

1. Нэвтрэх хуудас (`index.html`) нээгдэнэ.
2. Хотхон сонгоод → эрхээ (СӨХ / ажилтан / оршин суугч) сонгоод → **Бөглөх** → нэвтэрнэ.

| Эрх         | Нэвтрэх нэр | Нууц үг     |
| ----------- | ----------- | ----------- |
| Удирдлага   | `admin`     | `admin2026` |
| Ажилтан     | `EMP-009`   | `staff2026` |
| Оршин суугч | `9911 2233` | `bat2026`   |

### Бүртгүүлэх

| Хэн             | Яаж                                                                                                                                                                         | Нэвтрэх нэр                     |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| **СӨХ (админ)** | Нэвтрэх → «Шинэ СӨХ бүртгүүлэх»: хотхон, дүүрэг, байр, давхар + админы мэдээлэл → шинэ хотхон, map үүсч шууд нэвтэрнэ                                                       | өөрийн сонгосон латин нэр       |
| **Оршин суугч** | Хотхоноо сонгоод → «Бүртгүүлэх хүсэлт илгээх»: нэр, утас, байр, тоот, нууц үг → **хүлээгдэнэ**. Эсвэл админ **Бүртгэл → Оршин суугч** хэсэгт өөрөө бүртгэнэ (шууд идэвхтэй) | утасны дугаар                   |
| **Ажилтан**     | Өөрөө бүртгүүлэхгүй. Админ → **Бүртгэл → Ажилтан** хэсэгт үүсгэнэ                                                                                                           | `EMP-101`, `EMP-102`… (автомат) |

Админ **Бүртгэл** хэсэгт хүсэлтийг **Батлах / Татгалзах**, оршин суугч, ажилтныг идэвхгүй болгоно (цэсэнд
хүлээгдэж буй хүсэлтийн тоо гарна). Батлагдаагүй хүсэлтээр нэвтрэх гэвэл «СӨХ хянаж байна» гэж гарна.
Server байвал бүртгэл SQLite (Cloudflare D1)-д (scrypt нууц үг, session cookie), server-гүй демо горимд
`js/accounts.js`-ийн дүрмээр browser-ийн localStorage-д хадгална.

Шууд нээж болно: `index.html?role=admin|staff|resident`, `admin.html`, `staff.html`, `resident.html`.

**Шууд холбоо (realtime) турших:** `resident.html`, `staff.html`, `admin.html`-ийг тус тусад нь табд нээгээд
оршин суугчаас хүсэлт илгээ → ажилтан, удирдлагын таб дээр тэр дороо гарна (localStorage + `storage` event).

> Хэрэв таны browser `file://`-ээс нээхэд хязгаарлалт тавибал фолдер дотроо `npx serve .` эсвэл
> `python -m http.server` ажиллуулаад `http://localhost:...`-аар нээнэ.

### Backend-тэй ажиллуулах

```
npm install
npm start                      # → http://localhost:8080  (DB: SQLite, server/data/sokh.db)
```

Локалд Node-ийн суурилагдсан **node:sqlite** (Node ≥ 22.13) ашиглана — Cloudflare D1-тэй ижил SQLite,
тусдаа DB суулгах шаардлагагүй. `migrations/*.sql` автоматаар ажиллана. Анх асаахад демо хотхон, айл, нэхэмжлэл, хүсэлт автоматаар үүснэ (`SEED_DEMO=0`
бол үүсгэхгүй). Демо нэвтрэлт: дээрх хүснэгт (ажилтан `EMP-001`…`EMP-012`, нууц үг `staff2026`).

### Тест

```
npm test        # layout, accounts, backend API (SQLite санах ойд), edge, мөн backend API-г
                #   жинхэнэ D1 (workerd, wrangler getPlatformProxy) дээр — tests/d1.test.js
```

## Бүтэц

```
index.html             ← нэвтрэх хуудас (домэйн руу ороход шууд нээгдэнэ)
admin.html  staff.html  resident.html     ← 3 систем
css/
  nar.css        ← өөрийн CSS framework: өнгө (light/dark), reset, utility, компонент
  app.css        ← shell, хуудас бүрийн загвар, анимаци
  components/    ← Shadow DOM component-уудын CSS (leak-building, worker-scene, flower,
                   avatar, fund-jar, scene3d) — зөвхөн тухайн component дотор үйлчилнэ
js/nar/          ← өөрийн жижиг framework "Nar"
  nar.js         ← html`` template (автоматаар escape), store, олон таб sync, leader,
                   DOM morph (diff), Nar.define (Web Component), router, event delegation,
                   <nar-modal>, <nar-toast>
  icons.js       ← Lucide (ISC) icon-уудын SVG path — нэг загвар, гадны файл татахгүй
  three-kit.js   ← Three.js дээрх туслах: OrbitCam (чирэх/zoom/pinch), HTML шошго, resize, click
js/
  api.js         ← backend адаптер (server байвал серверт, үгүй бол localStorage) + session, эрх
  layout.js      ← хотхоны бүтцийн model: байр, зам, зогсоол, гэрэл, мод (хотхон бүр өөр map)
  data.js        ← жишээ өгөгдөл (backend холбоход API-аас авна)
  store.js       ← төлөв + бүх үйлдэл (төлбөр, хүсэлт, ус алдалт, зогсоол…) + "шууд" симуляц
  components.js  ← нийтлэг UI component (Light DOM): <nar-icon>, <sokh-switch>, <sokh-seg>,
                   <sokh-prio>, <sokh-theme-btn>, <sokh-stat>, <sokh-alert>, <sokh-bar>
  widgets.js     ← Shadow DOM component: <sokh-worker-scene>, <sokh-leak-building>, <sokh-flower>,
                   <sokh-avatar>, <sokh-ring>, <sokh-fund-jar>, <sokh-skyline>
  report.js      ← ил тод тайлан component: <sokh-fund-stats>, <sokh-cat-bars>, <sokh-ledger>,
                   <sokh-work-timeline>, <sokh-bld-rates>, <sokh-bill-share> (admin + resident)
  scene3d.js     ← <sokh-scene3d> + Scenes: Three.js-ийг анх 3D хэрэгтэй үед л ачаална (lazy)
  scenes.js      ← 3D: хотхоны map, зогсоол (scene3d.js ачаална — HTML-д шууд бүү оруул)
  requests-ui.js ← хүсэлтийн дэлгэрэнгүй, өмнө/дараах зураг, lightbox, хаах, архив (3 эрхэд)
  cameras-admin.js ← Удирдлага → Камер (нэмэх, засах, устгах, холболт шалгах)
  cam-rtc.js     ← утасны камерын шууд дүрс (WebRTC үзэгч, <video data-rtc>)
  qr.js          ← QR код үүсгэгч (гадны сангүй) — утас холбох QR
  phone-cam.js   ← phone-cam.html: утсыг камер болгож дамжуулна (QR-аар нээнэ, нэвтрэхгүй)
  shell.js       ← <sokh-shell mobile="drawer|bottom" banner>: цэс, header, доод цэс, мэдэгдэл
                   (апп доторх toast + Windows/macOS-ийн мэдэгдэл — доорх «Мэдэгдэл» хэсэг)
  accounts.js            ← бүртгэлийн дүрэм (server-гүй демо горим)
  login.js  admin.js  staff.js  resident.js   ← хуудас бүрийн view + action
vendor/three.min.js
server/ api/          ← backend (Node + SQLite / D1) — доорх «Backend» хэсэг
tests/               ← layout model, backend-ийн тест (node)
```

## Хотхоны map model (`js/layout.js`)

Хотхон бүр өөрийн layout JSON-той (байр, орцны чиглэл, зам, зогсоолын эгнээ, машин орох зам,
гэрэл, мод). 3D map, зогсоол, айлын жагсаалт, ус алдалтын зүсэлт бүгд үүнээс уншина.

Хотхон бүр зөвхөн **өөрийн** map-ыг харж, засна: **Удирдлага → Хотхоны бүтэц** (map builder).

- **2D builder (drag & drop):** байр, зогсоол, тоглоом/спорт талбай, **замыг** чирж зөөнө; дээрх
  жагсаалтаас map руу чирж шинээр нэмнэ (дарвал хоосон газар автоматаар). Давхцах, зам дээр гарах үед улаан
  болж тавигдахгүй. Дарж сонгоод давхар, айлын тоо, орцны чиглэл, **орцны тоо (1–4)**, **хэлбэр
  (тэгш өнцөгт / L / U)**, зогсоолын тоог (− / +) засна, 90° эргүүлнэ, устгана. Сонгосон объектын буланд
  байгаа шар бариулаар **хэмжээг** чирж өөрчилнө.
- **Буцаах / дахих:** ↶ ↷ товч эсвэл Ctrl+Z / Ctrl+Y (40 алхам). Delete — устгах, Esc — сонголт арилгах.
- **Дэвсгэр зураг:** зураг төсөл эсвэл хиймэл дагуулын зургийг оруулж, тунгалаг байдал, хэмжээ,
  байрлалыг тохируулаад дээр нь байр, замаа зурна (зураг 1600px хүртэл жижигрүүлж хадгалагдана).
- **Томруулах / гүйлгэх:** хулганы дугуй, + / − товч, хоосон газар чирэх; утсанд хоёр хуруугаар.
- **3D харах:** засаж буй map-ыг жинхэнэ 3D-ээр шууд харна (2D ↔ 3D сэлгэнэ).
- **Нарийн тохируулга:** тоо өөрчлөхөд зөвхөн тухайн хэсэг өөрчлөгдөж, бусад нь байрандаа үлдэнэ.
- **Текстээр үүсгэх:** `12 байр, 16 давхар, 96 зогсоол, спорт талбай, гараж 80` гэх мэт бичиж map-ыг
  бүхэлд нь шинээр үүсгэнэ (латин галиг ч ойлгоно).

**Зогсоол түрээслэх:** Удирдлага → Зогсоол хуудсанд зогсоол сонгоод айлд (жишээ нь `5-34`) сарын
төлбөртэй хуваарилна; нийт түрээсийн орлого харагдана. Оршин суугч өөрийн түрээсийн зогсоолоо нүүр болон
зогсоолын хуудсанд харна. **3D map**-д байр сонгоход айл бүр (давхар × тоот) төлбөр, ус алдалтын өнгөөр
харагдаж, дарвал тэр айлын мэдээлэл рүү шилжинэ.

**Хадгалж map-аа шинэчлэх** дарахад тухайн хотхоны id дээр хадгалагдах тул бусад хотхонд нөлөөлөхгүй;
**Анхны map руу буцаах**-аар сэргээнэ. Бэлэн map-ыг JSON-оор оруулж / татаж болно.

## Кодын стандарт

CSS, JS, HTML файлууд [Prettier](https://prettier.io)-оор форматлагдсан (тохиргоо: `.prettierrc.json`, `.editorconfig`).
`vendor/` фолдерыг форматлахгүй. Код өөрчилсний дараа дараах командыг ажиллуулна:

```
npx prettier@3.3.3 --write "css/**/*.css" "js/**/*.js" "*.html"
```

## Nar framework товч

```js
const { html } = Nar;
html`<b>${name}</b>`                 // утга автоматаар escape → XSS-гүй
Nar.app({ store, regions: [{ el: '#view', render, topics: ['reqs'] }], actions, inputs })
<button data-act="remind" data-arg="5-34">          // → actions.remind('5-34')
<input data-in="q">                                   // → inputs.q(value)
Nar.define('sokh-x', { attrs, shadow, styles, render(el) })  // Web Component (доор харна)
Nar.modal.open(() => html`...`)   Nar.toast('Гарчиг', 'тайлбар', 'ok')
```

Дахин зурах үед `morph` нь зөвхөн өөрчлөгдсөн DOM-ыг сольдог тул input-ийн focus, scroll,
CSS анимаци, 3D canvas хадгалагдана.

## Web Components

UI нь Custom Element-ээр бүтсэн (гадны сан байхгүй, `Nar.define`). Хоёр төрөл:

| Төрөл          | Хаана                                           | Яагаад                                                                                                                             |
| -------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **Light DOM**  | `js/components.js`, `report.js`, `shell.js`     | nar.css / app.css-ийн class-ыг шууд ашиглана; host нь `display: contents` тул flex/grid өөрчлөгдөхгүй                              |
| **Shadow DOM** | `js/widgets.js`, `<sokh-scene3d>` (`scene3d.js`) | SVG / 3D widget бүр өөрийн CSS-тэй (`css/components/*.css`), бусад хуудсанд нөлөөлөхгүй. Өнгө нь `--token`-оор light/dark-д дагана |

```js
Nar.define('sokh-flower', {
  attrs: ['wilt', 'paid', 'size'], // өөрчлөгдвөл дахин зурна
  shadow: true,
  styles: ['css/components/flower.css'],
  render: (el) => html`<svg>…${el.num('wilt')}…</svg>`, // el.str / num / bool / data
});
// хуудсанд:
html`<sokh-flower wilt="${s.wilt}" ${Nar.flag('paid', s.paid)} size="130"></sokh-flower>`;
html`<sokh-ledger data="${Nar.json(list)}"></sokh-ledger>`; // объект → JSON attribute
```

- `morph` нь component-ийн **дотор** хүрэхгүй, зөвхөн attribute-ийг нь шинэчилнэ →
  `attributeChangedCallback` дахин зурна. Тиймээс component дотоод анимаци, focus-оо хадгална.
- `data-act` / `data-in` нь `composedPath()`-ээр шалгагддаг тул Shadow DOM дотор ч ажиллана.
- **3D:** `<sokh-scene3d key="complex3d">` — WebGL үзэгдэл key бүрт нэг л удаа үүснэ:
  `el.use((host) => Scenes.complex(host, {...})).update({...})`, `el.reset()` устгана.
- Хуудасны бүтэц HTML-д: `admin.html` → `<sokh-shell mobile="drawer" banner>`.

## Backend (Node + SQLite · Cloudflare Workers + D1)

```
worker/                  ← Cloudflare Worker (бүх /api/*) → server/app.js — доорх «Cloudflare»
server/
  app.js                 ← router, session, CSRF, алдаа
  server.js              ← локал: статик файл + API
  db.js                  ← D1 (Worker) / node:sqlite (локал); $1 → ?1, now(), JSON/boolean хөрвүүлэлт
migrations/*.sql         ← D1 схем (бүх хүснэгт cx_id-аар тусгаарлагдана) — wrangler, локалд db.js
  lib/                   ← auth, core (тохиргоо, map→айл/зогсоол/гэрэл, audit, файл), billing, pay (QPay),
                           requests, parking, notify (мэдэгдэл + SMS outbox), layout (js/layout.js-ийг уншина)
  routes/                ← auth, complexes, billing, requests, iot, parking, finance, notify
  seed.js                ← демо өгөгдөл (локал, тест)
scripts/build.js         ← зөвхөн browser-ийн файлыг dist/ руу (server/ нийтэд харагдахгүй);
                           JS/CSS minify (esbuild), HTML-ийн JS/CSS-д hash нэр + dist/_headers (1 жилийн cache),
                           CSP/HSTS/COOP толгой (inline <script>-ийн hash-ыг автоматаар) — onclick="…" бүү бич!
*.html script дараалал   ← api.js хүртэл `defer`; түүний дараах нь `type="text/x-sokh"` — api.js өгөгдлөө
                           (/api/layouts, /api/boot) async татаад дарааллаар нь ажиллуулна. Шинэ script-ийг ч ингэж нэм.
                           Ганц хуудсанд л хэрэгтэй том модулийг HTML-д бүү нэм — Shell.lazyPage / Shell.lazy-аар
                           (камер, машин бүртгэл, PDF тайлан ингэж ачаалагдана; js/admin.js-ийн boot-ийн дээрхийг үз).
media/fonts/             ← Inter (variable woff2, OFL) — өөрийн сайтаас; @font-face нь css/nar.css-д
sw.js                    ← service worker: hash-тай файл cache-first, бусад network-first (offline-д сүүлийн хуудас)
wrangler.jsonc           ← Cloudflare: assets, D1, cron (өдөр бүр 09:00 УБ)
```

**Аюулгүй байдал:** scrypt нууц үг (хуучин hash нэвтрэхэд автоматаар шинэчлэгдэнэ) · httpOnly
`sokh_sid` session cookie (30 хоног; `X-Sokh-*` header-т итгэхгүй) · нэвтрэх, OTP, бүртгэлийн оролдлогын
хязгаар · JSON/зураг биш POST-ыг хүлээж авахгүй (CSRF) · хүсэлт бүр эрх + хотхоноор шүүгдэнэ · audit log.

### API

| Хэсэг           | Endpoint                                                                                                                                                                                                   |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Нэвтрэлт**    | `POST /api/accounts/login` · `POST /api/auth/logout` · `POST /api/auth/password` · `POST /api/auth/otp/request` · `POST /api/auth/otp/reset`                                                               |
| **Бүртгэл**     | `POST /api/accounts/register` (СӨХ: хотхон+map+админ нэг гүйлгээнд / оршин суугчийн хүсэлт) · `GET /api/accounts` · `POST /api/accounts/staff` · `POST /api/accounts/resident` · `PATCH /api/accounts/:id` |
| **Хотхон, map** | `GET /api/complexes` · `PATCH /api/complexes/:id` · `PUT /api/settings` · `GET /api/layouts` · `PUT/DELETE /api/layouts/:id` · `POST /api/files` · `GET /api/files/:id`                                    |
| **Айл**         | `PATCH /api/units/:id`                                                                                                                                                                                     |
| **Төлбөр**      | `POST /api/invoices/run` · `POST /api/payments` (QPay QR + банкны апп) · `GET /api/payments/:id` · `/api/pay/qpay/callback` · `POST /api/payments/manual` · `POST /api/reminders`                          |
| **Хүсэлт**      | `POST /api/requests` · `POST …/:id/take` · `…/assign` · `…/status` · `…/photos?kind=before\|after` · `GET /api/requests/:id` (түүх, зураг, эрх) · `POST …/:id/close` · `…/reopen` (админ) · `GET /api/requests?scope=closed\|done&q=&kind=&page=` (архив) |
| **Ус алдалт**   | `POST /api/leaks` · `POST /api/leaks/:id/close` · `POST /api/leaks/:id/assign`                                                                                                                             |
| **Гэрэл**       | `POST /api/lights/:id/report` · `POST /api/lights/:id/fix`                                                                                                                                                 |
| **Зогсоол**     | `POST /api/parking/reserve·cancel·arrive·leave` · `POST/DELETE /api/parking/queue` · `POST/DELETE /api/slots/:id/rental`                                                                                   |
| **Машин**       | `GET/POST /api/vehicles` · `PATCH/DELETE /api/vehicles/:id` (батлах/татгалзах — админ) · `POST/DELETE /api/guest-passes` (зочны түр эрх) · `GET /api/gate/check?plate=` · `GET /api/gate/log` (админ, «Харуул» ажилтан) |
| **Санхүү**      | `POST /api/finance/ledger` · `POST /api/finance/obligations` · `POST …/:id/pay` · `POST /api/works` · `POST /api/reports/:month/publish`                                                                   |
| **Тоолуур**     | `GET /api/meters/summary` · `GET /api/meters/building/:b` · `GET /api/meters/unit` · `POST /api/meters` · `POST /api/meters/import` (CSV)                                                                  |
| **Мэдэгдэл**    | `POST /api/notifications/read` · `GET /api/sync?since=` · `GET /api/live` (WebSocket)                                                                                                                      |
| **Камер**      | `GET/POST /api/cameras` · `PATCH/DELETE /api/cameras/:id` · `POST /api/cameras/:id/check` · `POST /api/cameras/check` (зөвхөн админ; дотоод сүлжээний хаягийг `CAMERA_ALLOW_PRIVATE=1` үед л шалгана) · утасны камер (WebRTC signaling): `POST /api/cameras/:id/pair` · `GET /api/cameras/ice` · `POST /api/cameras/:id/rtc` · `GET/DELETE /api/cameras/:id/rtc/:sid` · утас (түлхүүрээр, нэвтрэлтгүй): `POST /api/phonecam/poll|answer|bye` |
| **IoT**         | `GET/POST/DELETE /api/devices` · `POST /api/iot/leak·slot·light·meter·heartbeat` · `GET /api/iot/commands` · `POST /api/iot/commands/:id/ack` (толгой: `X-Device-Id`, `X-Device-Key`)                      |
| **Cron**        | `GET /api/cron/daily` (`Authorization: Bearer $CRON_SECRET`): нэхэмжлэл, сануулга, SLA, зогсоол, SMS, цэвэрлэгээ                                                                                           |

### Cloudflare Workers дээр байршуулах (үнэгүй багц)

Ажиллаж буй хаяг: https://sokh-platform.sokh-nar.workers.dev

Ижил код: статик файл → **Workers Static Assets**, `/api/*` → `worker/index.js` → `server/app.js`,
DB → **D1** (`env.DB`, SQLite), өдөр тутмын ажил → **Cron Trigger**.

> **D1 ба гүйлгээ:** D1 нь `BEGIN/COMMIT` дэмждэггүй тул `db.tx()` доторх query-ууд Cloudflare дээр
> дараалан ажиллана (алдаа гарвал өмнөх бичилт буцахгүй). Локалд жинхэнэ гүйлгээ. Бичихээс өмнө бүх
> шалгалтаа хийж, давхардлыг unique index-ээр хамгаална.

```
worker/index.js          ← Worker: /api/* → server/app.js, scheduled() → /api/cron/daily
worker/node-adapter.js   ← Fetch Request/Response ↔ Node req/res (server/ код өөрчлөгдөхгүй)
worker/setup.js          ← хүсэлт бүрт D1 binding (AsyncLocalStorage)
scripts/build-worker.js  ← dist/ (deploy, dev бүрт автоматаар)
scripts/neon-to-d1.js    ← нэг удаагийн: хуучин Neon Postgres-ийн өгөгдлийг D1 руу (npm run d1:import -- --remote)
.github/workflows/deploy.yml ← main руу push → тест → D1 migration → deploy
wrangler.jsonc           ← assets, cron, vars, D1/KV/R2/DO
worker/edge/             ← Хотхоны самбар: D1 · R2 · KV · Durable Object (доор)
```

1. `npx wrangler@4 login`
2. D1 схем: `npm run d1:migrate`
3. Нууцууд: `npx wrangler@4 secret put CRON_SECRET` (хэрэгтэй бол `QPAY_*`, `SMS_*`, `PUBLIC_URL`).
4. `npm run cf:deploy` → `https://sokh-platform.<таны-subdomain>.workers.dev` (демо өгөгдлийг production-д бүү seed хий)

**Автомат deploy (GitHub Actions):** `main` руу push хийх бүрт `.github/workflows/deploy.yml` тест →
`d1 migrations apply --remote` → `wrangler deploy` хийнэ (PR дээр зөвхөн тест). GitHub repo → Settings →
Secrets and variables → Actions-д `CLOUDFLARE_API_TOKEN` («Edit Cloudflare Workers» template + D1 Edit) болон
`CLOUDFLARE_ACCOUNT_ID` нэмнэ.

Локалаар Worker-ээр турших: `npm run d1:migrate:local && npm run cf:dev`.

**Production-той яг ижил орчинд турших:** `npm run dev:prod` → http://127.0.0.1:8787.
Production D1-ийн өгөгдлийг (зөвхөн уншиж) локал D1 руу хуулж, ижил Worker код, runtime, тохиргоогоор асаана.
Локал дээр хийсэн өөрчлөлт production-д нөлөөлөхгүй. `--no-pull` — хуучин хуулбараар, `--pull-only` — зөвхөн татах.
Зураг (R2), QPay/SMS нууц түлхүүр хуулагдахгүй (`.dev.vars`-д тохируулж болно).
`wrangler dev --remote`-ийг туршилтад **бүү** ашигла — production өгөгдөл рүү шууд бичнэ.

**Үндсэн системд Cloudflare-ийн үйлчилгээ** (`server/lib/edge.js`; локал Node дээр binding байхгүй тул хуучнаараа):

|                | Юу хийдэг                                                                                                                                                                                                                     | Хаана                                                             |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| **R2** `FILES` | Хүсэлтийн болон map-ын зураг `files/<хотхон>/<id>` түлхүүрээр R2-д; D1-ийн `files`-д зөвхөн мета (`r2_key`). Хуучин blob зургуудыг өдөр бүрийн cron 200-аар R2 руу зөөнө                                                      | `core.saveFile/fileBody/moveFilesToR2`, `migrations/0002_app.sql` |
| **KV** `KV`    | `GET /api/layouts` (хуудас бүр ачаалахдаа татдаг map) 5 мин кэш; map хадгалах/буцаах, СӨХ бүртгэх үед устгана                                                                                                                 | `routes/complexes.js`, `routes/auth.js`                           |
| **DO** `LIVE`  | `GET /api/live` WebSocket: хотхон бүрт нэг `LiveHub`. `touch()`/`notify()` хотхоныг тэмдэглэж, хариуны дараа Worker бүх browser руу `{type:'sync'}` дохио явуулна → browser шууд `/api/sync`. Холболттой үед polling 5с → 30с | `worker/live-hub.js`, `worker/index.js`, `js/remote.js`           |

Тест: `node tests/edge.test.js` (SQLite + санах ойн R2/KV).

**Үнэгүй багцын хязгаар:** 100 000 хүсэлт/өдөр (статик файл тоологдохгүй), хүсэлт бүрт 10ms CPU
(DB-г хүлээх хугацаа тоологдохгүй). Нэвтрэх үеийн scrypt CPU их зарцуулдаг тул нэвтрэхэд алдаа (1102)
гарвал Workers Paid ($5) руу шилжинэ.

**Frontend холболт:** server-тэй, нэвтэрсэн үед `js/remote.js` store-ыг үүсгэнэ: хуудас ачаалахад
`GET /api/boot` (хэрэглэгчийн эрхээр шүүсэн бүх өгөгдөл, `js/store.js`-ийн төлвийн хэлбэрээр), үйлдэл бүр
(`S.pay`, `S.newRequest`, `S.reserveSlot` …) API руу явна, 5 сек тутам `/api/sync`-ээр бусдын өөрчлөлтийг
татна. Server-гүй үед `js/store.js` өмнөх шигээ демо симуляцаар ажиллана. Нэг browser нэг session-тэй тул
гурван эрхийг зэрэг турших бол өөр browser / incognito цонх ашиглана.

### Туршилтын горим — терминалгүй, deploy хийсэн сайт дээр (`server/lib/sim.js`)

Жинхэнэ мэдрэгч байхгүй үед админ **Хянах самбар → Туршилтын горим → Нээх** дарна. Нээлттэй үед админы бүх
хуудасны дээд талд шар «Туршилтын горим нээлттэй · N мин үлдсэн [Хаах]» зурвас харагдана. 60 минутын турш
server өөрөө 3 сек тутам хуурамч мэдрэгчийн үйл явдал үүсгэнэ (зогсоол 60% · тоолуур 30% · гэрэл 10%,
45 сек тутам ус алдалт → дараагийн алхамд хавхлага «автоматаар» хаагдана):

```
Админ «Нээх» ─▶ POST /api/sim ─▶ LiveHub (Durable Object) alarm, 3 сек тутам
                                    └─▶ sim.tick(): P.sensor · openLeak · markClosed · M.save → D1
                                          └─▶ signal() ══WebSocket══▶ бүх нээлттэй browser
```

- **Cloudflare:** хотхон бүрийн LiveHub-ийн alarm ажиллуулна → browser хаасан ч, шинэ deploy гарсан ч
  хугацаа дуустал үргэлжилнэ. **Локал Node:** `npm start` процесс дотор `setInterval`.
- Жинхэнэ мэдрэгчтэй **ижил server логик** (`routes/iot.js`-ийн `openLeak`, `markClosed`, `P.sensor`, `M.save`).
- Аюулгүй: зөвхөн админ, 5–120 мин (анхдагч 60) дараа өөрөө зогсоно, **SMS хэзээ ч илгээхгүй**
  (outbox цэвэрлэнэ), мэдэгдэлд «(туршилт)» гэж бичигдэнэ, нээсэн/хаасныг audit log-д бүртгэнэ.
- API: `GET /api/sim` → `{ on, until, last }` · `POST /api/sim { on, minutes }`.
- Ачаалал ≈ 1 200 alarm/цаг — үнэгүй багцын өдрийн хязгаарт багтана. Жинхэнэ хотхонд биш, тусдаа
  «Туршилтын хотхон» дээр ажиллуулахыг зөвлөнө (хуурамч ус алдалт, заалт DB-д үлдэнэ).

### Хуурамч IoT өгөгдөл (симулятор) — `scripts/simulate.js`

Жинхэнэ мэдрэгч байхгүй тул симулятор тэдгээрийн оронд ажиллана. Жинхэнэ төхөөрөмжтэй **яг ижил API**
(`/api/iot/*`, `X-Device-Id` / `X-Device-Key`) ашиглана:

```
simulate.js ──HTTP──▶ /api/iot/* ──▶ D1 / SQLite ──▶ LiveHub (DO) ══WebSocket══▶ admin / staff / resident
```

- Админаар нэвтэрч 22 хуурамч төхөөрөмж бүртгэнэ (10 зогсоол, 3 гэрэл, 3 ус алдалтын мэдрэгч + хавхлага,
  3 тоолуур). Түлхүүрүүд `.sim-devices.json`-д (git-д орохгүй).
- 3 сек тутам: машин орох/гарах, тоолуурын заалт өсөх, гэрэл унтрах. 45 сек тутам ус алдалт → хавхлага
  серверээс «хаа» командыг 5 сек тутам татаж, гүйцэтгээд хариу илгээнэ (бүх урсгал автоматаар).
- Засвар нь дуусаагүй айлд дахин ус алддаггүй, унтарсан гэрэл дахин «унтардаггүй» тул бүх мэдрэгч ашиглагдаж
  дуусвал өөр айл / гэрэлд **шинэ мэдрэгч автоматаар нэмнэ** → мэдэгдэл тасралтгүй гарна.
- Өөрчлөлт бүрт LiveHub бүх нээлттэй хуудас руу `{type:'sync'}` илгээж, дэлгэц шууд шинэчлэгдэнэ.
- **60 минутын дараа өөрөө зогсоно** — мартаж орхивол Cloudflare-ийн үнэгүй багцын өдрийн хязгаар
  (100 000 хүсэлт) дуусахгүй. Ачаалал ≈ 3 000 хүсэлт/цаг.

```
npm start                                        # 1-р терминал: Node server (http://localhost:8080)
npm run sim                                      # 2-р терминал: демо «Нарны хотхон», admin / admin2026

npm run cf:dev                                   # эсвэл WebSocket-тэй локал Worker (http://127.0.0.1:8787)
npm run sim -- --url http://127.0.0.1:8787 --login <админ> --pw <нууц үг>
```

| Сонголт            | Утга                                                   | Анхдагч                 |
| ------------------ | ------------------------------------------------------ | ----------------------- |
| `--url`            | сервер                                                 | `http://localhost:8080` |
| `--cx`             | хотхоны id (`/api/complexes`-оос)                      | эхний хотхон            |
| `--login` · `--pw` | админы нэвтрэх нэр, нууц үг                            | `admin` · `admin2026`   |
| `--every`          | үйл явдлын давтамж, сек                                | 3                       |
| `--leak`           | ус алдалт хэдэн сек тутам (0 = унтраах)                | 45                      |
| `--minutes`        | хэдэн минутын дараа зогсох (0 = зогсохгүй)             | 60                      |
| `--reset`          | хуучин хуурамч төхөөрөмжүүдийг устгаад шинээр бүртгэнэ | —                       |

**Хаана харагдах вэ:** ус алдалт, гэрэл → мэдэгдэл (хонх, toast, Windows мэдэгдэл) + «Ус алдалт» хуудас ·
машин → «Зогсоол» · заалт → «Санхүү → Тоолуур». Зогсоол, тоолуур мэдэгдэл үүсгэдэггүй (өдөрт хэдэн зуун
удаа гардаг тул админыг спамдахгүй).

**Ажиллахгүй бол:**

| Шинж                                                        | Шалтгаан → засвар                                                                                    |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Терминалын эхний мөрийн хотхон ≠ browser-т нэвтэрсэн хотхон | `--cx <id> --login --pw`-ээр зөв хотхоныг заа (өөрийн бүртгүүлсэн СӨХ бол заавал)                    |
| Консолд `net::ERR_INTERNET_DISCONNECTED`                    | DevTools «Offline» / throttling асаалттай → Network таб → **No throttling** (эсвэл DevTools-ийг хаа) |
| Консолд `WebSocket … 404`                                   | `npm start` дээр хэвийн (WebSocket байхгүй, 5 сек polling)                                           |
| `Хотхон алга`                                               | `cf:dev`-ийн локал D1 хоосон → «Шинэ СӨХ бүртгүүлэх»-ээр хотхон үүсгэ                                |
| `401` / төхөөрөмж танигдсангүй                              | DB шинэчлэгдсэн → `--reset`                                                                          |

> Жинхэнэ сайт руу (`--url https://…workers.dev`) зөвхөн үзүүлэх үедээ ажиллуул — хуурамч ус алдалт,
> заалт, мэдэгдэл production DB-д үлдэнэ. Туршихдаа `npm start` эсвэл `cf:dev` ашигла.

Жинхэнэ төхөөрөмж (ESP32 г.м.) холбоход зөвхөн энэ скриптийг солино — сервер, browser-ийн код өөрчлөгдөхгүй.

### Мэдэгдэл (`js/shell.js`)

Шинэ мэдэгдэл (ус алдалт, хүсэлт, төлбөр, гэрэл…) ирэхэд:

| Хуудасны байдал                | Юу гарах вэ                                                                                                                                                           |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Таб нээлттэй, харагдаж байна   | Апп доторх **toast** (баруун доод буланд, 3 хүртэлх мэдэгдэл ээлжлэн)                                                                                                 |
| Өөр таб / өөр програм идэвхтэй | **Windows / macOS-ийн мэдэгдэл** — дарвал апп руу буцаж тухайн хуудас нээгдэнэ. Ус алдалт хэрэглэгч хаах хүртэл үлдэнэ. 3-аас олон бол «N шинэ мэдэгдэл» гэж нэгтгэнэ |

- **Идэвхжүүлэх:** хонх → «Мэдэгдэл» → **Идэвхжүүлэх** → browser-ийн асуултад **Allow**.
  Block хийсэн бол хаягийн мөрний 🔒 → Notifications → Allow.
- Windows: Settings → System → Notifications-д browser асаалттай, **Do not disturb / Focus assist** унтраалттай байх.
- Зөвхөн сайтын таб нээлттэй үед ажиллана. Browser бүрэн хаалттай үед ирэх мэдэгдэлд Service Worker +
  Web Push хэрэгтэй (цаашдын ажил).
- `npm start` дээр таб нуугдсан үед 30 сек хүртэл хоцорно (polling); `cf:dev` / Cloudflare дээр WebSocket-оор шууд.

### Хотхоны самбар — Cloudflare edge лаб (`edge.html`)

Cloudflare-ийн 5 үйлчилгээг нэг хуудсанд ашигласан жишээ. Үндсэн системтэй нэг D1-д, тусдаа хүснэгт (`/api/edge/*`),
нэвтрэлт шаардахгүй. Browser-оор: `http://127.0.0.1:8787/edge` (локал) · `…workers.dev/edge`.

| Үйлчилгээ                       | Юунд                                                                                 | Код                                |
| ------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------- |
| **Worker**                      | API endpoint (`/api/edge/*`), алдаа, `X-Edge-Time`/`X-Edge-Colo` толгой              | `worker/edge/index.js`             |
| **D1** (`env.DB`)               | Зарлалын SQL хүснэгт — INSERT/SELECT/UPDATE/DELETE … RETURNING                       | `migrations/0001_board.sql`        |
| **R2** (`env.FILES`)            | Хэрэглэгчийн зураг (≤5MB, JPG/PNG/WEBP/GIF), ETag/304                                | `POST /upload`, `GET /files/<key>` |
| **KV** (`env.KV`)               | Зарлалын жагсаалтын кэш 60 сек (`X-Cache: HIT/MISS`) + баннер                        | `GET /posts`, `GET/PUT /banner`    |
| **Durable Object** (`env.CHAT`) | WebSocket чат (өрөө бүр нэг объект, SQLite-д 50 мессеж) + самбарын realtime мэдэгдэл | `worker/edge/chat-room.js`         |

Урсгал: зураг → R2 → түлхүүр → зарлал D1-д → KV кэш устгана → DO «board» өрөөгөөр бүх нээлттэй
browser-т шууд түлхэнэ. (KV нь эцсийн дүндээ тогтвортой — өөр дата төвд 60 сек хуучин байж болох тул
шинэ зарлалыг DO-оор түлхдэг.)

```
npm run d1:migrate:local                 # локал D1 хүснэгт (нэг удаа)
npm run cf:dev
#   → http://127.0.0.1:8787/edge   (D1, R2, KV, DO бүгд .wrangler/state-д локалаар ажиллана)
npm run d1:migrate                       # Cloudflare дээрх D1 (sokh-edge, APAC)
npx wrangler@4 r2 bucket create sokh-files   # R2-г Dashboard-аас идэвхжүүлсний дараа (карт шаардана, 10GB үнэгүй)
npx wrangler@4 secret put EDGE_ADMIN_KEY     # заавал биш: баннер/устгалд X-Edge-Key шаардана
npm run cf:deploy
```

## Responsive

Breakpoint: 640 · 768 · 1024 · 1280. ≥1024 зүүн цэс; түүнээс доош удирдлагад гулсдаг цэс,
ажилтан/оршин суугчид доод tab цэс. 3D камер нарийн дэлгэц дээр автоматаар холдоно.


## Утасны камер (QR → шууд дамжуулалт)

Удирдлага → Камер → **Камер нэмэх** → төрөл **«Утасны камер»** → хадгалахад QR гарна.
Утсаараа QR-ыг уншуулж, нээгдсэн хуудсанд **«Камер асааж дамжуулах»** дарна — дүрс админы
«Камер» хуудсанд шууд гарна. Утас, камер бүр дээрх 📱 товчоор QR-ыг дахин харна; **«Шинэ QR»**
хуучин холбоосыг хүчингүй болгоно.

* Дүрс утаснаас админы browser руу **WebRTC-ээр шууд** (P2P) ирнэ. Server зөвхөн offer/answer-ийг
  (`camera_rtc` хүснэгт) дамжуулна — дүрс server/D1-ээр дамжихгүй, хадгалагдахгүй. Дуу дамжуулахгүй.
* Утасны browser камерыг зөвхөн **https://** (эсвэл localhost) дээр зөвшөөрнө. Cloudflare-ийн хаяг
  https тул шууд ажиллана. Локал server-ийг утсаар турших бол:
  `npx cloudflared tunnel --url http://localhost:8080` → гарсан https хаягаар админаар нэвтэрч QR авна.
* Утас, компьютер өөр сүлжээнд (жишээ нь утас мобайл дата, компьютер байгууллагын Wi-Fi) байхад
  STUN хангалтгүй байж болно → TURN server тохируулна (Cloudflare Calls TURN, coturn г.м.):
  `TURN_URL=turn:host:3478` `TURN_USER=…` `TURN_PASS=…` (`npx wrangler secret put TURN_PASS`).
* Утасны хуудас нээлттэй, дэлгэц асаалттай байх ёстой (Wake Lock-оор дэлгэцийг унтраахгүй байлгана).
