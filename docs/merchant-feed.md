# Ürün beslemesi: Google Merchant Center ve Meta (#643)

Mağazanın satılabilir ürünleri tek bir sıkıştırılmış dosyada Google Merchant Center'a (ücretsiz ürün listelemeleri, Alışveriş reklamları) ve Meta kataloğuna verilir.

- **Adres:** `https://getirbakim.com/feeds/google.xml.gz`
- **Biçim:** RSS 2.0 + `xmlns:g="http://base.google.com/ns/1.0"`, UTF-8, gzip. Dosyanın kendisi `.gz`; yanıt `Content-Type: application/gzip` döner, `Content-Encoding` yoktur. Google ve Meta zamanlanmış getirmede `.gz` dosyayı açar.
- **Erişim:** herkese açık, listelenmemiş adres. `robots.txt` ve site haritasında yer almaz. İçerik zaten herkese açık fiyatlardır. Kimlik doğrulama yoktur.

## Nasıl çalışır

- **Üretim:** istek anında değil, zamanlanmış koşuda (`scripts/merchant-feed.ts`, `npm run seo:feed`).
  - Site haritasının 64 ürün parçası, site haritasıyla **aynı dizin ölçütüyle** gezilir (`indexableProductsSql`, #641).
  - Her parçanın satırları mağazanın fiyat ve stok görünümünden okunur: `commerce_catalog` ve `withBestOffers`, gruplu üründe en ucuz satılabilir teklif. Sonuç ürün sayfasında anonim ziyaretçinin gördüğü fiyattır.
  - Öğeler gzip akışıyla geçici dosyaya yazılır. Bellek parça başına sınırlı kalır, katalog büyüse de sabittir.
- **Yükleme:** dosya `S3_BUCKET` içine `feeds/google.xml.gz` olarak, koşu özeti `feeds/google.json` (manifest) olarak yazılır.
- **Sunum:** `src/app/feeds/[file]/route.ts` S3 nesnesini akışla döner. Veritabanına dokunmaz; yalnız `google.xml.gz` adı sunulur, diğer adlar `404` döner.
  - Başlıklar: `Cache-Control: public, max-age=3600`, `ETag`, `Last-Modified`, `Content-Length`, `X-Content-Type-Options: nosniff`.
  - Henüz dosya yoksa `404`, depo hatasında `503` + `Retry-After: 300`, staging'de (`APP_ENV=staging`) `404`.
  - `src/proxy.ts` `/feeds/` yolunu atlar: yanıt oturum çerezi (`Set-Cookie`) taşımaz (#642).

## Hangi ürünler girer

Bir ürün yalnız şu koşulların hepsini sağlarsa girer:

1. Ürün sayfası dizine açık (site haritasında var): saklanmamış, ikincil teklif değil, asgari içeriği var (#641), demo değil.
2. Fiyatı var (`price_kurus ≥ 1`).
3. Sayfadaki Offer'ın kuralına göre **stokta**: `offerAvailability()` (`src/modules/seo/structured-data.ts`) `in_stock` dönmeli.
   - "Stokta yok" ürünler `out_of_stock` olarak **eklenmez**; kapsam yalnız satılabilir ürünlerdir.
   - "Stokta · Siparişten sonra teyit edilir" (teyitsiz stok) ve bilinmeyen stok da girmez.
4. Görseli var ve kısa kenarı en az 100 px.
   - Görsel, mağaza kartıyla aynı kuralla seçilir (`getCatalogProductImages`): yöneticinin ilk yüklemesi, yoksa gizlenmemiş otomatik zenginleştirme görseli.
   - **Yalnız besleme için görsel kuralı (#1670):** `src/modules/seo/feed-image-rules.ts` içindeki kaynak (host / yol öneki) ve sha256 listesi, filigranlı ya da tanıtım görsellerini beslemeden çıkarır. Mağaza etkilenmez. Seçilen görsel dışlanırsa sıradaki aday kullanılır: yöneticinin yüklemeleri sıra numarasıyla, ardından (gizlenmediyse) otomatik görsel. Hiç aday kalmazsa ürün `noImage` ile dışarıda kalır. Listeler boşsa kural hiçbir şey değiştirmez ve ek sorgu çalışmaz.

### Sipariş modu "Kayıtlı veriler" (snapshot) iken besleme boştur

Snapshot modunda (`commerce_settings.basbug_checkout_mode='snapshot'`) her tedarikçi stoğu "Stokta · Siparişten sonra teyit edilir" (teyitsiz stok) olarak görünür. Bu durumda sayfa hiçbir ürünü stokta göstermez, besleme de **bilerek boş** çıkar.

- Koşu boş dosyayı yazar ve `completed` biter. Düşüş koruması bu durumda uygulanmaz, çünkü mod değişimi bilinçli bir toplu çıkıştır.
- Manifestte `checkoutMode: "snapshot"` ve `note` alanı nedeni yazar.
- Merchant Center'daki ürünler sonraki getirmede düşer.
- Mod `live`'a dönünce sonraki koşu beslemeyi yeniden doldurur. Boştan dolu duruma geçişte koruma devreye girmez.
- Bu davranış `scripts/test-merchant-feed.ts` içinde test edilir ("snapshot checkout…").

## Alanlar

| Alan | Değer |
| --- | --- |
| `g:id` | Katalog satırının uuid'si: tedarikçi satırının `supplier_items.id` değeri (ürün adresinin sonundaki kimlik). `products.id` değildir. |
| `g:title` | `productSeoTitle` (#641), en çok 150 karakter. Marka, ad ve parça no; araç adı yok (takip işi). "Belirtilmemiş" markası yazılmaz. |
| `g:description` | `productSeoDescription`, en çok 1000 karakter. Marka, parça no ve ad; OEM; ürün açıklaması. |
| `g:link` | Kanonik ürün adresi (`productPath`), mutlak. |
| `g:image_link` | Seçilen görselin mutlak adresi (`/api/product-media/<id>`). |
| `g:availability` | `in_stock` |
| `g:condition` | `new` |
| `g:price` | KDV dahil TRY, `1234.50 TRY` biçiminde. Vitrin kartı üstü çizili referansı gösteriyorsa (kampanya, #1908) yasal referans fiyat; aksi halde satış fiyatı. |
| `g:sale_price` | Yalnız kartın üstü çizili referansı gösterdiği kampanyada: kampanya (satış) fiyatı, `999.00 TRY`. |
| `g:sale_price_effective_date` | `g:sale_price` ile birlikte: `<indirimin ilk günü 00:00>/<kampanya bitişi>`, dakika hassasiyetinde ISO 8601, sabit `+0300` (İstanbul): `2026-11-15T00:00+0300/2026-11-21T00:00+0300`. Bitiş dakikaya aşağı yuvarlanır; aralık boşsa ikisi de yazılmaz. |
| `g:brand` | Mağazada görünen marka. "Belirtilmemiş" ise yazılmaz. |
| `g:mpn` | Görünen parça no, marka öneki olmadan (`numberWithoutBrand`), en çok 70 karakter; boşsa yazılmaz. |
| `g:gtin` | Yöneticinin girdiği ilk geçerli barkod (GTIN-8/12/13/14, kontrol basamağıyla, `gtin_valid`). Yoksa Dinamik `barkod1..3` içinde geçerli **tek** GTIN. Birden çok farklı geçerli barkod varsa yazılmaz. Dinamik'in yanlış barkodu gizlenemez; doğrusu yönetici barkodu olarak eklenince o kullanılır. |
| `g:identifier_exists` | GTIN yoksa ve marka da yoksa `no`. |
| `g:title` | `productSeoTitle` (marka + ad + numara, 150 karakter). Ad parçanın ne olduğunu söylemiyorsa ama anahtar kelime tipini biliyorsa (`Z Rot Demiri`) sonuna `– <parça tipinin düz adı>` eklenir (#1940); yönetici adı (`name_overridden`) hiç uzatılmaz, ek 150 karakteri aşıyorsa atılır. |
| `g:google_product_category` | `899` = Vehicles & Parts > Vehicle Parts & Accessories > Motor Vehicle Parts (Google taksonomisi 2021-09-21). |
| `g:product_type` | Mağaza kategori yolu, `Fren Sistemi > Balata` biçiminde. Yöneticinin kategorisi, yoksa güvenilir zenginleştirmenin Trodo kategorisi kullanılır. Yol yoksa (#1940) sırayla: ürün adındaki anahtar kelimenin parça tipi (`partTypeByName`, `src/content/part-type-notes.ts`), sonra Dinamik'in kendi grubu ve tipi (`kull7s > kull8s`, okunur yazımla: `Ön Takım > Rot Başı`; `E-SATIS`, `KONTROL EDILECEK`, ` - ` içeren değerler ve marka adının kendisi atılır). Hiçbiri yoksa etiket yazılmaz. |
| `g:shipping` | **Yazılmaz.** Kargo ve iade Merchant Center hesabında tanımlanır (aşağıda). |

B2B (servis) indirimi beslemeye hiçbir yoldan girmez: koşu hesap ya da oturum okumaz; kampanya fiyatı da herkese açık (anonim) perakende fiyatıdır.

Manifest (`feeds/google.json`) ayrıca `imageRule: { replaced, dropped }` taşır: görsel kuralı yüzünden sıradaki görsele geçen ve görselsiz kalıp `noImage` sayılan satır sayısı. Eski manifestlerde alan yoktur. `sale`: `g:sale_price` yazılan öğe sayısı (eski manifestlerde yoktur).

### Kampanya fiyatı (#1908)

Sahip kararı (2026-12-11): besleme, vitrinle aynı kapıyı (`shownReference`, `src/modules/store/discount-rule.ts`, perakende varsayılanları) kullanır. Kart üstü çizili yasal referansı gösteriyorsa `g:price` = referans, `g:sale_price` = kampanya fiyatı, `g:sale_price_effective_date` = indirimin ilk günü / kampanya bitişi; göstermiyorsa satır eskisi gibi yalnız satış fiyatıyla yazılır. Böylece Merchant Center'daki fiyat, vitrinde çizili gösterilen fiyatla tutarlıdır. Kabul edilen gecikme: indirim satırı saatlik kayıtla erken kapanırsa (fiyat referansa ulaştı, kampanya kaldırıldı) besleme sonraki koşuya (günlük) kadar eski `sale_price` ile kalabilir. Kampanya normal sona erdiğinde de Google `sale_price`'ı bırakıp `g:price` (10 günlük referans) göstermeye başlar; bu, sonraki günlük getirmeye kadar sürer ve mağaza bu sırada çoktan normal fiyatı tahsil ediyor olabilir.

Meta aynı dosyayı okur: ilk kampanyalı öğe yayına girdikten sonra Commerce Manager tanılarında `sale_price_effective_date` biçiminin (`+0300` farkı) kabul edildiği kontrol edilmelidir.

## Filigranlı görseller (#1670)

Merchant Center "Resimde tanıtım amaçlı yer paylaşımı" reddi için ilk doldurma (2026-12-02): 1.232 reddedilen teklif, 525 ayrı otomatik görsele denk geldi (parts2world 446, spareto 78, trodo 1). Bu görseller toplam 2.830 mevcut üründe kullanılıyor (görselli ~290 bin ürünün yaklaşık %1'i); hiçbirinde yönetici yüklemesi yedeği yok, bu yüzden `noImage` ile beslemeden çıkarlar (%50 koruması çok uzakta). Neden: üreticinin görsele işlediği logo/yazılar (VALEO logosu, "Non-contractual picture, for illustration only"). Host başına sistematik değil (parts2world ~157 bin, spareto ~113 bin görsel), bu yüzden **host kuralı yok, sha256 listesi** var: `src/modules/seo/feed-image-denylist.ts` (sıralı, satır başına bir kayıt), `feedImageRules.sha256` bunu kullanır; `sources` boş.

İkinci dışa aktarım (#1843, 2026-12-09): 7.044 yer paylaşımı reddi (5.049 ayrı otomatik görsel: parts2world 3.743, spareto 1.218, trodo 75, otoparcasan 13) ve 4 "Resim kodlaması geçersiz" reddi (24 karelik hareketli WebP, spareto) eklendi (toplam 5.053 yeni sha256, 14.212 mevcut üründe kullanılıyor). İlk 525 kayıttan hiçbiri bu dışa aktarımda tekrar görünmedi.

Üçüncü dışa aktarım (#1940, 2026-12-12): 360 satırın 212'si yer paylaşımı reddiydi; 191 ayrı otomatik görsel eklendi (parts2world 156, spareto 31, trodo 3, otoparcasan 1; toplam 5.769 kayıt).

Sonraki dışa aktarımdan sonra listeye **ekleme** yapılır. Dışa aktarımda yalnız teklif kimliği (`Öğe Kimliği` = `supplier_items.id`) vardır; betik bunu salt okunur tünelde görsel hash'ine çevirir (`storefront_enrichments.image_id` → `product_media_objects.sha256`):

```bash
npm run merchant:image-flags -- <export.csv>           # yalnız sayar (DATABASE_URL = .env.development.local tüneli)
npm run merchant:image-flags -- <export.csv> --write   # feed-image-denylist.ts dizisine ekler (sıralı, yalnız yeni hash)
```

"Resimde tanıtım amaçlı yer paylaşımı" ve "Resim kodlaması geçersiz" satırları alınır; "Resim işlenmedi" / "Resim işleniyor" Google tarafının geçici durumudur, listeye girmez. Yayınlamadan önce `--dry-run` ile `imageRule.dropped` değerine bakın: koşu bir önceki beslemenin yarısından fazlasını düşürürse `feedPublishDecision` koşuyu `failed` bitirir. Bilinçli büyük düşüş, sahip onaylı tek seferlik `--force` ile yayınlanır. Yönetici yüklemelerinin `source_url` değeri yönetim sayfasıdır; host kuralı yüklemeleri yakalamaz, onlar için `sha256` kullanılır.

## Politika retleri (#1940)

2026-12-12 dışa aktarımındaki görsel dışı retler kodla çözülmez; sahip Merchant Center'da elle inceler:

- **Taşıtlar (34)**, **Alkollü içecekler (12)**, **Tütün ürünleri (7)**, **Silahlar (1)**, **Patlayıcılar (1)**: büyük olasılıkla ürün adı ya da kategorisi yanlış okunmuş yedek parçalar (ör. "Vites Aksiyoneri"). Tanılama → ilgili ret → örnek ürünler açılır; gerçekten yedek parçaysa "İnceleme iste" ile itiraz edilir. Aynı ürünlerin başlığı ve `product_type` etiketi bu işle netleştirildi (yukarıdaki `g:title` ve `g:product_type`); ret sürerse örnek kimlik ve başlık Issue'ya eklenir.
- İtiraz sonucu bir sonraki günlük getirmede görünür; yeniden ret gelirse ürün kimliğiyle ayrı bakılır, toplu kural eklenmez.
- Kontrol: `npm run seo:feed -- --sample <dışa aktarım.csv>` (geliştirme veritabanı; salt okunur) her teklif için elenme nedenini, başlığı, `product_type` ve görseli yazar.

## Korumalar

- Tek seferde tek koşu (`pg_try_advisory_lock(20261117,1)`). İkinci koşu `skipped` yazıp çıkar.
- **Düşüş koruması:** önceki beslemede 100'den fazla öğe varsa ve yeni koşu yarısından azını üretiyorsa koşu `failed` biter, çıkış kodu 1 olur. Eski dosya ve manifest yerinde kalır. Bozuk fiyat ya da stok içe aktarımı hesaplardaki ürünleri boşaltmasın diye vardır.
  - Bilinçli toplu düşüş `--force` ile yayınlanır; manifestte `note` alanı bunu kaydeder.
  - Snapshot modunda koruma uygulanmaz (yukarıda).
- Yazan koşu yalnız **açıkça verilmiş** `SITE_URL` ve `S3_BUCKET` ile çalışır. Aksi halde `disabled` olur, böylece yerelden canlı alan adıyla dosya yazılmaz. Staging'de koşu da route da kapalıdır.
- Geçici dosya her durumda silinir.

## Komutlar

```bash
npm run seo:feed -- --dry-run   # her ortamda: dosyayı geçici dizinde üretir, sayaçları yazar; depoyu okumaz/yazmaz
npm run seo:feed                # üretir ve S3_BUCKET'a yükler (SITE_URL ve S3_BUCKET şart)
npm run seo:feed -- --force     # düşüş korumasını aşarak yükler
npm run test:merchant-feed      # birim + izole şema testleri (ortak veritabanına yazmaz)
```

Çıktı tek satır JSON'dur. Alanlar:

- `feed`: `completed`, `failed`, `skipped` ya da `disabled`.
- `items`, `checked`, `sale` (`g:sale_price` yazılan öğe sayısı)
- `skipped`: elenme nedenlerine göre sayılar (`demo`, `noPrice`, `notAvailable`, `noImage`).
- `missing`: dizine açık olup satılabilir katalogda bulunmayanlar. Bunlar `noPrice` içinde de sayılır. Dinamik'in yalnız fiyat listesindeki kodlarının kartları (#1068; #1742'den beri dizine de kapalıdır) beslemenin sorgusuna hiç girmez, burada sayılmaz.
- `checkoutMode`, `bytes`, `ms`, varsa `previousItems`, `note`, `reason`, `error`.

Canlı ortamda (`operations` görevi) komut `node --conditions=react-server --import tsx scripts/merchant-feed.ts` olur (`.env.local` yok).

Yerel ölçüm (17 Kasım, yerel veritabanı, snapshot modu): 538.186 dizine açık ürün, 0 öğe, ~50 sn. Aynı katalog teyitsiz stok "stokta" sayılsaydı ~65.800 öğe, ~49 MB XML / ~9 MB gzip olurdu.

## Merchant Center kurulumu (kullanıcı)

1. Merchant Center hesabı açılır. İşletme bilgileri (ad, adres, telefon, müşteri hizmetleri) sitedekiyle aynı girilir.
2. **Alan adı doğrulama ve talep:** Search Console alan adı mülkü (`getirbakim.com`) aynı Google hesabındaysa doğrulama oradan alınır, sonra web sitesi talep edilir.
3. **Ürün kaynağı:** "Ürünler → Ürün kaynakları → Dosya ekle → Bir dosya bağlantısı ekleyin (zamanlanmış getirme)".
   - Adres: `https://getirbakim.com/feeds/google.xml.gz`
   - Ülke Türkiye, dil Türkçe, para birimi TRY.
   - Getirme sıklığı günlük, 07:00 (Europe/Istanbul): 06:45 besleme koşusunun hemen sonrası.
4. **Otomatik öğe güncellemeleri** (fiyat ve stok) açık bırakılır. Merchant Center iki getirme arasındaki fiyat farkını ürün sayfasındaki yapılandırılmış veriden (Offer) düzeltir.
5. **Kargo ayarı** (hesap düzeyi; beslemede `shipping` yok). Girilecek değerler:
   - Teslimat bölgesi: Türkiye.
   - Kargo ücreti: canlıda **her sipariş ücretsiz**; Merchant Center'da "Ücretsiz kargo" seçili (1 Ara 2026, hesap 5921325036). `/yonetim`'deki kargo ücreti veya ücretsiz kargo eşiği değişirse Merchant Center'daki kargo ayarı da aynı gün güncellenir. Yerel veritabanındaki 150 TL / 1.500 TL eşik canlıyı yansıtmaz.
   - Sipariş kesim saati 14:00 (Europe/Istanbul), hazırlık süresi 1–2 iş günü (Pzt–Cmt), taşıma süresi 1–3 gün. Değerleri kullanıcı belirler; hukuki metin bunları sipariş anında bildirir. Ürün sayfası JSON-LD'si aynı değerleri `deliveryTerms` (`src/modules/seo/structured-data.ts`) içinde taşır; biri değişirse ikisi birlikte güncellenir.
   - Kargo firması: Yurtiçi Kargo.
6. **İade politikası** (hesap düzeyi), teslimat ve iade metniyle (`returnPolicy`) aynı: 14 gün, sebepsiz, iade kargo ücreti yok, kargo ile.
7. İlk getirmeden sonra "Ürünler → Tanılama" sekmesinde ret ve uyarılara bakılır. Beklenen uyarılar:
   - Küçük görseller (Google için sınır 100 px; bu sınırın altı zaten elenir).
   - GTIN eksikliği.

## Meta kataloğu (kullanıcı)

Commerce Manager'da "Katalog → Veri kaynakları → Veri dosyası → URL" seçilir, biçim olarak "Google Merchant Center" işaretlenir ve aynı adres verilir. Meta, Google biçimindeki RSS XML beslemesini kabul eder.

Kurulum (1 Ara 2026, işletme portfolyosu `bakimxcom`):

- Katalog "getirbakim.com ürünleri" (`1429492452283706`), tür "Çevrimiçi ürünler". Bağlı veri seti yalnız `getirbakim.com` Pixel'i (`29119124694363087`).
- Veri akışı "getirbakim.com Google beslemesi" (`1467644511521445`): varsayılan para birimi TRY, her gün 07:00 (GMT+3), değiştirme planı (dosyada olmayan ürün katalogdan silinir).
- İlk yükleme (1 Ara 11:04): 121,5 bin ürün eklendi, başarısız 0, sorun 0. `in_stock` yazımı ve WebP görseller sorun çıkarmadı; 500 px altı görseller için uyarı gelmedi.
- "Ürünler reklam olaylarıyla eşleşmiyor" (eşleşme oranı %90 altı) hatası Pixel olay göndermeye başlayana kadar beklenir. Pixel `content_ids` olarak katalog satırının kimliğini (`item_id`, ürün sayfasındaki `product.id` = `supplier_items.id`) gönderir; beslemedeki `g:id` ile aynıdır. Siparişte (`purchase`) satırın ürün kimliği, ürün sayfasının kimliğine çevrilir (`purchase-event.ts`).

## AWS gereksinimleri (altyapı ortağı)

| Konu | İstek |
| --- | --- |
| Zamanlama | EventBridge Scheduler `getirbakim-production-merchant-feed` → ECS `operations` görevi, günde 4 kez: 00:45, 06:45, 12:45, 18:45 Europe/Istanbul (06:45, 06:30 IndexNow taramasından sonra). Komut `node --conditions=react-server --import tsx scripts/merchant-feed.ts`. Çıkış 1 = alarm. Altyapıda `PRODUCTION_MERCHANT_FEED_ENABLED=true` ile açık (getirbakim-infra #42/#43, 30 Kas 2026). |
| Ortam (`operations`) | `APP_ENV=production`, `SITE_URL=https://getirbakim.com`, `S3_BUCKET`, `S3_REGION`. |
| IAM | `operations` rolü: `s3:GetObject` ve `s3:PutObject`, önek `feeds/*`. `app` rolü: `s3:GetObject`, önek `feeds/*`. Önek kısıtı yoksa mevcut izinler yeterlidir. |
| CloudFront `/feeds/*` | Kaynağın `Cache-Control` değerine uyulur (`max-age=3600`). Sorgu dizesi, çerez ve `Authorization` önbellek anahtarında olmaz. Ek sıkıştırma yapılmaz (dosya zaten gzip). |
| WAF | `/feeds/*` ve ürün sayfalarında engellenmeyecekler: Merchant Center'ın zamanlanmış getirme istekleri (kullanıcı aracısı doğrulanmadı), `Googlebot`, `Storebot-Google` ve `facebookexternalhit`. |

İlk yayın sırası (adım 1–3 30 Kas 2026'da yapıldı: 118.483 öğe, ~17 MB gzip; adım 4 1 Ara 2026'da yapıldı, hesap 5921325036):

1. `operations` görevinde `npm run seo:feed -- --dry-run` (ya da yukarıdaki node komutu `--dry-run` ile) koşulur ve sayaçlara bakılır.
2. Sonra gerçek koşu yapılır.
3. `curl -sI https://getirbakim.com/feeds/google.xml.gz` → `200 application/gzip`, `Set-Cookie` yok.
4. Merchant Center'a adres verilir.

## Takip işleri

- Başlık ve açıklamada uyumlu araç adları.
- GTIN kaynaklarını genişletme (zenginleştirme `EAN` özelliği, manuel liste barkodu) ve ürün sayfasında gösterme.
- `/yonetim`'de besleme durumu kartı: manifestten son koşu, öğe sayısı ve elenme nedenleri; manifest N saatten eskiyse (zamanlanmış koşu durmuşsa) uyarı.
- JSON-LD `shippingDetails` #1707 ile basılıyor (ürün sayfası); beslemede `g:shipping` yine yazılmaz, kargo hesap düzeyinde kalır.
- Kategoriye göre `google_product_category` eşlemesi (yağ, aksesuar).
