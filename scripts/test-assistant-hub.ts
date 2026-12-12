import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { contactEmail, contactPhone } from "../src/lib/site";
import { hubClosesOnLink, hubContacts, hubMenu, hubStartView, tabWrapTarget } from "../src/modules/search/assistant-hub";
import { launcherHidden } from "../src/modules/search/assistant-launcher";

test("the menu has no AI row while the assistant is off, and starts with it when on", () => {
  assert.deepEqual(hubMenu({ ai: false }).map(row => row.id), ["orders", "oil", "kit", "support", "faq"]);
  assert.deepEqual(hubMenu({ ai: true }).map(row => row.id), ["ai", "orders", "oil", "kit", "support", "faq"]);
});

test("page rows point at storefront pages that show the launcher", () => {
  for (const row of hubMenu({ ai: true })) {
    if (!("href" in row)) continue;
    assert.ok(row.href.startsWith("/"), row.href);
    assert.equal(launcherHidden(row.href), false, row.href);
    const route = row.href.slice(1);
    assert.ok(fs.existsSync(`src/app/(store)/${route}/page.tsx`), row.href);
  }
});

test("the AI view needs the assistant to be on", () => {
  assert.equal(hubStartView("ai", false), "menu");
  assert.equal(hubStartView("ai", true), "ai");
  assert.equal(hubStartView("menu", true), "menu");
});

test("contact links come from the shop's contact details and offer no WhatsApp", () => {
  const { phone, email } = hubContacts();
  assert.equal(phone.href, `tel:${contactPhone}`);
  assert.equal(email.href, `mailto:${contactEmail}`);
  assert.ok(!/whatsapp|wa\.me/i.test(fs.readFileSync("src/modules/search/assistant-hub.ts", "utf8") + fs.readFileSync("src/components/assistant/hub-views.tsx", "utf8")));
});

test("only same-site paths close the card", () => {
  for (const href of ["/siparisler", "/bilgi/yardim", "/urun/x?a=1"]) assert.equal(hubClosesOnLink(href), true, href);
  for (const href of ["tel:+902163870078", "mailto:hey@getirbakim.com", "https://example.com/", "//example.com/", "#x", ""]) assert.equal(hubClosesOnLink(href), false, href);
});

test("Tab wraps inside the card at both ends and is left alone in the middle", () => {
  assert.equal(tabWrapTarget(4, 3, false), 0);
  assert.equal(tabWrapTarget(4, 0, true), 3);
  assert.equal(tabWrapTarget(4, 1, false), null);
  assert.equal(tabWrapTarget(4, 2, true), null);
  assert.equal(tabWrapTarget(4, -1, false), 0);
  assert.equal(tabWrapTarget(4, -1, true), 3);
  assert.equal(tabWrapTarget(0, -1, false), null);
});
