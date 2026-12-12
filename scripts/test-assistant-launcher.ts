import assert from "node:assert/strict";
import test from "node:test";
import { loginPath, safeReturnTo } from "../src/modules/auth/return-to";
import { assistantReturnPath, launcherHidden, saveAssistantDraft, stripAssistantMarker, takeAssistantDraft } from "../src/modules/search/assistant-launcher";

function fakeStorage(): Storage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: key => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); }, removeItem: key => { data.delete(key); } } as Storage & { data: Map<string, string> };
}

test("the launcher hides on purchase, assistant and auth routes only", () => {
  for (const path of ["/sepet", "/siparis-olustur", "/siparis/abc123", "/asistan", "/giris", "/sifre-yenile", "/e-posta-dogrula"]) assert.equal(launcherHidden(path), true, path);
  for (const path of ["/", "/katalog", "/urun/fren-balata-1", "/siparisler", "/hesap", "/siparis-takip", "/garaj"]) assert.equal(launcherHidden(path), false, path);
});

test("the return path carries the constant marker and survives the sign-in redirect checks", () => {
  const path = assistantReturnPath("/katalog", "?q=balata&page=2");
  assert.equal(path, "/katalog?q=balata&page=2&asistan=1");
  assert.equal(safeReturnTo(path), path);
  assert.equal(loginPath(path), `/giris?next=${encodeURIComponent(path)}`);
  assert.equal(assistantReturnPath("/", ""), "/?asistan=1");
  assert.equal(assistantReturnPath("/katalog", "?asistan=1"), "/katalog?asistan=1");
});

test("the return path never contains the draft question", () => {
  const draft = "2015 Passat 1.6 TDI ön fren balatası";
  saveAssistantDraft(draft, fakeStorage());
  assert.ok(!assistantReturnPath("/katalog", "?q=balata").includes("Passat"));
});

test("the marker is stripped and reported", () => {
  assert.deepEqual(stripAssistantMarker("?q=balata&asistan=1"), { search: "?q=balata", marked: true });
  assert.deepEqual(stripAssistantMarker("?asistan=1"), { search: "", marked: true });
  assert.deepEqual(stripAssistantMarker("?q=balata"), { search: "?q=balata", marked: false });
  assert.deepEqual(stripAssistantMarker("?asistan=2"), { search: "", marked: false });
  assert.deepEqual(stripAssistantMarker(""), { search: "", marked: false });
});

test("the draft is read once, capped at 300 characters and cleared by an empty save", () => {
  const storage = fakeStorage();
  saveAssistantDraft("ön fren balatası", storage);
  assert.equal(takeAssistantDraft(storage), "ön fren balatası");
  assert.equal(takeAssistantDraft(storage), "");
  saveAssistantDraft("x".repeat(400), storage);
  assert.equal(takeAssistantDraft(storage).length, 300);
  saveAssistantDraft("kalsın", storage);
  saveAssistantDraft("   ", storage);
  assert.equal(takeAssistantDraft(storage), "");
});

test("a missing or throwing storage never throws", () => {
  const broken = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("full"); }, removeItem() { throw new Error("denied"); } } as unknown as Storage;
  assert.doesNotThrow(() => saveAssistantDraft("soru", broken));
  assert.equal(takeAssistantDraft(broken), "");
  assert.doesNotThrow(() => saveAssistantDraft("soru", undefined));
  assert.equal(takeAssistantDraft(undefined), "");
});
