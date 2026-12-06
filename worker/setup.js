/*
 * server/*-г ачаалахаас ӨМНӨ ажиллана (worker/index.js-д хамгийн эхэнд import хийгдэнэ):
 * хүсэлт бүрийн D1 binding-ийг server/db.js-д дамжуулах AsyncLocalStorage.
 */
import { AsyncLocalStorage } from 'node:async_hooks';

export const scope = new AsyncLocalStorage();
globalThis.__SOKH_DB_SCOPE = scope;
