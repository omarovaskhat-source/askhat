// Browser smoke test of the main flow against a local Supabase + `next start`.
// Usage:
//   SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_SECRET_KEY=... BASE_URL=http://localhost:3000 \
//   SHOTS_DIR=./shots node scripts/e2e-smoke.cjs
// Creates fresh users each run (customer, contractor, admin), then walks:
// contractor profile -> admin verification -> customer deal from templates -> both sign ->
// mock funding -> contractor uploads proof and submits stage 1 -> customer accepts (act + payout).
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const BASE = process.env.BASE_URL || "http://localhost:3000";
const SB = process.env.SUPABASE_URL || "http://127.0.0.1:54321";
const KEY = process.env.SUPABASE_SECRET_KEY;
const SHOTS = process.env.SHOTS_DIR;
const run = Date.now().toString(36);
const pass = "Senim-test-12345";
const pages = [];

async function admin(pathname, init = {}) {
  const res = await fetch(`${SB}${pathname}`, {
    ...init,
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  if (!res.ok) throw new Error(`${pathname}: ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

async function makeAdmin(email) {
  const u = await admin("/auth/v1/admin/users", {
    method: "POST",
    body: JSON.stringify({ email, password: pass, email_confirm: true, user_metadata: { full_name: "Admin" } }),
  });
  await admin(`/rest/v1/profiles?id=eq.${u.id}`, {
    method: "PATCH",
    body: JSON.stringify({ role: "admin", onboarded_at: new Date().toISOString(), data_consent_at: new Date().toISOString() }),
    headers: { Prefer: "return=minimal" },
  });
}

async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}

async function signUp(browser, role, name, email) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  pages.push(page);
  page.on("dialog", (d) => d.accept());
  await page.goto(`${BASE}/ru/login?mode=signup&role=${role}`);
  await page.fill("#full_name", name);
  await page.fill("#email", email);
  await page.fill("#password", pass);
  await page.getByRole("button", { name: "Зарегистрироваться" }).click();
  await page.waitForURL(/\/onboarding/);
  await page.fill("#phone", "+77010000000");
  await page.check('input[name="consent"]');
  await page.getByRole("button", { name: "Продолжить" }).click();
  await page.waitForURL(role === "contractor" ? /\/my-workshop/ : /\/dashboard/);
  return page;
}

async function signIn(browser, email) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  pages.push(page);
  page.on("dialog", (d) => d.accept());
  await page.goto(`${BASE}/ru/login`);
  await page.fill("#email", email);
  await page.fill("#password", pass);
  await page.getByRole("button", { name: "Войти" }).last().click();
  await page.waitForURL(/\/(admin|dashboard)/);
  return page;
}

async function expectText(page, text) {
  await page.getByText(text).first().waitFor({ timeout: 10000 });
}

(async () => {
  if (!KEY) throw new Error("SUPABASE_SECRET_KEY is required");
  const browser = await chromium.launch();
  const step = (s) => console.log(`✓ ${s}`);

  // contractor
  const workshopName = `Цех Мастер ${run}`;
  const k = await signUp(browser, "contractor", "Ерлан Мастер", `k-${run}@senim.test`);
  await k.fill("#name", workshopName);
  await k.fill("#bin", "123456789012");
  await k.fill("#description_ru", "Кухни и шкафы на заказ, Астана");
  await k.getByRole("button", { name: "Сохранить" }).click();
  await expectText(k, "Сохранено");
  step("contractor registered and saved workshop profile");

  // admin verifies
  const adminEmail = `a-${run}@senim.test`;
  await makeAdmin(adminEmail);
  const a = await signIn(browser, adminEmail);
  await a.goto(`${BASE}/ru/admin/workshops`);
  const card = a.locator("li.card", { hasText: workshopName });
  await card.locator('select[name="check_type"]').selectOption("bin");
  await card.getByRole("button", { name: "Добавить проверку" }).click();
  await card.getByText("Регистрация по БИН: OK").waitFor();
  await card.locator('select[name="status"]').selectOption("verified");
  await card.getByRole("button", { name: "Применить" }).click();
  await card.locator("span", { hasText: /^Проверен$/ }).waitFor();
  step("admin added BIN check and verified the workshop");

  // customer creates a deal from templates
  const c = await signUp(browser, "customer", "Айгерим", `c-${run}@senim.test`);
  await c.goto(`${BASE}/ru/workshops`);
  await shot(c, "01-catalogue");
  await c.getByText(workshopName).click();
  await c.getByRole("link", { name: "Предложить сделку" }).click();
  await c.fill("#title", "Угловая кухня 3,2 м");
  await c.getByRole("button", { name: "Создать черновик" }).click();
  await c.waitForURL(/\/deals\/[0-9a-f-]{36}$/);
  const dealUrl = c.url().replace(/^https?:\/\/[^/]+/, "");
  await expectText(c, "Замер");
  await shot(c, "02-deal-draft");
  step("customer created deal with 5 template stages");

  // free measurement before the contract
  await k.goto(`${BASE}${dealUrl}`);
  await k.getByRole("button", { name: "Начать этап" }).first().click();
  await k.locator('article input[type="file"]').first().waitFor({ state: "attached" });
  await k.locator('article input[type="file"]').first().setInputFiles({
    name: "plan.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 test plan"),
  });
  await expectText(k, "plan.pdf");
  await k.getByRole("button", { name: "Сдать этап" }).click();
  await expectText(k, "Сдан на приёмку");
  await c.reload();
  await expectText(c, "Замер сдан");
  await c.getByRole("button", { name: "Принять и подписать акт" }).click();
  await expectText(c, "Замер принят");
  step("free measurement done before the contract");

  // free design project before the contract
  await k.reload();
  await k.getByRole("button", { name: "Начать этап" }).first().click();
  await k.locator('article input[type="file"]').first().waitFor({ state: "attached" });
  await k.locator('article input[type="file"]').first().setInputFiles({
    name: "sketch.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 sketch"),
  });
  await expectText(k, "sketch.pdf");
  await k.getByRole("button", { name: "Сдать этап" }).click();
  await expectText(k, "Сдан на приёмку");
  await c.reload();
  await expectText(c, "Эскиз готов");
  await c.getByRole("button", { name: "Принять и подписать акт" }).click();
  await expectText(c, "рассчитывает стоимость");
  await expectText(c, "График работ");
  step("free design project approved before the contract");

  // workshop prices the stages after the design
  await k.reload();
  for (const [name, amount] of [["Закупка материалов", "400000"], ["Изготовление", "450000"], ["Доставка и монтаж", "150000"]]) {
    const box = k.locator("details", { has: k.locator("summary", { hasText: name }) });
    await box.locator("summary").click();
    await box.locator('input[name="amount"]').fill(amount);
    await box.getByRole("button", { name: "Сохранить этап" }).click();
    await box.getByText("Сохранено").waitFor();
  }
  step("workshop priced the stages");

  // contract page
  await c.goto(`${BASE}${dealUrl}/contract`);
  await expectText(c, "Договор на изготовление и монтаж мебели");
  await expectText(c, "1 000 000");
  await shot(c, "02b-contract");
  await c.goto(`${BASE}${dealUrl}`);
  step("contract page shows prices and terms");

  // both sign
  await c.getByRole("button", { name: /Подписать договор/ }).click();
  await expectText(c, "Ждёт подписи");
  await k.reload();
  await k.getByRole("button", { name: /Подписать договор/ }).click();
  await expectText(k, "Ждёт резервирования");
  step("both parties signed the same version after measuring");

  // advance
  await c.reload();
  await expectText(c, "Оплата по договору: 100%");
  await c.getByRole("button", { name: "Оплатить (тест)" }).click();
  await expectText(c, "В работе");
  step("customer paid per the contract in one payment");

  // contractor: design stage, upload, submit
  await k.reload();
  await k.getByRole("button", { name: "Начать этап" }).first().click();
  await k.locator('article input[type="file"]').first().waitFor({ state: "attached" });
  await k.locator('article input[type="file"]').first().setInputFiles({
    name: "design.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 design"),
  });
  await expectText(k, "design.pdf");
  await k.getByRole("button", { name: "Сдать этап" }).click();
  await expectText(k, "Сдан на приёмку");
  step("contractor started a paid stage, uploaded proof, submitted");

  // customer accepts
  await c.reload();
  await shot(c, "03-stage-submitted");
  await c.getByRole("button", { name: "Принять и подписать акт" }).click();
  await expectText(c, "Акт SNM-");
  await expectText(c, "запланировано");
  await shot(c, "04-stage-accepted");
  step("materials accepted: act signed, platform pays the workshop for the stage");

  // printable act
  await c.getByRole("link", { name: /Открыть акт/ }).first().click();
  await expectText(c, "Акт приёмки выполненного этапа");
  await shot(c, "05a-act");
  await c.goBack();
  step("acceptance act page opens");

  // chat photo
  await c.locator('aside input[type="file"]').setInputFiles({
    name: "sofa.png", mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"),
  });
  await c.locator('aside img[src*="/chat/"]').first().waitFor({ timeout: 15000 });
  step("photo sent in deal chat");

  // public pages
  for (const [path, text] of [["/ru/calculator", "Калькулятор кухни"], ["/ru/trust", "Как Senim защищает ваши деньги"]]) {
    await c.goto(`${BASE}${path}`);
    await expectText(c, text);
  }
  await shot(c, "05b-trust");
  step("calculator and trust pages render");

  // partner referral link
  const code = `zhk-${run}`;
  await a.goto(`${BASE}/ru/admin/partners`);
  await a.fill('input[name="name"]', "Застройщик Тест");
  await a.fill('input[name="rc"]', "ЖК Тест");
  await a.fill('input[name="code"]', code);
  await a.getByRole("button", { name: "Создать" }).click();
  await expectText(a, `/r/${code}`);
  const refCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const r = await refCtx.newPage();
  pages.push(r);
  await r.goto(`${BASE}/r/${code}`);
  await r.waitForURL(/mode=signup/);
  await r.fill("#full_name", "Новосёл");
  await r.fill("#email", `ref-${run}@senim.test`);
  await r.fill("#password", pass);
  await r.getByRole("button", { name: "Зарегистрироваться" }).click();
  await r.waitForURL(/\/onboarding/);
  await r.fill("#phone", "+77010000000");
  await r.check('input[name="consent"]');
  await r.getByRole("button", { name: "Продолжить" }).click();
  await r.waitForURL(/\/dashboard/);
  await a.reload();
  const partnerCard = a.locator("li.card", { hasText: `/r/${code}` });
  await partnerCard.locator("div.text-lg", { hasText: "1" }).first().waitFor();
  step("partner link attributes the sign-up");

  // marketplace: workshop lists a product, customer finds it on the home page and orders it
  await k.goto(`${BASE}/ru/my-workshop/products`);
  await k.fill('input[name="title"]', "Кухня «Сканди»");
  await k.selectOption('select[name="category"]', "kitchen");
  await k.fill('input[name="price_from"]', "850000");
  await k.fill('input[name="lead_time_days"]', "30");
  await k.getByRole("button", { name: "Добавить товар" }).last().click();
  await k.locator("details summary", { hasText: "Кухня «Сканди»" }).first().waitFor();
  await c.goto(`${BASE}/ru/dashboard`);
  await expectText(c, "Новинки от цехов");
  await shot(c, "07-customer-home");
  await c.getByText("Кухня «Сканди»").first().click();
  await expectText(c, "от 850");
  await c.fill('textarea[name="wish"]', "Светлые фасады, 3 м");
  await c.getByRole("button", { name: "Заказать с безопасной сделкой" }).click();
  await c.waitForURL(/\/deals\/[0-9a-f-]{36}$/);
  await expectText(c, "Ждём замер");
  await c.goto(`${BASE}/ru/deals`);
  await expectText(c, "Мои заказы");
  await shot(c, "08-customer-orders");
  step("product listed, found on the home page and ordered");

  // segments: admin lowers the business thresholds, workshop tops up the guarantee and applies, admin approves
  await a.goto(`${BASE}/ru/admin`);
  await a.fill('input[name="business_min_deals"]', "0");
  await a.fill('input[name="business_min_rating"]', "0");
  await a.locator("form", { has: a.locator('input[name="business_min_deals"]') }).getByRole("button", { name: "Сохранить" }).click();
  await a.locator("form", { has: a.locator('input[name="business_min_deals"]') }).getByText("Сохранено").waitFor();
  await k.goto(`${BASE}/ru/my-workshop/segment`);
  await expectText(k, "Гарантийный фонд");
  await k.fill('input[name="amount"]', "1500000");
  await k.getByRole("button", { name: "Пополнить фонд" }).click();
  await expectText(k, "Фонд пополнен");
  await k.fill('input[name="staff_count"]', "12");
  await k.fill('input[name="years_experience"]', "8");
  await k.fill('textarea[name="materials"]', "Натуральный шпон ореха, Blum, Egger");
  await k.getByRole("button", { name: "Отправить заявку" }).click();
  await expectText(k, "на рассмотрении");
  await shot(k, "09-segment");
  await a.goto(`${BASE}/ru/admin/workshops`);
  await expectText(a, "Пороги выполнены");
  const appForm = a.locator("form", { has: a.locator('input[name="application_id"]') }).first();
  await appForm.getByRole("button", { name: "Применить" }).click();
  await a.waitForLoadState("networkidle");
  await k.goto(`${BASE}/ru/workshops?segment=business`);
  await k.locator("h2", { hasText: "Цех" }).first().waitFor();
  await shot(k, "10-workshops-business");
  await k.goto(`${BASE}/ru/my-workshop/products`);
  await k.locator('select[name="segment"] option[value="business"]').first().waitFor({ state: "attached" });
  step("segment: guarantee topped up, qualification approved, business unlocked");

  // localized views
  await c.goto(`${BASE}/kk/dashboard`);
  await expectText(c, "Санаттар");
  await shot(c, "05-dashboard-kk");
  await a.goto(`${BASE}/en/admin`);
  await expectText(a, "MVP success criteria");
  await shot(a, "06-admin-en");
  step("kk and en locales render");

  await browser.close();
  console.log("E2E smoke: OK");
})().catch(async (e) => {
  console.error(e);
  for (const [i, p] of pages.entries()) {
    const alert = await p.locator('[role="alert"]').allTextContents().catch(() => []);
    console.error(`page ${i}: ${p.url()} ${alert.join(" | ")}`);
    await shot(p, `fail-${i}`).catch(() => {});
  }
  process.exit(1);
});
