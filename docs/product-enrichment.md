# Ürün zenginleştirme ve S3 görsel deposu

Görseller özel bir S3 kovasında durur: yerelde dev kovası (`AWS_PROFILE=getirbakim-dev`, [AWS geliştirme ortamı](aws-dev-environment.md)), AWS'te production kovası. `S3_ENDPOINT` boştur; yalnız başka bir S3 uyumlu depo için doldurulur. Yerel depo yoktur (#1568). Zenginleştirme işçileri AWS ECS'te koşar (#1567).

- Bucket: `S3_BUCKET`, özel erişim
- Uygulama hesabı: yalnızca bu kova için listeleme, okuma, yazma (ve silme) yetkisi; görev rolü ya da profil üzerinden, statik anahtar yok.
- Dosya adresi: `/api/product-media/<uuid>`. Sunucu S3'ten okur; tarayıcıya kimlik bilgisi gitmez.

## Kullanım

```sh
npm run enrichment:prepare
npm run enrichment:import -- <dosya.json>
npm run enrichment:status
node --import tsx --test scripts/test-product-enrichment.ts
```

`enrichment:prepare` şemayı oluşturur ve `supplier_items` kayıtlarını takip tablosuna ekler. Tekrar çalıştırılması tamamlanan kayıtları sıfırlamaz. Şema dosyalarını 5 sn'lik `lock_timeout` ile uygular: her tablo kilidi için en fazla 5 sn bekler, alamazsa "schema is busy" hatasıyla çıkar; sonra yeniden deneyin. Alınan şema kilitleri yalnız şema dosyalarının transaction'ı boyunca tutulur; kuyruğu dolduran ve `enrichment_product_states`'i okuyan (#923) adım ayrı transaction'da, yalnız satır kilitleriyle koşar. İki `prepare` aynı anda koşmaz (oturum düzeyinde advisory lock). İşçiler (spareto, parts2world, yedek geçiş) açılışta şema uygulamaz, yalnız tabloların var olduğunu kilitsiz denetler; eksikse `npm run db:setup` ister (#921). Önceden her açılıştaki `ALTER TABLE`, uzun bir okumanın arkasında beklerken `/yonetim/urun-verileri` okumalarını da sıraya sokuyordu. Bu **kuyruk hazırlığıdır**; bekleyen ürünlerin kaynaktan çekildiği anlamına gelmez. Yeni tedarikçi kayıtları geldikten sonra yeniden çalıştırılabilir.

## Yer tutucu görseller

Mağazada gösterilmemesi gereken otomatik (zenginleştirme) görseller iki katmanda tutulur:

1. **Kod sabiti (yer tutucu listesi, #1098).** Yer tutucu (ürün fotoğrafı olmayan) kaynak görseller `src/modules/enrichment/placeholder-images.ts` içindeki SHA-256 listesinde tutulur; işçiler, temizlik ve mağaza aynı sabiti kullanır. Mağaza bu listeyi okuma anında uygular. `/yonetim/ortak-gorseller` listenin durumunu gösterir (kullanılıyor, temizlendi, bu veritabanında yok); bu liste panelden değiştirilmez. Akış: `npm run enrichment:placeholders -- candidates` → görsellere bakıp inceleme → sabite ekleme → `clean --apply` (hedef veritabanına doğrudan yazar).
2. **Panel engeli (`product_image_blocks`, #1136).** `/yonetim/ortak-gorseller` listesinde ve görsel ayrıntısında "Engelle" ile bir görsel, onu kullanan bütün ürünlerde gizlenir; "Engellenen görseller" kartından "Engeli kaldır" ile geri gelir. Tablo SHA-256 ile tutulur (medya kimlikleri makineler arasında farklıdır). Kod listesindeki bir görsel panelden engellenemez; zaten gizlidir.

Panel engeli bağlantı türetilirken uygulanır: `product_enrichment_shared_refresh()` (`db/enrichment-shared-links.sql`), engelli bir görseli `product_enrichment_shared_links.image_id` alanına `NULL` olarak yazar. `product_enrichments.image_id` değişmez; bu yüzden engel kaldırılınca görsel geri gelir ve mağaza okumalarına ek maliyet binmez. Engelleme, görseli kullanan zenginleştirme kayıtlarını kuyruğa ekler ve bağlantıları hemen yeniden hesaplar (en çok paylaşılan görsel, 323 kayıt / 509 bağlantı, yerelde ~0,6 sn); kuyrukta tam yeniden kurma işareti veya 1000'den fazla kayıt varsa ya da senkron o an başka bir görevdeyse istek beklemez, 5 sn'lik döngü uygular. Engel, görseli artık hiçbir kayıt kullanmasa da kaldırılabilir. Panel engelli görseli yöneticiye `/api/admin/product-media/<uuid>` üzerinden gösterir (#1176): yalnız yönetici oturumuyla, `Cache-Control: private, no-store` ile ve yalnız o an engelli medya için yanıt verir; `/api/product-media` engelli görsel için 404 döndürmeye devam eder. Aynı yol, ürün sayfasındaki görsel önizlemesi için tedarikçinin güncel listesinde bulunmayan (`pending_missing`/`inactive`) bir mağaza satırının otomatik görselini de yöneticiye sunar (#1442); `/api/product-media` onun için de 404 döndürür ve görsel mağazada gösterilmez. Ürün sayfası, listeler, ana sayfa rafları, `/api/product-media` ve ürün akışı `storefront_enrichments` üzerinden okuduğu için hepsi aynı kaynaktan etkilenir; yönetici yüklemeleri etkilenmez.

- **Engel canlı veritabanında durur:** zenginleştirme doğrudan orada yazıldığı için türetme engeli her seferinde yeniden uygular; aktarım adımı yoktur.
- **Panel engeli için `clearPlaceholderImages` / `enrichment:placeholders clean` ASLA çalıştırılmaz:** temizlik `product_enrichments.image_id` alanını siler; engel bu durumda geri alınamaz hale gelir (görsel ancak yeniden zenginleştirmeyle döner).
- **Önbellek:** `/api/product-media/<id>` yanıtları `Cache-Control: public, max-age=86400` ile gönderilir; görselin doğrudan adresi tarayıcı veya CDN önbelleğinden 24 saate kadar sunulabilir. `/_next/image` için `minimumCacheTTL` 31 gündür (`next.config.ts`, görev başına disk önbelleği): önceden optimize edilmiş bir varyant, görev değiştirilene kadar doğrudan adresiyle erişilebilir kalır; sayfalar ona hemen başvurmayı bırakır. Sayfalar ve listeler eylemle yenilenir (`revalidatePath`, listeleme epoch'u). Ürün akışı (merchant feed) görseli bir sonraki üretiminde düşürür.

## Veriler

- `product_enrichments`: ürün kimliği, eşleştirilen tedarikçi marka/kodu, kaynak URL/yöntem, üretici parça kodu ve JSONB özellikler/OEM/muadil/araç verileri.
- `product_media_objects`: bucket, nesne anahtarı, SHA-256, MIME türü, dosya boyutu ve kaynak URL.
- `product_enrichment_jobs`: bekleyen, tamamlanan, kısmi, bulunamayan, inceleme gerektiren veya hata alan kayıtların takibi.
- `product_enrichment_sources`: kaynak erişim denemelerinin HTTP sonucu ve zamanı.

`supplier_items.product_data`, fiyat ve stok verileri değiştirilmez. Tedarikçi senkronizasyonu zenginleştirme verisini silmez. Tedarikçi marka/kodu değişirse eski eşleşme ürün sayfasında kullanılmaz.

Eklenen OEM numaraları katalog aramasında da kullanılır. Kod araması önce `enrichment_oem_search(payload)` üzerindeki trigram indeksiyle (`product_enrichments_oem_search_idx`, `db/enrichment-search.sql`, #609) adayları daraltır, sonra her numarayı tek tek denetler; bu fonksiyon veya `search_compact` değişirse `REINDEX INDEX product_enrichments_oem_search_idx` gerekir. Kısmi bir paket tamamlanmış bir kaydın üzerine yazılamaz.

İçe aktarma JSON’u tek kayıt veya kayıt dizisi olabilir. Format `enrichmentImportSchema` (`src/modules/store/enrichment-contract.ts`) ile tanımlıdır. Görsel yolu çalışma dizinine göre çözülür. Görseller en fazla 10 MB; içerik imzası WebP/JPEG/PNG olarak doğrulanır. Nesne anahtarında SHA-256 kullanılır; aynı dosya birden çok kez depolanmaz. S3 yazımı ve HEAD doğrulamasından sonra veritabanı kaydı tamamlanır. Veritabanı işlemi başarısız olursa depoda referansı olmayan bir nesne kalabilir; kullanıcıya yayımlanmaz.

Marka ve üretici parça kodu birlikte doğrulanır. Tedarikçi önekleri yalnızca açıkça tanımlı markalarda çıkarılır. Sadece OEM eşleşmesi farklı markalı ürünün görselini, özelliklerini veya araç listesini aktarmak için yeterli değildir. OEM ve muadil parça kodları ayrı alanlardır.

## Kaynakların durumu

Çalışan kaynaklar: spareto (`spareto-collect`), yedek geçiş (`enrichment-fallback`: spareto `not_found`/`review` kayıtları ve görsel tamamlama) ve parts2world (`p2w-collect`, `p2w-catalog-import`). Hepsi AWS ECS'te koşar; bkz. [Zenginleştirme nerede koşar](#zenginleştirme-nerede-koşar).

**Trodo: durduruldu** (29 Kasım 2026, sahip kararı). Mevcut Trodo kayıtları, kategori ağacı ve tip sözlüğü veride kalır ve sunulur; yeni koşu açılmaz. Trodo kayıtlarındaki `oem_reference` eşleşmesi, kaynağın `oem=1` satırının tedarikçi OEM'iyle tam eşleşmesidir.

**otoparcasan.com: durduruldu** (29 Kasım 2026, sahip kararı, #1492). Mevcut kayıtlar kalır; kimlik `matchesEnrichment` + `product_enrichment_shared.donor_master_brand` ile doğrulanır (#236).

Yönetim takibi: `/yonetim/urun-verileri` (yönetici girişi gerekir).

## Yedekleme

Görseller S3 kovasındadır; yedekleme/sürümleme kova düzeyindedir (infra reposu). Veritabanı yedeği tek başına görselleri içermez. VPS tarama veritabanının yedeği ve geri yüklemesi için "Yedek ve geri yükleme (#1545, #1648)" maddesine bakın.

## Medya temizliği

Hiçbir yerden başvurulmayan `product_media_objects` satırlarını ve kovadaki nesnelerini `npm run media:gc` toplar (#597). Başvuru sayılanlar: `product_media_objects`'e giden her foreign key (çalışma anında `pg_constraint`'ten okunur; `db/*.sql`'de olmayan eski tablolar da korunur) ile FK'siz kopyalar `product_enrichment_shared_links.image_id` ve `enrichment_product_states.image_id`. FK'siz, tanınmayan bir `*image_id` / `*media_id` uuid kolonu varsa komut hiçbir şey silmeden durur. Kova hiç listelenmez; yalnız silinen satırın anahtarı silinir (kovada medya dışı anahtarlar da olabilir).

```sh
npm run media:gc                                  # dry run: aday sayısı, bayt, klasör dökümü, ilk 20 anahtar (JSON)
npm run media:gc -- --apply                       # siler
npm run media:gc -- --min-age-days=14 --limit=500 --batch=200 --max-share=0.2
```

- **Yaş eşiği:** varsayılan 7 gün (en az 1). Yaş `GREATEST(created_at, stored_at)`: bir içe aktarma var olan görseli yeniden kaydettiğinde `stored_at` güncellenir, başvurusu yazılana kadar satır genç kalır.
- **Güvenlik sınırları:** adaylar toplamın `--max-share` oranını (varsayılan 0,2) aşarsa `--apply` reddedilir. Aynı anda tek koşu (advisory lock `20261001, 10`). Her parti önce satırları siler (FK ve koşullar yeniden denetlenir), sonra nesneleri siler, kova onaylayınca commit eder; kova silemediği nesnelerin satırlarını bırakır ve komut hata ile durur. Seçimden sonra başvuru alan satır kalır (`becameReferenced`); başka bir işlemin 5 sn'den uzun tuttuğu satır da kalır (`locked`).
- **Kova tek veritabanına aittir:** komut, kovadaki nesnelere yalnız bu veritabanının satırları başvurur varsayımıyla siler. Çıktıdaki `database` ve `bucket` alanlarının doğru çifti gösterdiğini kontrol edin; iki veritabanının paylaştığı kovada koşmayın.
- **Merge sonrası:** her ortamda önce `npm run db:setup` (AWS'de `release-aws` ile gelen kurulum) koşmalıdır; `stored_at` kolonu olmadan görsel yazımı `42703` (kolon yok) hatası verir.
- **Her ortamda ayrı koşu:** medya id'leri ortamlar arasında farklıdır; dev ve canlı ortamda ayrı koşulur. AWS'de operations görevi olarak: `node --conditions=react-server --import tsx scripts/media-gc.ts [--apply]` (`.env.local` yok, ortam değişkenleri görevden gelir).
- **Toplayıcılarla birlikte:** zenginleştirme zamanlamaları çalışırken de güvenle koşar: `GREATEST(created_at, stored_at)` üzerindeki en düşük yaş eşiği ve `storeProductImageBytes` içindeki yeniden denetim, yeni yazılan nesnenin silinmesini önler.
- **Yetki:** operations görev rolüne kovada `s3:DeleteObject` verilmelidir (infra reposu). Kova sürümlemesi açıksa silme yalnız delete marker bırakır; eski sürümler yaşam döngüsü kuralıyla temizlenmelidir.

## Ürün–araç kataloğu bağlantıları

`product_vehicle_fitments`, kaynak araç satırını `supplier_item_id` ve `source_index` ile saklar. Eşleşen satırdaki `vehicle_type_id`, gerçek `vehicle_types.id` kaydına foreign key ile bağlıdır; marka ve model `vehicle_types → vehicle_models → vehicle_brands` ilişkisi üzerinden okunur. Aynı araç farklı ürünlere bağlanabilir. Kaynak motor kodları ve diğer ham değerler `source_vehicle` içinde korunur.

```sh
npm run fitment:rebuild
npm run test:fitment
npm run test:fitment-rebuild
npm run verify:fitment
npm run verify:fitment -- --drift-only
```

`fitment:rebuild` tabloyu idempotent biçimde kurar ve argümansız çalıştırıldığında mevcut tüm ürünleri sınırlı biçimde (#1523) yeniden eşleştirir: ürünler `supplier_item_id` sırasıyla ≤500 ürün ve ≤4 MB saklanan (sıkıştırılmış) payload'lık gruplar halinde gezilir, her grup kendi kısa transaction'ında ve advisory lock altındadır, yalnız uyumu değişen ürünün satırları yeniden yazılır (değişmeyen ürüne ifade çalışmaz, kuyruğa girmez). Bellek payload boyutundan bağımsızdır (yerelde ~494 MB, ~125 sn). Bayraklar: `--dry-run` salt-okunur ve kilitsizdir (salt-okunur rolle de çalışır), neyin değişeceğini raporlar; `--after=<uuid>` önceki koşunun `lastId` değerinden devam eder. Çıktı özet JSON'dur: `mode` (`bounded`), `dryRun`, `scanned`, `changed`, `unchanged`, `invalid` (ilk 20 kimlik), `invalidCount`, `vanished`, `counts`, `lastId`, `batches`, `sourceFallbacks`, `peakRssMb`, `revision`; 20 grupta bir ilerleme satırı yazılır. Payload'ı geçersiz (ya da `vehicles` anahtarı olmayan) ürün atlanır ve uyumlarına dokunulmaz; koşu sonunda çıkış kodu 1 olur. Koşu sırasında araç kataloğu değişirse koşu durur ve baştan yapılır. Bilinmeyen argüman hata verir. Ürün veya kaynak verisini değiştirmez. `enrichment:prepare` de bağlantı tablosunu hazırlar. Kurulumdan sonra `enrichment:import` her ürünün kaynak verisini ve bağlantılarını aynı transaction içinde günceller. Eski araç satırları kaldırılır; tekrar aktarım çoğaltma yapmaz. Bayraksız `db:vehicles` de araç ağacını kısa bir transaction'da commit eder, ardından aynı sınırlı yeniden kurulumu çalıştırır (ağaç ve uyum artık atomik değildir; yeniden kurulum başarısız olursa ağaç kalır ve `rebuild-product-fitments.ts` yeniden koşulur). Ürün ve araç aktarımları ortak advisory lock sırasıyla çalışır; eşzamanlı işlemler en çok bir grup kadar sıraya girer.

Bağlantılar yalnız ürün payload'ındaki `vehicles`, araç kataloğu ve `FITMENT_MATCHER_VERSION`'dan türetilir. Bu yüzden tam yeniden kurulum nadiren gerekir: eşleştirici sürümü değişince argümansız `fitment:rebuild` çalıştırılır, araç kataloğu aktarımı (`db:vehicles`) tümünü zaten yeniden hesaplar. Emin değilseniz `npm run verify:fitment` ile denetleyip argümansız `npm run fitment:rebuild` çalıştırın. AWS'de araç ağacı `import-vehicles.ts --tree-only` ile gider; ardından operations görevinde `rebuild-product-fitments.ts --dry-run` ve bayraksız koşu çalıştırılır ([docs/vehicle-catalog.md](vehicle-catalog.md#awsye-aktarım-1509), #1523).

Sonraki yazımların kendiliğinden onaramadığı durum, bağlantısı payload'ından geri kalmış ve sonraki yazımlarda gelmeyen üründür (ör. bağlantıları kurulmadan yarıda kalmış bir içe aktarma). `verify:fitment` önce salt-okunur bir sapma denetimi yapar: `payload->'vehicles'` uzunluğu `product_vehicle_fitments` satır sayısından farklı olan zenginleştirmeleri sayar ve ilk 20 kimliği yazar, sapma varsa hata ile çıkar. `--drift-only` yalnız bu denetimi koşar (yerelde ~9,3M satırda ~2-4 sn; AWS'de operations görevi olarak `node --import tsx scripts/verify-product-fitments.ts --drift-only`); bayraksız çalıştırma diğer denetimleri de yapar, bunlar satır kilidi alır, geri alınan bir transaction içinde yazar ve `VERIFY_URL`'den bir ürün sayfası okur. Sayı denetimi aynı uzunlukta ama farklı içerikli bir payload'ı yakalamaz; o durum bayraksız çalıştırmadaki "stale source links" denetimindedir.

- **Başarısız ya da yarıda kalan bir `enrichment:import`'tan sonra** `npm run verify:fitment -- --drift-only` çalıştırın; sapma bildirirse argümansız `npm run fitment:rebuild` koşun.

`strict-v1`: büyük/küçük harf, aksan, boşluk ve katalog marka gösterim adı farkları normalize edilir. Model/kasa, motor adı, yakıt, cm³, PS/hp, kW ve üretim başlangıç/bitiş ayları birlikte eşleşmelidir. Motor adı kaynak metnindeki motor kodlarından ayrılarak karşılaştırılır; xDrive/4motion gibi uzun varyant adları önceliklidir. Birden fazla aynı aday varsa otomatik bağlantı kurulmaz. Motor kodları katalogda bulunmadığı için ayrıca doğrulanamaz. Bu bağlantı kaynak uyumluluk listesini yerel katalogla ilişkilendirir; üretici onayı anlamına gelmez.

Eşleşmeyen satırlar silinmez: `model_missing`, `attributes_missing`, `dates_differ`, `engine_name_differs` veya `ambiguous` durumuyla saklanır. Tarih farkları, yaklaşık ad eşleştirmeleri ve elle incelenmiş model takma adları otomatik olarak kabul edilmez. Ürün sayfası bağlı satırların marka/model ve teknik değerlerini katalogdan okur; diğer satırları “Kaynak kaydı” olarak gösterir. Kaynak gözlemi artık ürün payload'ıyla aynı değilse eski bağlantı gösterilmez. Garajdaki tip kimliği bağlı listede yer alıyorsa sayfada bu bilgi belirtilir.

`strict-v3` (#231) iki istisna ekler; diğer kurallar aynen geçerlidir:

- **Türkçe model adları.** Kaynaktaki model adı katalogda yoksa Türkçe seri ve gövde adları TecDoc İngilizcesine çevrilip tekrar aranır: `C-SERISI`→`C-CLASS`, `Station wagon`→`Estate`, `Sedan`→`Saloon`, `Cabrio`→`Convertible`, `Panelvan/Van`→`Van`, `Minibüs/Otobüs`→`Bus`, `Platform şasi`→`Platform/Chassis`, `Kasa/büyük limuzin`→`Box Body/MPV`, `Kombi van`→`Estate Van`, `Pick-up`→`Pickup`. Bazı katalog adlarında Türkçe kalıp durduğu için (`MEGANE I Kombi van (KA_)`) önce verilen ad denenir.
- **Açık bitiş tarihi.** Tam tarih eşleşmesi yoksa ve kaynak üretimi süren (bitişi boş) bir araç bildiriyorsa, başlangıç ayı aynı ve kataloğa göre üretimi kapanmış tipler aday olur. Öznitelik, motor adı ve tekillik kuralları değişmez: birden çok aday `ambiguous` kalır. Kaynak kapalı, katalog açık durumu eşleşmez.

`strict-v4` (#1966) iki gevşetme daha ekler; model, cm³, kW, tarih, motor adı ve tekillik kuralları değişmez:

- **Boş yakıt.** Kaynak yakıtı boş bırakmışsa (spareto, otoparcasan) her katalog yakıtı aday olur. Aynı ad ve değerlerde iki yakıt kalırsa `ambiguous` kalır; kaynak bir yakıt bildiriyorsa hâlâ birebir uymalıdır.
- **PS yuvarlaması.** PS kW'tan türetilir ve kaynaklar farklı yuvarlar (VW Polo V 1.4 (6R1): kaynak 63 kW / 85 PS, katalog 63 kW / 86 hp). kW aynıysa önce PS'i birebir tutan tip seçilir, yoksa bir PS fark kabul edilir; iki PS ve üzeri fark ya da farklı kW eşleşmez.

19.12.2026 canlı ölçümü (salt-okunur): 341.442 `attributes_missing` bağlantının 246.918'inde kaynak yakıtı boştu. Katalog CSV'sine karşı benzetimde iki kural birlikte ~34.500 bağlantı ekliyor (yalnız boş yakıt 1.132, yalnız PS ±1 20.082).

15.10.2026'da tüm bağlantılar `rebuild-product-fitments` ile yeniden hesaplandı. Sonuç: otoparcasan satırlarında eşleşme %49,9'dan %90,7'ye (+1.601), Trodo'da 569.705'ten 569.898'e (+193) çıktı.

Tekrar veri çekerken mevcut `enrichmentImportSchema` formatını kullanın: model adı marka ve kasa koduyla birlikte; motor bilgisi ayrı `engineAndCodes`; `kw`, `ps`, `cc` sayısal; tarihler `MM/YYYY`, bilinmeyen bitiş `null`. Yalnızca model adları bulunan ürünlerde motor/type bağlantısı kurulmaz; ayrıntılı `vehicles` satırları geldiğinde otomatik olarak değerlendirilir.

## Zenginleştirme nerede koşar

> Zenginleştirme AWS ECS zamanlamalarıyla koşar ve doğrudan canlı veritabanına yazar: `spareto-collect` (saatlik), `enrichment-fallback` (her saat :15), `p2w-collect` (30 dakikada bir), `p2w-catalog-import` (6 saatte bir, :30 UTC). Zamanlamalar getirbakim-infra `lib/stacks/app-stack.ts` içindedir. Mac'te işçi, launchd işi ya da yerel katalog veritabanı yoktur (#1567, #1568); Mac → AWS `storefront:sync` paket aktarımı #1628 ile kaldırıldı.

Ayrıntılar için bkz. [AWS'te çalıştırma (#1567)](#awste-çalıştırma-1567) ve [spareto ve yedek geçiş AWS'te (#1567)](#spareto-ve-yedek-geçiş-awste-1567).

Türetilmiş tablolar (paylaşılan bağlantılar, araç uyumları, durum tabloları) veritabanı tetikleyicileri ve kuyruklarıyla, `enrichment-states.ts` senkronu ve `rebuild-product-fitments.ts` ile doldurulur; ayrıca aktarılacak bir tablo yoktur.

### AWS'de açıklama uyumluluğu görevi (#562)

`product_model_fitments` canlıda yalnız canlının kendi türetmesiyle güncellenir. Görev, `PRODUCTION_DESCRIPTION_FITMENTS_ENABLED` açıkken (varsayılan kapalı) her gün 06:15'te (İstanbul) `node --import tsx scripts/description-fitments.ts derive` koşar; komut sunucuya özel modül içermez, `--conditions=react-server` gerekmez. Elle koşmak için getirbakim-infra'dan:

```bash
./scripts/run-task.sh production -- node --import tsx scripts/description-fitments.ts derive --dry-run
```

Türetme yalnız kullanılabilir zenginleştirmesi olmayan (paylaşılan zenginleştirmesi `complete` değil ve araç listelemiyor) canlı (`presence='present'`) Dinamik ürünlerinin açıklamasını okur. **Kullanılabilir zenginleştirmesi olan Dinamik ürünlerinin saklı satırları, `presence` ne olursa olsun korunur (#1370):** silinmez, güncellenmez, `kept` olarak sayılır. Bu satırlar ürün zenginleşmeden önce türetilmişti; `storefront_description_fits` zenginleştirilmiş ürünleri dışlamaz ve marka/model sayfaları, kategori sayıları, site haritaları ve ilgili öneriler onu motor uyumlarıyla (`storefront_model_fits` / `storefront_make_fits`) birleştirir. Zenginleştirmenin araçları her zaman katalog modellerine bağlanmaz: yerelde bu ürünlerin 349.491 açıklama satırının 122.446 (ürün, model) çifti (%35) motor uyumlarında yok, 63.703 üründen 9.130'unun hiç motor uyumu yok. Satırları silmek bu ürünleri o model sayfalarından (9.130'unu tüm marka/model sayfalarından, kategori sayılarından ve site haritalarından) düşürürdü; canlıdaki ilk `--dry-run` (2026-11-25) bu yüzden 1.372.559 satırın 366.114'ünü (%26,7) silmek isteyip silme korumasına takıldı. Bir listeyi kaçıran (`pending_missing`, sonra `inactive`) zenginleştirilmiş ürünün satırları da korunur: korunan ürün hiç yeniden türetilmediği için, silinseydi ürün geri geldiğinde satırları da geri gelmezdi (yerelde 2026-11-25: 129 `inactive` ürün, 603 satır). Diğer her saklı satır türetmede yoksa silinir: modelleri değişen ürünler, Dinamik'ten çıkan zenginleştirmesiz ürünler (yeniden `present` olunca tekrar türetilir), Dinamik olmayan ürünler ve açıklaması boşalan ürünler. Türetme ve senkron korunan kümeyi koşunun başında bir kez, tek bir sorgudan işlemin geçici `description_fitments_keep` tablosuna yüklenmiş haliyle okur: hiçbir ürün hem türetilip hem korunmaz. Yüklemeden sonra gelen bir zenginleştirme sonraki koşudan itibaren sayılır; bu koşu ürünü zenginleştirmesiz olarak türetir. Ürün koşular arasında zenginleşirse satırları olduğu gibi korunur, yeni açıklamasından satır türetilmez; zenginleştirmesi kullanılamaz hale gelirse yeniden türetilir.

Çıktı tek satır JSON'dur (`job`, `status`, `seconds`, `items`, `statuses`, `rows`, `existing`, `diff`, `written`, `top`). Çıkış kodları: `0` tamam, `1` hata, `2` koruma reddetti, `3` başka bir derive kilidi tutuyor (`pg_try_advisory_xact_lock(20261106,1)`), `64` hatalı kullanım. Koruma yazmadan önce durdurur: araç model kataloğu boşsa, okunacak Dinamik ürünü yoksa, ya da tabloda en az 1000 satır varken yazmadan sonra kalacak satırlar (türetilen + korunan, `rows + diff.kept`) saklı satırların %70'inin altına düşüyorsa veya silinen satırlar (`diff.deleted`; korunan satırlar silme sayılmaz) saklı satırların %10'unu aşıyorsa (yeni satırlar toplamı korusa da; yarım kalmış bir Dinamik durumu tabloyu boşaltmasın). Daralma ya da silme gerçekten bekleniyorsa fark incelendikten sonra bir kez `--allow-shrink` ile koşulur. `--dry-run` aynı farkı (`diff`: `inserted`/`updated`/`deleted`/`unchanged`/`kept`) geri alınan bir işlemde hesaplar; iki korumadan birine takılan koşu da farkı inceleme için yazar. Saklı satırlar `deleted + kept + updated + unchanged`, yazmadan sonraki tablo `rows + kept` satırdır. İşlem `lock_timeout=10s`, `statement_timeout=15min` ile sınırlıdır. Canlıda 30 günü aşkın süredir koşmadığı için ilk koşu önce `--dry-run` olur. Yerelde (canlıyla aynı 1.372.559 saklı satır) bu kuralla `--dry-run` (2026-11-25): `rows` 1.062.439, `inserted` 56.361, `updated` 5.845, `deleted` 16.387 (%1,2), `unchanged` 1.000.233, `kept` 350.094 (349.491'i `present`, 603'ü `inactive` ürünlerin); korumalar geçer, `--allow-shrink` gerekmez. Büyük bir koşu `product_model_fitments` tetikleyicileriyle 20.000'den fazla bağlantı senkronu satırı kuyruğa yazar: arka plan senkronu paylaşım bağlantılarını tümden yeniden kurar (~10–20 sn, okuyanlar bu sürede eski satırları görür) ve liste sayacını ilerletir. Büyük bir fark IndexNow'da gün başına `INDEXNOW_MAX_URLS` (varsayılan 50.000) ile birkaç güne yayılır.


## Parça tipi → kategori sözlüğü (#851)

Kendi kategorisi olmayan kaynaklar (spareto, parts2world) kategoriyi parça tipinden alır. Trodo ürün adı
"<parça tipi> <marka> <parça no>" biçimindedir (ör. "Sensor, coolant temperature AUTLOG AS2078"); diğer kaynaklar aynı
TecDoc tip adlarını kullanır. `product_type_categories` tablosu her tip slug'ı (`sensor-coolant-temperature`) için
Trodo kategorilerini, kaç üründe görüldüğünü (`support`) ve tipin toplam ürün sayısını (`total`) tutar. Sözlük Trodo ham
ürün API önbelleği ile kategorili Trodo zenginleştirmelerinden ürün slug'ı başına tekil olarak öğrenilir; ağaçta olmayan
kategori kimlikleri atlanır, ad değil `category_id` kullanılır.

- Eşikler: bir kategori, tipin ürünlerinin en az 0,8'inde ve en az 2 üründe görülmüşse tipe yazılır; eşiği geçen her
  kategori yazılır (bir tip birden çok kategoride olabilir). Değerler `type-categories.ts` içindeki
  `DEFAULT_MIN_SHARE` / `DEFAULT_MIN_SUPPORT` sabitleridir; işçi ve yazan backfill yalnız bunları kullanır. Farklı eşikler
  (`--min-share`, `--min-support`) yalnız `--dry-run` ile denenebilir; aksi halde yazılan kategoriler ürünler yeniden
  toplandıkça işçinin eşikleriyle geri değişirdi. Eşik değişecekse sabit değiştirilir.
- Eşleştirme yalnız tam tip adıyla yapılır; "-1" gibi sayısal kuyruk bir kez atılarak, sonra yalnız son kelimenin
  tekil/çoğul farkı (`v-ribbed-belts` → `v-ribbed-belt`; `glass`, `gas`, `chassis` gibi kelimeler hariç) denenir. Farklı
  kategorilere düşen çoğul katlamaları belirsiz sayılır. Sonek/alt dize eşleşmesi yoktur
  (`water-pump-and-timing-belt-set` bir `timing-belt-set` değildir; bu tip artık küratörlü listede
  `water-pump-timing-belt-set`'in takma adıdır, aşağıdaki #860 bölümü).
- spareto işçisi sözlüğü açılışta yükler ve ürün sayfasındaki parça adının kategorilerini `payload.categories` içine
  yazar. Her yazım `product_source_categories`'i yeniden kurduğu için bu şarttır; kategorisiz yeniden toplama backfill'i silerdi.
  Tablo yoksa (şema güncellenmemiş veritabanı) veya sözlük boşsa işçi bir satır uyarı basar ve kategorisiz devam eder.
- Mağaza sözleşmesi değişmez: kategoriler yine `source: 'trodo'` olarak saklanır. Liste/kategori sayfası, kategori
  ağacı sayıları ve sitemap otomatik kategoriyi yalnız `exact_part` / donör-OEM eşleşmelerinde kullanır; ilgili ürün
  önerileri (`related-suggestions.ts`) ve bakım seti (`maintenance-kit.server.ts`) eşleşme türüne bakmaz.

Komutlar (`npm run enrichment:categories -- <komut>`):

- `learn-types` sözlüğü yeniden öğrenir (tek işlemde `source='trodo'` satırlarını siler ve yeniden yazar).
- `backfill-types --source spareto [--dry-run [--min-share N] [--min-support N]]` mevcut spareto zenginleştirmelerine
  URL'deki tipten kategori yazar; sayıları ve en sık 50 eşleşmeyen tipi basar. `--dry-run` yalnız okur. Kategorisi
  değişmeyen satıra dokunulmaz; `imported_at` yalnız değişenlerde ilerler, kaynak URL'si değişmiş satır atlanır. URL'sinden
  tip çıkarılamayan satır (`noType`) yalnız sayılır, işçinin sayfa adından yazdığı kategoriler korunur.
- `report-types [--min-share] [--min-support]` eşiklerde sözlük boyutunu ve dışarıda kalan tipleri gösterir.
- `report-unmapped`, `check-aliases`: küratörlü liste (#860, aşağıda). `backfill-types` çıktısındaki `curated`, küratörlü
  listeyle eşlenen kayıtları sayar.

Backfill sonrası yeniden kurma gerekmez: kategori listeleri `product_source_categories`'i canlı okur (yalnız süreç içi
10 dakikalık önbellek var). 16 Kasım 2026 yerel ölçümü: 14.177 Trodo ürününden 660 tip; spareto'nun 36.332 kaydının
`--min-support 2` ile %92,7'si (33.691), `--min-support 1` ile %94,0'ı (34.165) kategori alıyor; çoğul katlama 15 kayıt ekliyor.
URL'den tip çıkarılamayan 86 kayıt vardı (A.B.S. `ab-s-…`, CONTINENTAL CTAM `contitech-…`); #860'tan beri bu ön ekler
ve MAHLE'nin `mahle-original-…` ön eki `sparetoTypeFromUrl`'de markaya özel tanımlıdır.

**İlk backfill'in etkisi (tek seferlik):** backfill hedef veritabanına doğrudan yazar; `imported_at` ilerler ve yalnız ana sayfadaki "son zenginleştirilen" rafını (`home.ts`, `imported_at DESC`), IndexNow parmak izlerini ve sitemap `lastmod` değerlerini etkiler (spareto ≈33,7 bin kayıt, geçici olarak raf son backfill partisinden dolar). Backfill'i izlenebilecek bir aralıkta koşun. `--hold` ve `release-categories` kaldırıldı (#1650): bekletme kategorileri gizlemiyordu (listeler `product_source_categories`'i canlı okur), `release-categories` ise kaynağın tüm kategorili kayıtlarını (≈150 bin) yeniden duyuruyordu; bu yalnız kaldırılan `storefront:sync` (#1628) için gerekliydi. İnceleme adımı `--dry-run`'dır.

`db:setup` boş tabloyu kurar. Birleştirmeden sonra hedef veritabanında: `learn-types` → `backfill-types --source spareto --dry-run` →
`backfill-types --source spareto` → tekrar koşunca `changed: 0`. spareto işçisi tabloyu okuduğu için şema
(`db:setup` veya ilk `enrichment:categories` komutu) işçiden önce güncellenmelidir.

### Küratörlü tip eşlemeleri (#860)

Öğrenilmiş sözlüğün eşleyemediği uzun kuyruk (eşanlamlılar ve Trodo'nun hiç görmediği tipler) elle tutulan, sürümlü bir
listeyle kapatılır: `src/modules/enrichment/type-aliases.ts` (`typeAliases`). Her kayıt bir tip slug'ı ve kısa bir
gerekçe notu (`note`) taşır; iki tür vardır:

- **Takma ad** (`alias`): aynı parçanın başka adı; hedef, eşikleri geçmiş öğrenilmiş bir tiptir ve kategorilerini ondan
  alır (`oxygen-sensor` → `lambda-sensor`, `multi-belt` → `v-ribbed-belt`).
- **Elle kategori** (`categories`): Trodo'nun hiç görmediği tip için `{id, name}` listesi; `name`
  `source_categories.name` ile birebir aynı olmalıdır (yanlış kimlik böyle yakalanır).

**Arama sırası** (`typeMatch` / `categoriesForType`): `override: true` kayıtlar → öğrenilmiş tam tip → sayısal kuyruk
("-1") atılmış öğrenilmiş tip → küratörlü liste (tam, sonra kuyruksuz) → öğrenilmiş çoğul katlama → boş. Öğrenilmiş veri
kazanır: öğrenilmiş bir tiple çakışan küratörlü kayıt `override` olmadıkça uygulanmaz ve `redundant` olarak raporlanır
(hata değil). Başlangıç listesinde `override` yoktur. Sonek eşleşmesi burada da yoktur.

**Doğrulama** (hepsi birlikte listelenir): bilinmeyen kategori kimliği, kimlik/ad uyuşmazlığı, hedefi öğrenilmiş tip
olmayan takma ad, takma ad zinciri (hedef de küratörlü), yinelenen tip, slug olmayan tip, boş kategori listesi.
`check-aliases`, `learn-types` (yeniden öğrenmeden sonra; öğrenme geri alınmaz) ve `backfill-types` katıdır: sorun
varsa hata/çıkış kodu 1. İstisna: `backfill-types --dry-run` özel `--min-share`/`--min-support` ile koşarsa takma ad
hedefi o eşikte kabul edilmemiş olabilir; o zaman uyarıp kaydı atlar (varsayılan eşikler katı kalır). İşçiler (spareto, parts2world) liste yüzünden durmaz: tek satırlık bir uyarıyla sorunlu
kayıtları atlar, geçerlileri uygular. Öğrenilmiş sözlük boşsa liste de uygulanmaz.

Komutlar (`npm run enrichment:categories -- <komut>`; ikisi de yalnız okur ve şema dosyasını uygulamaz):

- `report-unmapped [--source spareto|parts2world|all] [--limit 80] [--json]`: kaynak başına `rows`, `noType`,
  `learned`, `curated`, `unmapped` (spareto kayıtları, parts2world kayıtları ve saklanan parts2world makale adları
  — `parts2worldArticles`); sonra en sık eşleşmeyen tipler (spareto / parts2world kayıt / makale sayısı) ve en çok 3
  öneri: kelime örtüşmesi (Jaccard; son kelime tekilleştirilir, `and/for/of/the/system/kit/set` atılır) en yüksek
  öğrenilmiş tipler ve Trodo yaprak kategorileri. Öneriler yalnız yardımcıdır.
- `check-aliases`: listeyi öğrenilmiş sözlüğe ve ağaca karşı doğrular; `applied`, `redundant`, `resolvedWithout`
  (öğrenilmiş tipin sayısal kuyruk ya da çoğul katlamayla zaten eşlediği kayıtlar; bilgi, hata değil) ve `problems` basar.

**Listeyi büyütme:** `report-unmapped` → tipin gerçekten tek anlamlı olduğunu (Trodo'da aynı parçanın kategorisi, birkaç
ürün adı) kontrol edin → kaydı notuyla ekleyin → `check-aliases` → `npm run test:type-categories` →
`backfill-types --dry-run` ile `curated` sayısına bakın. Belirsiz tipler ve Trodo'nun kendi kategorisi olmayan setler
eşlenmeden kalır. Bilinçli olarak eklenmeyenler (tip adı altında karışık ürünler var):

- `fuse`: Trodo ağacında sigorta kategorisi yok. `bulb`: ampulün yeri (far, sinyal, sis…) adda yok, kategori belirsiz.
- `sway-bar-suspension`: 5 üründen bir kısmı DELPHI salıncak ve burçları, stabilizatör değil.
- `bulb-fog-light`: 14 üründen en az 6'sı H4 far ampulü.
- `mounting-stabilizer-coupling-rod`: 18 üründen ~11'i stabilizatör burcu, yalnız 4'ü gerçek z-rot.
- `trim-protection-strip-wing`: 6 üründen 4'ü FAST basamak/tampon parçası.
- `goods-to-assign`: spareto'nun "atanacak ürün" yer tutucusu, parça tipi değil.
- #1299'da bakılıp eklenmeyenler:
  - Karışık ürünler: `cylinder-head` (silindir kapağı, kapak contası ve üst takım conta), `repair-kit-manual-transmission`
    (çoğu şanzıman rulmanı, bir kısmı vites mekanizması), `spring-seat` (amortisör takozu, yay tablası, get lastiği),
    `repair-kit-control-arm` (salıncak, denge kolu, tamir takımı), `link-set-wheel-suspension`, `tie-bar-bush`
    (viraj demiri ve salıncak burcu, braket), `mounting-transfer-case` (motor/şanzıman takozu, diferansiyel burcu),
    `engine-cover` (motor üst kapağı ve alt muhafaza), `trim-protective-strip-bumper` (tampon bandı, panel köşesi,
    çamurluk bakaliti), `gear-lever-gaiter` (körük ve topuz), `cap-radiator` (radyatör ve yedek su deposu kapağı),
    `gasket-housing-cover-crankcase` (yan kapak ve yağ pompası contası), `bearing-wheel-bearing-housing` (adı
    rulman yuvası, ürünler salıncak/torsiyon burcu), `solenoid-valve` ve `solenoid-valve-shift-cylinder` (şanzıman,
    dorse, motor freni valfleri), `multifunctional-relay`, `relay-main-current` (röleler; tek bir kategori yok).
  - Trodo'da uygun kategori yok: `control-unit-glow-time` (kızdırma rölesi), `switch-unit-ignition-system` (ateşleme
    modülü), `lift-point-pad-jack` (kriko takozu), `low-temperature-cooler-charge-air-cooler` (turbo devresi su
    radyatörü), `valve-spring`, `panelling-mudguard` (çamurluk davlumbazı; `mudguard` paçalık),
    `oil-jet-piston-underside-cooling` (piston yağlama memesi), `air-dryer-cartridge-compressed-air-system` (ağır
    vasıta hava kurutucu; Klima kurutucuları değil).
  - Konumu belli olmayan ampuller (`bulb-cornering-light`, `bulb-interior-light`, `bulb-boot-interior-light`,
    `bulb-auxiliary-stop-light`): Trodo'da yalnız far, sis ve sinyal ampulü kategorileri var.

**Ölçüm (17 Kasım 2026, yerel, yalnız okuma):** başlangıç listesi 93 kayıt (33 takma ad, 60 elle). spareto 36.908
kaydın eşlenen payı %92,7 → %96,4 (öğrenilmiş 34.225 → 34.406, küratörlü 1.188; eşleşmeyen 2.596 → 1.312; tipsiz
87 → 2, marka ön ekleri sayesinde). parts2world tipli kayıtlarda %91,5 → %96,4 (1.437 tipli kaydın 70'i küratörlü),
saklanan makale adlarında %90,2 → %95,9 (1.091 makalenin 62'si; `fetch-types` sürerken).

**#1299 genişletmesi (22 Kasım 2026, yerel, `backfill-types --dry-run`):** 102 kayıt eklendi (57 takma ad, 45 elle;
liste 195 kayıt). spareto: eşlenen 53.435 → 53.866, küratörlü 1.626 → 1.997, eşleşmeyen tip 784 → 736, değişecek
kayıt 370. parts2world: eşlenen 91.236 → 94.675, küratörlü 4.125 → 7.297, eşleşmeyen tip 584 → 505, değişecek kayıt
3.162. `water-recirculation-pump-parking-heater` Trodo'nun `water-pump-parking-heater` (Park ısıtıcıları) tipine
bağlanmadı: 54 ürünün hepsi motorun ilave su pompası, bu yüzden Su pompaları.

**Operasyon:** Liste koddadır. Sürümden sonra hedef veritabanında:
`check-aliases` → `backfill-types --source spareto --dry-run` ve `--source parts2world --dry-run` (`changed` sayısına bakın) → aynı komutlar `--dry-run` olmadan. `imported_at` yalnız kategorisi değişen kayıtlarda ilerler.

### parts2world parça tipleri (#852)

parts2world `article-info` yanıtı makalenin TecDoc genel makale adını `data.spareInfo` içinde verir ("V-ribbed Belt",
"Control/Trailing Arm, wheel suspension"; her zaman İngilizce). Bu ad `typeSlug` ile aynı sözlükten eşlenir.

- `parts2world_article_types`: makale başına (`article_id`, `link_id`) yanıtın
  markası, parça numarası ve `spare_info`'su. Satırı olmayan makale henüz sorulmamış demektir (tablo aynı zamanda
  kaldığı yeri tutar). `spare_info` NULL = yanıt geldi ama ad/makale yok; `--retry` olmadan yeniden sorulmaz.
- `collect` her yanıtta adı tabloya yazar (kimlik kontrolünden önce; makalenin kendi bilgisi) ve sözlükteki
  kategorileri pakete koyar (`· kategori N`). Her yazım `product_source_categories`'i yeniden kurduğu için şarttır.
  Tablo yoksa bir kez uyarır ve o koşu boyunca adları saklamadan devam eder.
- `enrichment:parts2world -- fetch-types [--limit N] [--retry] [--uncategorized]` eski kayıtların makalelerini yeniden sorar ve
  yalnız adı saklar; zenginleştirmeye, görsele, deneme kayıtlarına dokunmaz. Varsayılan 50 makale, marka kümelenmesin
  diye karma sırayla. `--uncategorized` (#1749) yalnız kategorisiz kayıtların, crawl kataloğunun da adını vermediği
  makalelerini sorar (üretimde ~154 bin yerine ~36 bin); koşu `collect` kilitlerini tuttuğu için büyük işler
  `--limit` ile partilere bölünür, aralarda `collect` çalışır. Sonunda `remainingBefore`, `named`, `noArticle`, `errors`, `rowsCovered` (adı alınan makalelerin
  kayıt sayısı), `mapped`/`mappedShare` (sözlükte karşılığı olanlar; kimlik kontrolünden önceki tahmin) ve sözlükte
  olmayan en sık 50 adı basar. 404, boş yanıt (`noArticle`) ve şemaya uymayan yanıt (`invalid`) kalıcı sayılır ve adsız
  satır olarak yazılır (`--retry` yeniden sorar); adı olan satır adsız bir yanıtla ezilmez. HTTP 403/429/503'te durur
  (çıkış kodu 2); ağ/5xx gibi geçici hatalar yazılmaz, sonraki koşuda yeniden denenir; art arda 10 geçici hatada koşu
  durur (çıkış kodu 2), iki kilit saatlerce tutulmaz.
- Kategorileri `enrichment:categories -- backfill-types --source parts2world [--dry-run]` yazar. Tip yalnız saklanan
  yanıtın markası ve parça numarası kaydın `manufacturer` / `manufacturer_part_number`'ı ile aynıysa sayılır; değilse
  veya ad yoksa satır `noType` olarak sayılır ve dokunulmaz. OE numarasıyla eşleşen kayıtlar (`oem_reference`, ≈%45)
  tipi OE'yi listeleyen makaleden alır (aynı OE = aynı parça tipi); bu, #422'deki "diğer makalenin verisi atılır"
  kuralına bilinçli bir istisnadır.
- Saklanan yanıtta ad yoksa (ya da makale hiç sorulmadıysa) tip crawl kataloğundan (`parts2world.articles.spare_info`,
  #1507) okunur (#1747); aynı marka/parça numarası kontrolü burada da geçerlidir, saklanan adlı yanıt her zaman önce
  gelir. Böylece `fetch-types` yanıtları başka bir veritabanında kalmış eski kayıtlar (üretimde 2026-12-08'de ~48,9 bin
  kategorisiz kaydın ~12,5 bini) istek atmadan kategori alır. Şema yoksa veya rolün okuma yetkisi yoksa yalnız saklanan
  yanıtlar kullanılır.

**HTTP 529 (#1469).** parts2world'ün bazı makalelere verdiği 529 yanıtı engel değil makaleye özgü bir hatadır
(`ArticleUnavailable`; 30 sn'lik istek içi yeniden deneme yok). İlk 529 `error` olarak kaydedilir ve sonraki koşuda
yeniden sorulur; ikincisi `not_found` olur ve bir daha sorulmaz. Ürün diğer kaynaklara (spareto) açık kalır.
Yanıt hiç alınamayan bağlantı hataları (#1656: TLS/sertifika, DNS, soket sıfırlama; son hata metni `fetch failed` vb.)
olan satırlar da sonraki koşuda yeniden sorulur; zaman aşımları ve HTTP hataları sorulmaz. OutageGuard/canary site
çapındaki kesintide koşuyu yine durdurur.

**Kilit ve sıra.** `fetch-types`, `collect` ile aynı iki kilidi alır (`parts2world-collect` denemeli,
`parts2world-source` bekleyerek); aynı IP'den iki istemci açılamaz. Bekleyen işçi o an koşuyorsa
`{"skipped":"another parts2world run is going"}` ile çıkar. Çözüm `fetch-types --via-proxy` (#946): istekler
`SUPPLIER_EGRESS_PROXY` ile bir HTTPS proxy'sinden çıkar (kendi IP'si; proxy `www.parts2world.com`'a izin vermelidir. VPS squid'i 1 Aralık 2026'da
kaldırıldı (#1561), şu an tanımlı proxy yoktur) ve `parts2world-collect:proxy` / `parts2world-source:proxy` kilitlerini alır;
bekleyen işçiyle (doğrudan, kilit adları değişmez) aynı anda koşar, iki proxy'li koşu birbirini dışlar. Proxy değişkeni
yoksa ya da tünel açılamıyorsa koşu hemen hata verir, doğrudan bağlantıya dönmez. `--via-proxy` yalnız `fetch-types`
içindir; `collect` checkpoint ve kaynak koşusunu doğrudan işçiyle paylaştığı için desteklemez.
Proxy'siz çalıştırmak istenirse işçiyi durdurun:
30 dakikalık `p2w-collect` koşusunun bitmesini bekleyin ya da zamanlamayı infra'da devre dışı bırakın; `fetch-types` kilidi tuttukça sonraki tetiklemeler atlanır.

**Operasyon sırası:** `fetch-types --limit 50` (örneklem, `mappedShare`'e bakın) → `backfill-types --source parts2world
--dry-run` → uzun koşu (≈34 bin tekil makale, istek başına ≥3 sn ile ≥28 saat) ya da gece dilimleri
(`fetch-types --limit 8000`) → `backfill-types --source parts2world`. Backfill tekrar koşunca `changed: 0` olmalı.

**İlk backfill'in etkisi:** ≈41–42 bin parts2world kaydının `imported_at`'i ilerler (yalnız ana sayfa rafı, IndexNow ve `lastmod` etkilenir); spareto backfill'i ile aynı gece koşmayın.

#### AWS'te çalıştırma (#1567)

`collect` başsız (headless) koşar. Ortam ve bayraklar:

| Ad | Varsayılan | Anlamı |
|---|---|---|
| `PARTS2WORLD_CHECKPOINT` | `file` | `db`: kontrol noktası `parts2world_collect_state` tablosunda (her makale ve hat için son sonuç, paket tutulmaz; içe aktarma hatası (S3/IAM, yapılandırma) makaleyi açık bırakır ve sonraki koşuda yeniden sorulur, yalnız artık açık olmayan iş ya da daha zayıf kısmi sonuç `skipped` yazılır; aynı koşuda her satır bir kez sorulur) |
| `PARTS2WORLD_WORK_DIR` | `artifacts/parts2world` | kontrol noktası dosyası ve `images/` dizini (`--out` verilse de görseller buraya gider) |
| `PARTS2WORLD_KEEP_IMAGES` | `1` | `0`: görsel, başarılı yazımdan sonra silinir |
| `PARTS2WORLD_BLOCK_COOLDOWN_HOURS` | `0` (kapalı) | son parts2world koşusu `blocked` ve bu süreden gençse koşu `{"skipped":"block-cooldown"}` yazıp 0 ile çıkar |
| `--max-minutes N` | yok | satırlar arasında denetlenir; süre ya da SIGTERM/SIGINT gelince geçerli satır biter, koşu `stopped` kapanır, çıkış 0 |

`npm run enrichment:parts2world -- probe`: tek `article-info` isteği, veritabanı ve yazma yok; `{ok,status,ms,bytes}` basar. Çıkış 0 sağlıklı, 3 engel (HTTP 403/429/503), 2 diğer hata.

`match-catalog --enqueue`: eşleştirmeden önce işi olmayan ürünlere zenginleştirme işi açar (`enqueueProductSources`) **ve** kodu/markası/OEM'i değişmiş bitmiş işleri `pending`'e sıfırlar. Canlıdaki ilk koşu sahibinin onayını gerektirir. `--dry-run` hiçbir şey yazmadan `{wouldEnqueue:{inserted,reset}}` basar (son durum senkronuna göre).

Kapsayıcıda (imajda `.env.local` yok) npm betiği değil doğrudan çağrılır: `node --conditions=react-server --import tsx scripts/parts2world-enrichment.ts probe|collect …` ve `scripts/parts2world-catalog.ts match-catalog …`.

**Önkoşul kontrolleri (canlıda):** parts2world şeması var; `product_enrichment_jobs` durum sayıları; `parts2world_articles`, `parts2world_article_oems`, `parts2world_article_types`, `product_type_categories` dolu; `match-catalog --enqueue --dry-run` önizlemesi (eklenecek ve sıfırlanacak iş sayısı) incelenmiş. `product_type_categories` tohumlanmadan `collect` zamanlanmaz (kategorisiz yazar). Tohumlar tek seferliktir (`seed-categories`, tip sözlüğü).

**Geçiş sırası (tamamlandı):** son Mac pull + match → `collect` boşta → tohumlar → ilk `export --full` (VPS) + `import` (ECS görevi; ayrıntı: "VPS → AWS aktarımı (#1569)", sahibinin onayı gerekir) → `match-catalog --enqueue` (tek seferlik, sakin saat, ≈1 M bekleyen satır) → sınırlı tek seferlik `collect` → zamanlama anahtarları (getirbakim-infra#48).

#### spareto ve yedek geçiş AWS'te (#1567)

`scripts/spareto-enrichment.ts`, `scripts/enrichment-image-fill.ts` ve saatlik `scripts/enrichment-fallback.ts` başsız koşar; şema değişikliği yoktur, dosya modu varsayılanları (`artifacts/` altında dosya kontrol noktası) aynen durur.

| Ad | Varsayılan | Anlamı |
|---|---|---|
| `ENRICHMENT_CHECKPOINT` | `file` | `db`: sorulanlar `enrichment_source_attempts` tablosundan okunur (JSONL yazılmaz, `--dry-run` hiçbir şey yazmaz). Açık iş (`pending`/`not_found`/`review`, kuyruk `partial` değil): `not_found`/`error` her zaman sorulmuş sayılır, `found` yalnız 7 günden gençse (işi hâlâ açık bir `found` = başarısız yazım, haftada bir yeniden sorulur); `blocked` sayılmaz. `partial` kuyruğu `partial` işlere bakar; `image-fill` `partial` kuyruğunda `found`/`not_found` her zaman, `error` 7 gün (her saat yeniden aranmasın); `found` yalnız görsel eklendikten sonra yazılır, eklenemeyen ya da yarıda kesilen ürün yeniden sorulur. `--retry` / `--retry-no-image` yalnız genç `found`'u sorulmuş bırakır |
| `ENRICHMENT_WORK_DIR` | yok | **yalnız db modunda ve zorunlu** (yoksa `collect` açılışta hata verir; salt okunur `/app` altına yazmaya çalışıp her ürünü `error` saymasın). Tüm toplayıcıların ortak üst dizini; görseller `<dizin>/spareto/images` ve `<dizin>/image-fill/images` altına geçici düşer (kapsayıcıda `/tmp/enrichment`). Dosya modunda kullanılmaz (`artifacts/<ad>`) |
| `ENRICHMENT_KEEP_IMAGES` | `1` | `0`: görsel (db modunda) paket yazıldıktan ya da koşu satırı bitince silinir |
| `SPARETO_BLOCK_COOLDOWN_HOURS` | `0` (kapalı) | en son `blocked` arama bu süreden gençse spareto ve image-fill `{"skipped":"block-cooldown"}` yazıp 0 ile çıkar |
| `ENRICHMENT_FALLBACK_MAX_MINUTES` | yok | saatlik geçişin toplam bütçesi: her adım kalan süreyi `--max-minutes` olarak alır, süre bitince kalan adımlar atlanır |
| `--max-minutes N` | yok | `spareto-enrichment.ts collect` ve `enrichment-image-fill.ts collect`: süre ya da SIGTERM/SIGINT gelince geçerli ürün biter, `{"stopped":…}` yazılır, çıkış 0 (db modunda sinyal her zaman dinlenir). Bayrak ürünler arasında denetlenir; bu yüzden ECS `stopTimeout` ≥120 sn önerilir. Süre dolmadan öldürülürse geçerli ürün yazılmamış sayılır (paket tutulmaz, `found` kaydı yazım sonrası düşer) ve sonraki koşuda yeniden sorulur |

`--status partial` db modunda spareto'nun kısmi ürünlerini haftada bir yeniden tarar (`found` kaydı 7 günden eskiyse). `enrichment-fallback.ts` adımları asenkron başlatır; SIGTERM/SIGINT çalışan adıma iletilir, sonraki adım başlamaz ve adımın çıkış kodu aktarılır. `probe` bir engelde (403/429/503/Cloudflare) 3 ile çıkar.

`enrichment-image-fill.ts collect` ve `own-spareto` aynı tek koşu kilidini (`image-fill`), blok bekleme süresini ve `--max-minutes`/sinyal durdurmasını paylaşır. `collect`, kendi kaynağı spareto sayfası olan kısmi ürünleri DISTINCT ON ve `--limit`'ten önce SQL'de dışarıda bırakır (#1583; önceden bu satırlar limiti doldurup aranmadan atlanıyordu). Bu ürünleri `own-spareto` işler: db modunda her ürün `spareto`/`partial` denemesi olarak yazılır (görsel eklenince `found`, sayfada görsel yoksa `not_found`, hata `error` 7 gün, engel `blocked`; sorulmuşluk `image-fill` kapsamıyla okunur). `enrichment-fallback.ts` kısmi adımda önce `own-spareto`, sonra `collect` koşar. `spareto-enrichment.ts probe`: bir arama sayfası ve bir `cdn.spareto.com` görseli, veritabanı ve yazma yok; `{ok,ms,searchBytes,imageBytes}` basar. Çıkış 0 sağlıklı, 3 engel (HTTP 403/429/503), 2 diğer hata. db modunda `report` arama tablosunu özetler.

Kapsayıcıda npm betiği değil doğrudan çağrılır: `ENRICHMENT_CHECKPOINT=db ENRICHMENT_WORK_DIR=/tmp/enrichment node --conditions=react-server --import tsx scripts/spareto-enrichment.ts probe|collect --status pending --max-minutes 50`; görsel ve resim dizini yalnız `ENRICHMENT_WORK_DIR` altına yazılır.

**Geçiş kuralı (tamamlandı):** Mac'te işçi ve aktarım kalmadı (#1628). Canlı veritabanı spareto arama geçmişi olmadan başlar: ilk koşularda açık işlerin tümü bir kez sorulur; yinelenen aramayı önleyen tek kayıt `enrichment_source_attempts`'tır.

### parts2world katalog klonu (#1507)

parts2world'de parça numarasıyla arama yoktur; `article-info` makale kimliği, makale bağlantı kimliği ve araç tipi ister.
v1 arşivinden gelen kimlik havuzu tükendi (≈589 bin ürün `pending`, kaynak yok). Çözüm: sitenin TecDoc kataloğunun hafif,
yerel bir kopyası (araç → yaprak yedek parça grubu → makale listesi), ürünlerimizle eşleştirilip mevcut `collect` kuyruğuna
beslenir. Tarama VPS'te koşar, AWS tabloları VPS'ten içe aktarılır ("VPS → AWS aktarımı (#1569)"; hedef durum AWS'in sahibi olmasıdır; şema `db/parts2world-catalog.sql`, `CREATE` yetkisi yoksa
bildirimle atlanır).

- **Tablolar (`parts2world` şeması):** `categories` (yedek parça grubu ağacı; Türkçe adlar `name_tr`),
  `vehicle_crawl` (araç tipi başına faz, sıra, yaprak grup listesi, imleç, durum, başarısız gruplar; `consumable_count` listenin
  baştaki sarf grubu sayısı, NULL = #1539 öncesi artan sıralı liste; `consumables_done_at` sarf geçişinin bittiği an; `consumable_retries` sarf yeniden deneme turu sayısı, `consumables_retried_at` son turun zamanı: bekleme saati ve hatlar arası kilit, #1541),
  `articles` (TecDoc `articleId` başına TEK satır: ilk görülen link/araç/grup, marka, parça no, anahtarlar, `spare_info`,
  özellikler, EAN[], OE numaraları ve `oe_keys`, görsel yolları), `article_matches` (ürün ↔ makale; dayanak `part_number|oe|ean`,
  `queued`), `crawl_runs` (hat başına koşu günlüğü). **Saklanmaz:** uygulanabilirlik (applicability), `compabilityParts`,
  `partInfo`, belgeler, görsel dosyaları.
- **Komutlar** (`npm run enrichment:parts2world-catalog -- <komut>`; başlık yorumu `scripts/parts2world-catalog.ts`):
  `seed-categories [--file]` (`data/parts2world-categories-tr.tsv`, 1.007 düğüm), `plan` (kuyruğu istek atmadan planlar; araç
  kataloğu gerektirir), `crawl --lane direct|proxy|vps|vps2 [--phase A|B|all]
  [--limit N] [--max-requests N] [--retry-failed] [--replan]`, `match-catalog [--dry-run]`, `catalog-report`.
- **Sıra:** faz A her modelin tek temsilci tipi, faz B kalan tipler. Her fazda 2000 ve sonrası üretilenler (veya hâlâ
  üretilenler) önce, sonra bizim `product_vehicle_fitments` yoğunluğu (azalan), sonra `id`. Her araç için bir `spare-groups`
  isteği, sonra yalnız YAPRAK gruplar için `articles/{araç}/{grup}/` (kök gruplar 1–2,5 dk sürer, hiç istenmez).
- **Önce sarf malzemeleri, iki geçiş (#1539):** yaprak liste ilk alındığında sarf grupları (`CONSUMABLE_GROUP_IDS`: filtreler,
  silecek, yağlar, sıvılar; `src/modules/enrichment/parts2world-catalog.ts`) başa, kalanlar arkaya yazılır (ikisi de artan
  sırada) ve `consumable_count` saklanır. İlk geçiş yalnız bu ön eki yürür (araç başına ~20 istek), sonra araç
  `consumables_done_at` ile yeniden `queued` olur; imleç ve başarısız gruplar kalır. Sarf geçişi bekleyen her araç (faz A, sonra
  B) tam geçiş işinden önce alınır (`ORDER BY (consumables_done_at IS NOT NULL),phase,rank`); tam geçiş imleçten devam eder,
  böylece her grup bir kez istenir. Sarf grubu olmayan araç tek `spare-groups` isteğinden sonra yeniden kuyruğa girer;
  yalnız sarf grubu olan araç doğrudan `done`/`partial` olur; `empty` araç da sarf geçişini bitirmiş sayılır. Önceden bitmiş
  araçlar (`done`, `empty`, listeli `partial`) şema dosyasıyla sarf geçişi bitmiş sayılır; listesi önceden yazılmış yarım
  araçlar (`consumable_count` NULL) kendi sırasıyla tek geçişte biter. `--retry-failed` değişmedi: liste başarısız gruplara
  daralır ve sonuna kadar yürünür (grup listesi hiç alınamamış park edilmiş araç önce sarf geçişini yapar).
- **Durdurma kuralları:** HTTP 403/429/503 hattı hemen durdurur (`crawl_runs.outcome='blocked'`, çıkış kodu 3; araç `running`
  imleçle kalır). 529 veya başka istek hatası grubu `failed_group_ids`'e yazıp devam eder (zaman aşımı yeniden denenmez; `articles/`
  istekleri 300 sn, ağaç istekleri 120 sn bekler); bir aracın `spare-groups` isteği 3 kez başarısız olursa araç `partial`
  (grup listesi boş) olarak park edilir, `last_error` yazılır, kuyruktaki araçlar öne geçer ve `--retry-failed` grup listesini yeniden ister; art arda 10 hata `outage` ile
  durdurur. Veritabanı kopması `failed`. SIGINT/SIGTERM mevcut isteği bitirir (`stopped`). Araç sonunda `done`, başarısız grup
  varsa `partial` (`--retry-failed` yalnız onları yeniden yürür), yaprak yoksa `empty`.
- **Kilitler ve hız:** hat başına `parts2world-crawl` / `parts2world-crawl:proxy` (aynı hatta iki tarama olmaz). `collect`'in
  `parts2world-source[:proxy]` kilidi yalnız yoklanır (her istekten önce, hemen bırakılır, hiç tutulmaz); `collect` aynı IP'de
  koşuyorsa tarama istek başına bir aralık daha bekler. Aralık `PARTS2WORLD_INTERVAL_MS` (varsayılan 1800) + en çok 1 sn sapma.
- **Yazım:** makale tekilleştirilir (`articleId`); tekrar görülünce içerik ve ilk link/araç/grup değişmez, yalnız `last_seen_at`
  ve en çok haftada bir. `categories.name_tr` taramada hiç ezilmez.
- **Eşleştirme:** yalnız `pending`, `not_found`, `partial` işler (asla `complete`, `review` değil). Dayanak sırası: (1) marka +
  parça no (sözleşmenin anahtar kuralı, baştaki sıfırlar, marka takma adları, `matchesSupplierPart` ile doğrulanır), (2) OE
  (parça kodunun OE'si, sonra tedarikçi OE'leri; TAIWAN yalnız üretici biliniyorsa), (3) EAN (Dinamik barkodları, GTIN kontrol
  hanesi). EAN içe aktarma sözleşmesinde dayanak olmadığından yalnız saklanır ve raporlanır, kuyruğa BESLENMEZ. Beslenenler
  `public.parts2world_articles` / `parts2world_article_oems`'e eklenir (arşiv satırı aynı anahtarda kazanır; anahtar başına en
  düşük `article_id`). Arşiv satırı kazandığı için, arşivde zaten denenip `not_found` olmuş ürünler `collect --retry` olmadan
  yeniden sorulmaz. Ardından `match` mantığı (`rebuildJobArticles`) `parts2world_job_articles`'i yeniden kurar. OE ile
  eşleşen ürün yalnız araç ve görsel alır (#422), `collect` eski kurallarıyla çalışır. `rebuildJobArticles` eşleşen makale
  katalog klonunda (`parts2world.article_categories`) bir sarf grubunda listeleniyorsa `parts2world_job_articles.consumable`
  işaretler; `collect`'in bekleyen kuyruğu ve fiyat listesi kuyruğu (#1075) bunları önce alır (#1539). Tamamlama/inceleme
  kuralları ve #422 OE kuralı değişmedi.
- **`index` / `index-oems`** `parts2world_articles` / `parts2world_article_oems`'i boşaltır: beslenen satırlar gider, ardından
  `match-catalog` yeniden koşulmalıdır.
- **Başarısız sarf gruplarını yeniden deneme (#1541):** sarf geçişinde bir grup başarısız olursa (`failed_group_ids`) araç
  tam geçişe gitmeden önce kısa bir tur alır. Kuyruk sırası: kendi `running` satırı → sarf geçişi bekleyen araçlar → sarf yeniden
  deneme turu → tam geçiş. Tur yalnız o aracın başarısız SARF gruplarını yeniden ister; durum, hat, imleç ve `leaf_group_ids`
  değişmez (araç `queued` kalır), başarılı grup `failed_group_ids`'den `array_remove` ile çıkar. Araç başına en çok 2 tur
  (`CONSUMABLE_RETRY_LIMIT`, alınırken sayılır, `consumable_retries`), turlar arası en az 6 saat
  (`CONSUMABLE_RETRY_BACKOFF_HOURS`); tur alınırken `consumables_retried_at` damgalanır ve bu damga pencere içindeki satırı iki
  hat için de (tur ve tam geçiş) kilitler. Hiçbir grup sonuçlanmadan biterse (durdurma, engel) hak geri verilir
  (`releaseConsumableRetry`). Turun kendi art arda hata sayacı vardır (10): dolarsa sarf yeniden denemesi koşunun sonuna kadar
  kapanır (hat durmaz, ana sayaca hata yazmaz; tur başarısı ana sayacı yine sıfırlar). Son başarısız sarf grubu da alınırsa
  kilit (`consumables_retried_at`) temizlenir, tam geçiş 6 saat beklemez. Her iki hat da yeni sürümle birlikte çalışmalıdır (eski
  kodlu hat kilidi yok sayar): iki servisi de `build` + `up -d` ile yenileyin. Sınıra varan araç tam geçişe gider, başarısız grup `failed_group_ids`'de kalır ve
  araç `partial` biter; `--retry-failed` eskisi gibi çalışır ve tur atmaz.
- **Rapor:** `catalog-report` kuyruğu faz × durum, faz başına ilerlemeyi (`progress`: `consumablesPending` sarf geçişi bekleyen veya
  süren, `consumablesDone`, `fullQueued` tam geçiş için kuyrukta, `fullDone` `done`+`empty`, `partial`, `running`, `consumableRetryPending` başarısız sarf grubu olup tur hakkı kalan `queued` araç), istek sayısını, son 20 aracın yeni makale payını, hat başına son koşuyu,
  kategori sayısını, makale başına depolamayı (heap, indeks, toast, ortalama `properties`/`oe_numbers` boyutu; 1M/2M/3M
  projeksiyonu) ve dayanak × iş durumu eşleşme sayılarını JSON basar.
- **İşlem sırası:** `db:setup` → `seed-categories` → VPS'te `crawl` (`vps`, `vps2` hatları) → VPS → AWS aktarımı → `match-catalog --enqueue`
  (AWS `p2w-catalog-import` zamanlaması içe aktarmadan hemen sonra koşar) → `collect`.

### VPS'te tarama (#1521)

Tarama, Mac'in uyumasına ve IP paylaşımına bağlı kalmasın diye VPS'te kendi Postgres'iyle koşar (1 Aralık 2026'dan beri VPS'teki tek iş budur)
(`infra/p2w-crawl/`: `compose.yml`, `run.sh`, `sync.sh`). `--lane vps` taramanın egress ana makinesinde koştuğunu söyler:
aradaki vekil yoktur, IP `proxy` hattıyla aynıdır, bu yüzden kilit adları ve `crawl_runs.lane` etiketi `proxy` ile aynıdır.
Tarama durumunun kaynağı VPS veritabanıdır; AWS'teki `parts2world` tabloları #1569 aktarımıyla dolar ("VPS → AWS aktarımı (#1569)") ve eşleştirme (`match-catalog`) AWS'te koşar. VPS veritabanında araç kataloğu yoktur: `plan` / `crawl --replan`
orada "no vehicle catalog" hatası verir; planı hedef veritabanında yapıp `replan` ile itin.
`sync.sh replan` ve `seed` üretim hedefini reddeder (`DATABASE_URL` portu 15432 ya da hedefte dev yöneticisi hesabı `yonetim@dev.getirbakim.invalid` yoksa; `accounts` tablosu olmayan test veritabanı geçer); bilerek geçmek için `P2W_ALLOW_PRODUCTION=1`.

Kurulum (VPS'te; `<vps>` yerine ana makine adı):

```
install -d -m 700 /opt/p2w-crawl && cd /opt/p2w-crawl
git clone --depth 1 -b dev https://github.com/aokcuoglu/getirbakim.git repo
( umask 077; printf 'P2W_DB_PASSWORD=%s\n' "$(openssl rand -hex 24)" > .env )
C="docker compose --env-file /opt/p2w-crawl/.env -f /opt/p2w-crawl/repo/infra/p2w-crawl/compose.yml"
$C build crawler && $C up -d postgres
# ilk kurulumda veritabanı tohumlanır (tamamlandı)
$C up -d crawler && $C logs -f --tail 50 crawler
```

- **Başlat/durdur/günlük:** `$C up -d crawler`, `$C stop crawler` (SIGTERM; mevcut isteği bitirir, 660 sn bekler),
  `$C logs -f --tail 50 crawler`. `run.sh` taramayı döngüde koşar: çıkış 0 ise `P2W_IDLE_SECONDS` (3600), 2 (kesinti/hata)
  ise `P2W_RETRY_SECONDS` (1800), 3 (HTTP 403/429/503 engeli) ise `P2W_BLOCKED_SECONDS` (21600 = 6 sa; art arda her engelde
  iki katına çıkar, en çok 24 sa; başarılı koşu sıfırlar) bekler. Faz `P2W_PHASE` (varsayılan `all`: sarf geçişi faz A,
  sonra B; ardından tam geçiş), aralık
  `PARTS2WORLD_INTERVAL_MS` (varsayılan 1800); hepsi `/opt/p2w-crawl/.env` ile değiştirilebilir. CLI çıkış kodları: 0 tamam,
  2 kesinti/hata, 3 engel.
- **Güncelleme:** `git -C /opt/p2w-crawl/repo pull --ff-only`, şema değiştiyse **önce** VPS veritabanına uygulayın
  (`docker exec -i p2w-crawl-postgres-1 psql -U p2w -d p2w < /opt/p2w-crawl/repo/db/parts2world-catalog.sql`; eski kod yeni
  sütunları yok sayar), sonra `$C build crawler && $C up -d crawler`. Ters sırada yeni kod eski şemada her alımda hata verir
  (çıkış 2, 30 dk bekleme). `crawl_runs.vehicles_done` sarf geçişini bitiren araçları da sayar.
  Sütun listesi kuralı: `sync.sh` başındaki `*_cols` listeleri ile `parts2world-crawl-transfer.ts` içindeki `VEHICLE_CRAWL_COLUMNS` / `CRAWL_RUNS_COLUMNS` eşit kalmalıdır (`npm run test:parts2world-crawl-transfer` ayrışmayı yakalar): önce VPS şemasına, sonra hedef veritabanına uygulanır.
- **Yardımcı betik (`sync.sh`):** `P2W_VPS_SSH=root@<vps> npm run enrichment:parts2world-vps -- <status|replan|seed>`. `P2W_VPS_SSH` her kipte gerekir; `DATABASE_URL` yalnız `replan` ve `seed` için (ortamda ya da `.env.local`'de yoksa betik hata verip çıkar). `psql` (≥ 11) gerekir; `pg_dump` yalnız `seed` için. `pull` ve `backup-pull` kipleri #1647'de kaldırıldı: canlıya aktarım `p2w-catalog-import` zamanlamasıdır ("VPS → AWS aktarımı (#1569)"), sunucu dışı yedek kopyası tutulmaz.
- **`replan`** (`sync.sh`): `parts2world` şemasını ve araç kataloğunu tutan bir `DATABASE_URL` gerektirir; örneğin geliştirme RDS'i `npm run db:tunnel:dev` ile. Önce VPS durumunu hedefe yansıtır: yeni makaleler, `vehicle_categories`, kategori ağacı, `article_categories` ve `vehicle_crawl` / `crawl_runs` (makale silinmez, `article_matches`'e dokunulmaz). Ardından planı orada yapıp VPS'e yalnız `queued` satırların faz/sıra/yoğunluğunu yazar. Yeni plan canlıya olağan dışa aktarım → `p2w-catalog-import` yansısıyla ulaşır; canlıya yazmak gerekmez.
  Kaybolan VPS veritabanı, `parts2world` şemasını tutan bir `DATABASE_URL`'den `seed` ile yeniden kurulabilir (`npm run enrichment:parts2world-vps -- seed`; şema varsa ikinci koşu hata verir, korumadır). `crawl_imports` ve `article_matches` satırları taşınmaz; yerel `pg_dump` kaynak sunucudan eski olmamalıdır. Sunucu dışı kopya S3 dışa aktarımlarıdır; ana geri yükleme yolu `restore.sh`'tir ("Yedek ve geri yükleme" maddesi), `seed` yalnız ikinci yoldur.
- **`status`**: VPS'te faz başına ilerleme (`consumables_pending`, `consumables_done`, `full_queued`, `full_done`, `partial`,
  `running`, `consumables_retried`), faz × durum × hat sayıları ve son 3 `crawl_runs`.
- **Kaldırma:** `$C down` (veri kalır); veriyi de silmek için yalnızca bilerek `down -v`.
- **Yedek ve geri yükleme (#1545, #1648):**
  *Neyin kaybolabileceği:* VPS veritabanındaki her şey (kuyruk, imleçler, makaleler, kategoriler) dışa aktarımlarla AWS'e gider ve
  oradan geri alınabilir; yalnız son dışa aktarımdan sonraki en çok ~6 saatlik tarama ile `articles.last_seen_at` tazelemeleri VPS'e özgüdür.
  Ham sayfa ya da kontrol noktası dosyası yoktur (tek birim `pgdata`). Sıfırdan yeniden tarama yaklaşık 16 milyon istek, iki hatta ~9 ay sürer.
  Boyut: 1 Aralık'ta 145 bin makale ≈ 280 MB, gecelik döküm ≈ 15 MB; 1–3 milyon makalede 1–3 GB öngörülür.
  *İki katman:*
  1. **Sunucuda, her gece:** `infra/p2w-crawl/backup.sh` (VPS cron, 03:30 Europe/Berlin) `pg_dump -Fc` alır, `pg_restore --list` ile
     okunabildiğini denetleyip `/opt/p2w-crawl/backups/p2w-<zaman>.dump` olarak yazar ve en yeni 7 dosyayı tutar (yaşa değil sayıya göre).
     Mantıksal hasara (kötü bir göç, yanlış `DELETE`) karşı hızlı yoldur. Cron (`crontab -e`, root):
     `30 3 * * * /opt/p2w-crawl/repo/infra/p2w-crawl/backup.sh >> /var/log/p2w-backup.log 2>&1`.
  2. **Sunucu dışı, S3 dışa aktarımları:** `p2w-crawl/exports/` öneki 14 gün saklanır; 6 saatlik artımlı dışa aktarımlara ek olarak
     **pazar ve çarşamba 03:00** tam dışa aktarım ("VPS kurulumu" cron satırları) en az bir tam kopyanın S3'te kalmasını sağlar
     (haftalık tek koşu, bir kaçırılan koşuda tam kopyasız bırakırdı). Tam dışa aktarım canlıya da her seferinde uygulanır; bu içe aktarma boşluklarını da onarır.
     Yaşlanmayı `status` komutu izler (#1672; infra zamanlamasına bağlanana dek elle koşulur, bkz. "Tazelik denetimi"): en yeni dışa aktarım 24 saatten, en yeni tam dışa aktarım 8 günden eskiyse çıkış 1 olur
     (14 günlük süre dolumuna yaklaşık 6 gün pay kalır). Uyarıda VPS cron'unu ve `/opt/p2w-crawl/export.log` dosyasını denetleyin, sonra VPS'te `export --full` koşun.
  *Geri yükleme* (VPS veritabanı ya da sunucu kaybolduğunda; geri yükleme noktası son dışa aktarımdır):
  1. Tarayıcıları durdurun: `$C stop crawler` ve `$C --profile ip2 stop crawler-ip2`. Sunucu kayıpsa önce "Kurulum" bloğunu
     (depo klonu, `P2W_DB_PASSWORD` içeren `/opt/p2w-crawl/.env`, `$C build crawler`; `exporter` imajı yerelden kullanır, `pull_policy: never`)
     ve "VPS kurulumu"ndaki dışa aktarım `.env` anahtarlarını (`P2W_EXPORT_*`, yeni yazma anahtarı; eskisi silinir), cron satırlarını ve
     `p2w-second-ip.service`'i yineleyin. `$C build crawler && $C up -d postgres` ile durun: geri yükleme bitmeden `up -d crawler` YAPMAYIN.
  2. Boş birimde `$C up -d postgres`.
  3. Operatör makinesinde (kovayı okuyabilen AWS kimliğiyle; önce `status` ile en yeni dışa aktarımın ne kadar eski olduğuna bakın; `P2W_TRANSFER_BUCKET` (ya da `INBOUND_BUCKET`), `S3_REGION` ve `AWS_PROFILE` gerekir): `P2W_EXPORT_BUCKET=<kova> P2W_VPS_SSH=root@<vps> infra/p2w-crawl/restore.sh fetch`.
     En yeni tam dışa aktarımı ve sonrakileri S3'ten doğrudan VPS'te `/opt/p2w-crawl/restore/` altına akıtır; bu makinenin diskine yazılmaz.
  4. VPS'te: `infra/p2w-crawl/restore.sh apply /opt/p2w-crawl/restore`. Şemayı kurar, sonra tam dışa aktarımı ve her artımlıyı sırayla içe
     aktarır (sha256 ve satır sayıları içe aktarıcıca denetlenir) ve altı tablonun satır sayılarını yazar. `parts2world.articles` doluysa ve içe aktarma kaydı yoksa durur; başarısız bir artımlıdan sonra aynı komutu yeniden koşmak kaldığı yerden devam eder.
     İçe aktarılan her dışa aktarım `crawl_imports` satırı bırakır (kısmi geri yüklemenin devam edebilmesi bunadır); başarıyla biten `apply` en sonda bu tabloyu boşaltır, böylece sonradan yanlışlıkla koşulan `apply` reddedilir.
  5. `$C up -d crawler && $C --profile ip2 up -d crawler-ip2`, `sync.sh status` ile denetleyin, `/opt/p2w-crawl/restore` dizinini silin.
  6. VPS ~71 saatten uzun kapalı kaldıysa sonraki AWS içe aktarımı çıkış 2 (boşluk) verir: VPS'te bir tam dışa aktarım koşun.
  *Tatbikat:* `restore.sh fetch`, sonra `P2W_RESTORE_SCHEMA=restore_drill restore.sh apply /opt/p2w-crawl/restore`; satır sayılarını
  `parts2world` ile karşılaştırın, ardından `DROP SCHEMA restore_drill CASCADE` ve geri yükleme dizinini silin.
  *Son çare* (S3'te tam dışa aktarım kalmadıysa, yani VPS 14 günden uzun kapalıysa): canlı `parts2world` şemasından akıtılan
  `pg_dump -n parts2world … | ssh … pg_restore`; ayrı sahip onayı gerekir. Yedekten sonra taranan istekler yeniden yapılır (imleç dışa aktarımın anındaki yerine döner).
- **İkinci IP hattı (#1547):** site sınırı IP başınadır; VPS'in ikinci IPv4'ü `eth0`'a ikincil adres olarak eklenir ve
  `crawler-ip2` servisi (`--profile ip2`) aynı imajla `crawl --lane vps2` koşar. Hat istekleri `P2W_LOCAL_ADDRESS`
  adresinden çıkar (undici `Agent({localAddress})`), kendi kilidi (`parts2world-crawl:vps2`) ve etiketi
  (`vehicle_crawl.lane` / `crawl_runs.lane` = `vps2`) vardır; iki hat aynı aracı almaz (`FOR UPDATE SKIP LOCKED`). Docker
  NAT'ı kaynak adresi seçtirmediği için servis host ağında koşar ve Postgres'e `127.0.0.1:${P2W_DB_PORT}` üzerinden
  bağlanır. Varsayılan rota ve netplan değişmez: ana IP çıkışı (tedarikçi izin listeleri) aynı kalır; adres
  netplan'a değil ayrı bir systemd birimine yazılır (cloud-init dosyasına dokunulmaz, ana adresten sonra eklenir).
  Kurulum (VPS, root; `<ip2>` = ikinci IPv4):
  ```
  cat > /etc/systemd/system/p2w-second-ip.service <<'EOF'
  [Unit]
  Description=Second IPv4 of the parts2world crawl lane (#1547)
  After=network-online.target
  Wants=network-online.target
  [Service]
  Type=oneshot
  RemainAfterExit=yes
  ExecStart=/bin/sh -c 'ip -4 addr show dev eth0 | grep -q " <ip2>/32 " || ip addr add <ip2>/32 dev eth0'
  ExecStop=/sbin/ip addr del <ip2>/32 dev eth0
  [Install]
  WantedBy=multi-user.target
  EOF
  systemctl daemon-reload && systemctl enable --now p2w-second-ip
  curl -s -4 https://api.ipify.org; echo; curl -s -4 --interface <ip2> https://api.ipify.org; echo   # ana IP, sonra <ip2>
  echo 'P2W_IP2=<ip2>' >> /opt/p2w-crawl/.env
  $C --profile ip2 up -d crawler-ip2 && $C logs -f --tail 50 crawler-ip2
  ```
  Adres yoksa ön kontrol (`preflight`, adresten tek TCP bağlantısı) koşuyu hemen düşürür (çıkış 2, 30 dk bekleme).
  Güncellemede `$C build crawler && $C up -d crawler && $C --profile ip2 up -d crawler-ip2`; durdurma
  `$C --profile ip2 stop crawler-ip2`.

### VPS → AWS aktarımı (#1569)

VPS veritabanı taramanın kaynağıdır; AWS'teki `parts2world` tabloları bir S3 önekinden içe aktarılır. VPS `exporter` hizmetiyle
(`infra/p2w-crawl/compose.yml`, profil `export`) dışa aktarır, AWS operasyon görevi içe aktarır
(`scripts/parts2world-crawl-transfer.ts`, modül `src/modules/enrichment/parts2world-crawl-transfer.ts`). Operasyon imajında
`psql` ve `pg-copy-streams` yoktur, bu yüzden COPY dosyası yerine gzip NDJSON kullanılır (satır başına `row_to_json(t)::text`;
satırları Node ayrıştırmaz, Postgres `jsonb_populate_record` ile geri çevirir: bigint, mikrosaniyeli `timestamptz`, `text[]`,
`integer[]` ve `jsonb` aynen gelir). `p2w-crawl/exports/<exportId>/` altında tablo başına `<tablo>-0001.ndjson.gz` (200 bin satırda
bölünür) ve en son yazılan `manifest.json` (`formatVersion`, `exportId` = anlık görüntü zamanı `YYYYMMDDTHHMMSSZ`, `kind`
`full|incremental`, `since`, `snapshotAt`, tablo başına sütunlar, satır sayısı, dosya anahtarı/bayt/sha256) bulunur. Dışa aktarım
tek `REPEATABLE READ READ ONLY` işlemdedir; `manifest.json` olmayan önek (yarım yükleme) yok sayılır.

| Tablo | Dışa aktarım | AWS'te birleştirme |
|---|---|---|
| `articles` | artımlı: `first_seen_at > since`; tam: tümü | `INSERT … ON CONFLICT (article_id) DO NOTHING`; hiç silinmez/ezilmez |
| `categories` | her zaman tümü | `id` üzerinde upsert; `name_tr` doluysa korunur (`COALESCE(mevcut, gelen)`), diğer sütunlar kaynaktan |
| `article_categories` | her zaman tümü | AWS'te makalesi olan satırlar eklenir (`ON CONFLICT DO NOTHING`); yetim satırlar atlanır, `counts.article_categories.orphans` ile sayılır |
| `vehicle_categories` | artımlı: `updated_at` ya da `consumables_done_at` `since`'den yeni araçların satırları; tam: tümü | `ON CONFLICT DO NOTHING` |
| `vehicle_crawl` | her zaman tümü (açık sütun listesi) | grup başına önce `vehicle_type_id` ile sil, sonra ekle (ayna); dışa aktarımda olmayan satır kalır |
| `crawl_runs` | her zaman tümü (açık sütun listesi) | `id` ile ayna; ardından dizi `max(id)` üstüne taşınır |
| `article_matches`, `crawl_imports` | hiçbir zaman | dokunulmaz (`crawl_imports` AWS'in içe aktarma günlüğüdür) |

Eski `sync.sh pull` yolundan farklar (#1647'de kaldırıldı): pencere VPS saatinden (`--since-hours`, varsayılan 72) hesaplanır, hedef veritabanının en son `first_seen_at`
değerinden değil; `vehicle_categories` ölçütü `queued` satırları dışlamaz (VPS'te yerel `replan` yoktur).

**İçe aktarma kuralları.** Tek işlem, `pg_try_advisory_xact_lock` (tutuluyorsa `{"skipped":"locked"}`); aynı ya da eski dışa aktarım
atlanır (`already-imported` / `not-newer`, çıkış 0). Tam dışa aktarım her zaman uygulanır. Artımlı dışa aktarımın `since`'i son
içe aktarılan anlık görüntüden bir saatten fazla geriye gitmiyorsa (ya da hiç içe aktarma yoksa) **boşluk** vardır: çıkış 2,
stderr "run \"export --full\" on the VPS, then import again". Bilinmeyen sütun (şema/sürüm farkı), eksik dosya ya da sha256/satır
sayısı uyuşmazlığı hata verir (çıkış 1) ve hiçbir şey yazılmaz. `import --full` yoktur; belirli (tam) bir dışa aktarımı içe aktarmak için `import --export <id>`. `vehicle_crawl`/`crawl_runs` manifestosunda içe aktarıcının bildiği bir sütun eksikse de hata verilir (eski dışa aktarıcı). Çıktı tek satır JSON'dur.

**VPS kurulumu.** `/opt/p2w-crawl/.env` anahtarları: `P2W_EXPORT_BUCKET`, `P2W_EXPORT_REGION` (varsayılan `eu-central-1`),
`P2W_EXPORT_ACCESS_KEY_ID`, `P2W_EXPORT_SECRET_ACCESS_KEY` (kimlik getirbakim-infra#48'den). `exporter` taramanın imajını (`p2w-crawl-crawler`) kullanır: `$C build crawler` onu da günceller
(`C` yukarıdaki komut öneki). `flock` üst üste binmeyi, `timeout 2h` takılmayı önler; S3 isteklerinin kendi zaman aşımı da vardır. Elle: `$C --profile export run --rm --no-deps exporter` (artımlı); tam dışa aktarım için `run` bağımsız değişkenleri servis komutunun
yerine geçtiğinden komut tam yazılır (`exporter node --conditions=react-server --import tsx scripts/parts2world-crawl-transfer.ts export --full`).
Cron (6 saatte bir artımlı; pazar ve çarşamba 03:00 tam, `flock -w 3600` koşan artımlıyı en çok 1 saat bekler):

```
0 */6 * * * flock -n /opt/p2w-crawl/export.lock timeout 2h docker compose -p p2w-crawl --env-file /opt/p2w-crawl/.env -f /opt/p2w-crawl/repo/infra/p2w-crawl/compose.yml --profile export run --rm -T --no-deps exporter >> /opt/p2w-crawl/export.log 2>&1
0 3 * * 0,3 flock -w 3600 /opt/p2w-crawl/export.lock timeout 2h docker compose -p p2w-crawl --env-file /opt/p2w-crawl/.env -f /opt/p2w-crawl/repo/infra/p2w-crawl/compose.yml --profile export run --rm -T --no-deps exporter node --conditions=react-server --import tsx scripts/parts2world-crawl-transfer.ts export --full >> /opt/p2w-crawl/export.log 2>&1
```

**AWS (ECS operasyon görevi).** `node --conditions=react-server --import tsx scripts/parts2world-crawl-transfer.ts import`
(kova: `P2W_TRANSFER_BUCKET`, yoksa `INBOUND_BUCKET`; `db:setup` `crawl_imports` tablosunu kurmuş olmalı). Prova (geliştirme veritabanında):
`npm run enrichment:parts2world-transfer -- export --dir /tmp/p2w-x` ve `… import --dir /tmp/p2w-x` (yalıtılmış şema için
yalnız testte kullanılan `P2W_TRANSFER_SCHEMA`). Canlıdaki ilk `export --full` ve içe aktarma tamamlandı.
`exports/` önekinde yaşam döngüsü süresi ve `PutObject` yetkisini bu önekle sınırlama getirbakim-infra#48 işleridir. AWS'te `p2w-catalog-import` zamanlaması (6 saatte bir) bu komutu koşar.

**Tazelik denetimi (#1672).** `node --conditions=react-server --import tsx scripts/parts2world-crawl-transfer.ts status [--dir <path>]` veritabanına bağlanmaz;
yalnız S3'teki manifestoları okur. Çıktı tek satır JSON: `status` (`ok` | `stale`), `problems` (`no-export`, `export-stale`, `no-full-export`,
`full-export-stale`), `newest` ve `newestFull` (`exportId`, `kind`, `snapshotAt`, `ageHours` / `ageDays`) ve `thresholds`. Sınırlar
`P2W_EXPORT_MAX_AGE_HOURS` (varsayılan 24) ve `P2W_FULL_EXPORT_MAX_AGE_DAYS` (varsayılan 8) ile değişir; yalnız sınırın **üstü** bayat sayılır. Bayatsa stderr'e
`{"level":"warn","event":"p2w_export_stale",…}` yazılır ve çıkış 1 olur. Çıkış 1 = alarm (operasyon görevinin sıfır olmayan çıkışı infra FailedTaskRule'u tetikler).
Denetim `import` içine konmadı: canlıda komut `import && match-catalog --enqueue` biçimindedir, bayat çıkışı eşleştirmeyi de atlatırdı; üstelik geri yükleme
(`restore.sh apply`) tasarım gereği günler öncesinin dışa aktarımlarını içe aktarır. Canlıda denetim, infra'daki `p2w-catalog-import` komutu `status` çağıracak şekilde
genişletilince çalışır (infra takip işi); o zamana dek yalnız elle koşulur. Test: `npm run test:parts2world-crawl-transfer` (iki yalıtılmış şema, ortak şemaya dokunmaz).

## Kategori ağacı ve görselleri

Kategori kaynağı Trodo ana sayfasının /rest/V1/initial-config yanıtındaki catTree alanıdır.
source_categories kaynak adını, hiyerarşiyi, kategori URL'sini ve ham kaydı korur.
source_category_labels Türkçe adları ve site bağlantılarını tutar.
Ürün kaydı yapılırken doğrulanmış kaynak kategorileri product_source_categories ile bağlanır;
ana kategori filtresi alt kategorilerdeki ürünleri de kapsar. OEM eşleşme kanıtı ve güncel
tedarikçi kimliği kategori filtrelerinde de doğrulanır.

Ağaç Trodo'nun `catTree` verisinden 7 Ekim 2026'da bir kez aktarıldı (5 ana bölüm, 586 kategori); Trodo durdurulduğu için yeniden çekilmez. Magento'nun dahili 1/2 ataları yola dahil edilmez. Türkçe adlar `scripts/localize-categories.ts` ile yazılır.

Görseller WebP olarak S3'e kaydedilir; SHA-256 ve boyut depolama üzerinde doğrulanır.
source_category_images kategori ile medya kaydını bağlar, site görselleri
/api/category-media/[id] üzerinden sunar. Kaynakta görsel adı olmayan kategoride
genel parça simgesi gösterilir. Ürün görsellerinin erişim kuralları ayrı kalır.

Menü 360 px yan panel, 45×30 px satır görseli, alt kategoriye panel içinde geçiş,
geri düğmesi ve kategori yolu kullanır. Katalogda dört sütunlu görsel kategori kartları,
mobilde iki sütun bulunur; tüm kategori verileri DB'den okunur.

### Katalog filtreleri ve ürün kartları

Katalog sidebar'ı kategori ağacı, çoklu üretici seçimi, kategoriye ait teknik filtreler, marka sınıfı ve stok durumunu gösterir. Teknik filtreler doğrulanmış enrichment kayıtlarından çıkarılır; EAN ve ölçü gibi yüksek çeşitliliğe sahip alanlar sidebar'a taşınmaz. Seçimler URL'de tutulur (`brands` JSON dizisi, `attributes` JSON nesnesi, `availability=in_stock|out_of_stock`); aynı gruptaki değerler OR, farklı gruplar AND ile eşleşir. Seçili filtreler mevcut seçenek listesini ortadan kaldırmaz. Seçenek metinleri sunucuda virgülle ayrılmış parça parça Türkçeleştirilir (`facetOptions`, `specification-translations.ts`); çevirisi aynı parça kümesine inen ham değerler (`Front Axle, Rear Axle` / `Rear Axle, Front Axle`) tek seçenek olur, URL ise ham değerleri taşımaya devam eder (seçenek tüm ham değerlerini ekler/çıkarır).

Kartlar grid/list görünümü, ilk dört teknik özellik ve genişletme, marka logosu, gerçek fiyat/stok, adet seçimi ve üç ürüne kadar karşılaştırma içerir. Fiyatı veya stoku güncel olmayan ürünler satın alınabilir gösterilmez. Bilinmeyen stok, “Stokta yok” filtresine dahil edilmez. “Stokta yok”, kartın kendi satırının “Stokta yok” olduğu ve gruplanmış tekliflerinden hiçbirinin satılamadığı kartlardır; bir kart iki filtrede birden görünmez, stoğu bilinmeyen ve tedarik edilemeyen kartlar ikisinde de yoktur (#1342). OEM alternatifinden alınan teknik bilgiler kullanılabilir; alternatifin EAN, üretici, üretici parça numarası, ticari numaraları ve marka sınıfı kart kimliğine aktarılmaz. Marka sınıfı filtresi yalnızca birebir parça eşleşmelerini kullanır. Yöneticinin ürün sayfasında elle düzenlediği, eklediği veya gizlediği teknik özellikler (#603, `product_override_specs`) kartlarda, süzgeç seçeneklerinde ve öznitelik süzgecinde otomatik değerin önüne geçer.

Süzgeç seçenekleri (`attributeFacetsSql`) ve öznitelik süzgeci (`catalogFilter`, #1248) enrichment payload'ını her istekte açmaz; teklif başına süzgeç anahtarlarının değerleri `storefront_facet_specs` tablosunda hazır tutulur (#994, `db/enrichment-shared-links.sql`). Satırlar okuyucuların koruduğu kurallarla çıkarılır: teklifin kendi kodu ve markası, çapraz referans eşleşmesi değil, 200 karakteri aşmayan değer, marka sınıfı yalnız birebir parça eşleşmesinden. Tablo `product_enrichment_shared_refresh` içinde `storefront_facet_specs_refresh` ile bağlantılarla aynı kapsamda yenilenir (tam yenilemede ANALYZE edilir); bağlantı silinince satırları da silinir. Kimlik koruması (kod ve marka) yenileme anında uygulanır: bir satırın kodu veya `uk` markası değişince süzgeç seçeneği bağlantı kuyruğunun bir sonraki boşaltılmasına ve ardından süzgeç önbelleğinin (10 dakika) yenilenmesine kadar eski kalabilir; öznitelik süzgeci ve kartlar korumayı okuma anında uygulamaya devam eder. Anahtar listesi SQL'de `storefront_facet_keys()` ile `facetSpecificationKeys` (`src/modules/store/catalog-filters.ts`) arasında aynalanır; test ikisinin eşitliğini denetler. Yöneticinin değerleri (`product_override_specs`) okunurken uygulanır. Tablo türetilmiştir. Her kurulum bağlantılar için tam yenileme kuyruğa yazdığından `npm run db:setup` sonundaki `product_enrichment_shared_sync()` tabloyu doldurur; kurulumu atlayıp yalnız şemayı uygulayan bir ortamda şema dosyasının kuyruğa yazdığı tam yenileme işaretiyle `SELECT product_enrichment_shared_sync()` çalıştırılır (başka bir oturum kilidi tutuyorsa 0 döner, işaret kuyrukta kalır; tekrar denenir). Yalnız bu tabloyu doldurmak için `SELECT storefront_facet_specs_refresh()` de kullanılabilir; yalnız değişeni yazdığından güvenle tekrar çalıştırılır. Boş tabloda süzgeç seçenekleri yalnız yöneticinin değerlerini gösterir.

Öznitelik süzgeci (`attributes=…`) aynı satırları okur (#1248): seçilen anahtar ve değerlere uyan teklif kimlikleri sorgu içinde bir kez toplanır (`=ANY(ARRAY(...))`, InitPlan) ve katalog birincil anahtarla okunur; aynı küme `IN (...)` ile yazıldığında katalog tam taranıyordu. Kimlik koruması okuma anında da uygulanır: satır bağlantısı (`product_enrichment_shared_links`) ve `supplier_items` ile birleştirilir, kodu veya `uk` markası değişen teklif satırı henüz silinmemiş olsa da süzgeçte listelenmez. Değer ve eşleşme türü (`match_basis`) değişiklikleri, seçenekler gibi, bir sonraki bağlantı senkronuyla süzgece ulaşır (ardından 10 dakikalık liste önbelleği yenilenir). Yöneticinin değerleri eskisi gibi okunurken uygulanır. Yalnız `facetSpecificationKeys` anahtarları süzülebilir: sidebar başka anahtar sunmaz, elle yazılmış bir URL'deki başka anahtar (ör. `Thickness [mm]`) hiçbir ürünle eşleşmez. Yerelde (soğuk süreç, sıcak veritabanı) bir `/katalog` sayımı 1,5–3,6 s'den 50–140 ms'ye, kök kategori `yedek-parca` sayımı 2,2–5,3 s'den 240–450 ms'ye indi; fiyata göre sıralı öznitelik listesi 30 s sınırına takılıyordu, ~0,2 s'de döner.

Kontroller:
- `npm run test:catalog-filters`
- Elle (CI'da değil; `.env.local`'deki geliştirme veritabanını okur, fikstür kategorisini oradan seçer; #1336): `PGOPTIONS="-c default_transaction_read_only=on" node --env-file=.env.local --conditions=react-server --experimental-test-module-mocks --import tsx scripts/verify-catalog-filters.ts`

Trodo kartlarının görünür kalite/stok SVG simgeleri `/public/media/site/icons/` altında yerel olarak saklanır.

Katalog yerleşimi Trodo fren diskleri sayfası ile tarayıcıda karşılaştırılarak düzenlendi.
Masaüstünde 304 px sidebar, tek panel içindeki teknik filtreler, liste/ızgara kartları,
280 px kategori banner'ı ve kaydırınca sabitlenen arama alanı kullanılır. Fren banner'ı
yerel WebP dosyasından sunulur. İlgili kategori kartları ve alt bölüm aynı yerleşimi
izler; bağlantılar ve ticari bilgiler mağazanın kendi verileridir. Mobilde filtreler
kapalı başlar, ızgara kartlarının teknik ve satın alma alanları referanstaki gibi gizlenir.


## Ana ürün bazında kuyruk ve durum tablosu

Zenginleştirme kapsamı `products` tablosundaki, başka ürüne yönlendirilmemiş ana ürünlerdir. Tedarikçi satırlarının toplamı bu kapsam değildir: aynı parçanın birden fazla teklifi ve ana kataloğa bağlanmamış fiyat listesi kayıtları ayrı kaynak ziyaretleri oluşturmaz.

`enrichment:prepare` mevcut eşleştirme şemasından sonra `db/enrichment-products.sql` dosyasını uygular. `enrichment_product_catalog` her ana ürün için tek temsilci ve durum seçer; önce geçerli tamamlanmış/kısmi kayıtlar, sonra mevcut sonuçlar, en son bekleyen teklifler seçilir. Otomatik kaynak bağları güncel kanonik marka/parça numarasına göre denetlenir; elle ayırma/birleştirme kararları korunur. Kimliği veya OEM'i değişmiş bir gözlem eski başarı olarak sayılmaz.

`product_enrichment_shared`, aynı ana ürünün tekliflerine özgün doğrulanmış gözlemi, görseli, kategori ve araç eşleştirmelerini paylaşır. Ham JSON ve araç satırları tedarikçi başına kopyalanmaz; doğrulama ve araç ayrıntıları özgün kaynak kaydı üzerinden okunur. Fiyat/stok ve muadil ürünler bağımsızdır. Teklif ayrılınca paylaşım anında sona erer. Ürün bağlantısı değişirse devam eden aktarım eski ana ürün adına kaydedilemez.

Mevcut koşular `product_id` ile ilişkilendirilir. Başlangıçta gereksiz bekleyen tekrarlar ve kapsam dışı teklifler `skipped` olur; eski sonuçlar, checkpoint ve kaynak önbelleği silinmez. Eski `product_enrichment_jobs` tablosu tedarikçi düzeyindeki geçmişi saklar; operasyonun toplam/kalan sayacı olarak kullanılmaz.

`/yonetim/urun-verileri` görünümü doğrudan okumaz: `db/enrichment-states.sql` her ana ürün için `enrichment_product_catalog` satırının materyalize hâlini `enrichment_product_states` tablosunda tutar (durum, temsilci tedarikçi satırı, OEM/araç/özellik sayıları, sıralama anahtarı). `products`, `product_sources`, `supplier_items` (kod, ürün verisi, varlık), `product_enrichment_jobs` ve `product_enrichments` üzerindeki trigger'lar etkilenen ürün kimliklerini `enrichment_product_state_queue` kuyruğuna yazar; `brands`/`supplier_brands` eşleme değişikliği tam yeniden kurma işareti bırakır. Sayfa her okumadan önce `enrichment_product_states_sync()` ile kuyruğu boşaltır: küçük kuyruk nokta nokta yenilenir, 20 binden büyük kuyruk veya işaret tüm tabloyu yeniden kurar (yerelde ~5 sn; görünüm için nested loop kapatılır, aksi hâlde dakikalar sürer). `npm run db:setup` ve `npm run enrichment:prepare` şemayı uygular; ilk kurulumda `db:setup` şema işleminden sonra bir senkron koşar. `npm run enrichment:states` tam yeniden kurar (`sync` argümanı yalnız kuyruğu boşaltır). Bekleyen ürün seçimleri ve kuyruk doldurma da görünümü değil bu tabloyu okur (#921, #923): durdurulan Trodo katalog turunun parti seçimi (`createRun`) ve kalan sayacı, kuyruğu dolduran `enqueueProductSources` (`enrichment:prepare`, eski pilot ve katalog turu; yalnız işi olmayan ya da kodu/markası/OEM'i değişen satırları, kimlikleri canlı `supplier_items` satırıyla hâlâ aynıysa yazar; senkron atlandığında eski durum satırı bitmiş işi sıfırlamaz), spareto'nun bekleyen sırası (`src/modules/enrichment/pending-queue.ts`), parts2world'ün bekleyen kuyruğu, `retry-review`/`retry-partial` yeniden kuyruklamaları ve `enrichment:status` sayacı (#939; yerelde görünümle ~2,5–4 sn → tablodan ≤1 sn) önce `enrichment_product_states_sync()` koşar. Yeniden kuyruklamalar da durum satırını yalnız kodu/markası/OEM'i canlı `supplier_items` satırıyla hâlâ aynıysa koşuya ekler; senkron atlandığında eski kimlikle arama yapılmaz. `createRun` "aramada listelenmiş" denetimini yalnız arama ürünü olan markalarda yapar ve partiyi numaralamadan önce istenen boyuta keser (yerelde ~10 sn → ~4 sn). Görünüm her bekleyen satır için yeniden hesaplandığından spareto'nun 200'lük seçimi bir dakikayı aşıyordu. spareto sırayı yalnız kimlik olarak okur (en fazla 1.000 yeni ürün için), denenmişleri bellekte eler ve ayrıntıları aramadan hemen önce 200'lük parçalarla, durumu yeniden denetleyerek okur; denenen kimlik listesi sorguya gönderilmez; parça okuması ürünün kendi işinin hâlâ açık (`pending`/`not_found`/`review`) olduğunu da birincil anahtardan denetler. `enrichment_product_states_sync()` kilidi başka bir oturumdayken (`refresh_product_matches`, `db:setup`) senkron yapmadan döner; seçim o arada birkaç saniyelik eski durumu okuyabilir. Bu bilinçli bir ödünleşimdir: bekleyen seçimi kilidi beklemez; spareto ve parts2world yazmadan önce işin durumunu yeniden denetler, durdurulan Trodo işçisi her ürünü ziyaretten önce görünüme karşı denetler. Sayfadaki arama (#617) üç indeksli kimlik kümesinin birleşimidir: mağazayla aynı tedarikçi satırı eşleşmesi (`db/search.sql`), üretici parça numarası (`db/enrichment-search.sql` içindeki kısmi `enrichment_product_states_part_number_search_idx`) ve yalnız zenginleştirilmiş satırlarda OEM numaraları (`product_enrichments_oem_search_idx`); her küme birincil anahtardan okunur. `search_compact` değişirse bu indeks de `REINDEX INDEX enrichment_product_states_part_number_search_idx` ile yeniden kurulur.

Gizlenen tedarikçi OEM'i (#865): `enrichment_valid_data`, OEM'i gizli tedarikçi satırlarının (`commerce_item_overrides.hide_oem`, ürün düzeyinde `product_overrides.hide_supplier_oem`'dan izdüşer) tedarikçi OEM'iyle eşleşmiş kayıtlarını (`match_basis.type='oem_reference'` ve `referenceSource` `supplier_oem` ya da boş) dışarıda bırakır; birebir parça, muadil kod ve kendi parça kodu (`original_manufacturer_part_code`, `replica_part_code`) eşleşmeleri kalır. Koşul `NOT (… AND EXISTS …)` biçimindedir: planlayıcı küçük override tablosunu tek bir hash'li SubPlan olarak okur, anti-join gibi join sırasını değiştirmez. Böylece paylaşım (`product_enrichment_shared_links`), marka/model listeleri (`storefront_make_fits`/`storefront_model_fits`), `storefront_enrichments`'tan okunan kategori yerleşimi (kategori listeleri, Bakım Robotu, ilgili ürün önerileri) ve panel durumu (`enrichment_product_states`) aynı kuralı izler; ürünün başka geçerli kaynağı yoksa bu yerlerden de düşer; ham `product_enrichments` ve `product_vehicle_fitments` satırları silinmez, gizlilik kalkınca veri geri gelir. İşi bitmiş (`complete`/`partial`) ama verisi bu yüzden düşen satır `enrichment_product_candidates`'te `not_found` sayılır, yani yeniden `pending` olmaz ve toplayıcılar (durdurulan Trodo, spareto) onu döngüde yeniden toplamaz; önceliği `pending`'in arkasındadır, böylece aynı ürünün bekleyen başka bir teklifi varsa temsilci o olur ve toplanır. `commerce_item_overrides` üzerindeki deyim düzeyi trigger'lar yalnız `hide_oem` açık olan ya da değişen satırları (fiyat/ad/gizlilik düzenlemelerini değil) paylaşım kuyruğuna, ürünlerini durum kuyruğuna yazar. Trigger'lar her kurulumda yeniden yaratılmasın diye yalnız yoksa oluşturulur (gövde değişikliği için `CREATE OR REPLACE FUNCTION` yeter); trigger'ları ilk kuran kurulum o anda gizli olan ürünleri durum kuyruğuna bir kez ekler. Yönetimdeki "Tedarikçi OEM alanını gizle/yeniden göster" eylemi kuyrukları kendisi boşaltmaz (kuyrukta tam yeniden kurma işareti varsa istek içinde çalışırdı): mağaza bağlantılarını uygulama sürecindeki 5 sn'lik arka plan senkronu (`src/instrumentation.ts`), panel durumunu sayfanın okuma öncesi boşaltması uygular; değişiklik birkaç saniye içinde görünür. Zenginleştirme aynı kaydı yeni `imported_at` ile yeniden yazsa da kayıt gizli kaldıkça dışarıda kalır. Operasyon: görünüm tanımları yalnız `npm run db:setup` (ya da `enrichment:prepare`) ile değişir; işçiler açılışta şema uygulamaz (#921).

`/yonetim/urun-verileri` kapsamı, durumları, zenginleştirme metrikleri ve son 24 saat hızını tekil ana ürünlerle hesaplar. Toplama hızı kartı süreç içinde bir dakika önbelleklenir. Şema canlıda `release-aws` ile gelen `db:setup` içinde uygulanır.

## Fiyat listesi ürünleri (#1075)

Dinamik'in yalnız fiyat listesinde olan, stok listesinde satırı olmayan (`stock_data IS NULL`) ve hiçbir ana ürüne bağlanmamış kodları satılamaz, bu yüzden mağazanın bekleyen kuyruğuna (`enrichment_product_states`) hiç girmez. Zenginleşenler #1068 ile "Gelince haber ver" kartı olur (`storefront_price_only_items`). Bu kodlar spareto ve parts2world'e ortak, ikincil bir kademe olarak verilir (`src/modules/enrichment/price-only-queue.ts`):

- **Kayıt:** kuyruk ayrı bir tablo değil, satırların eski `product_enrichment_jobs` işleridir (yerelde ~379 bin `pending` iş, neredeyse hepsinin markası boş; ~20 bin satırın işi yok). Bir iş yalnız kodu ve markası canlı satırla aynıyken aranır, bu yüzden merge tek başına hiçbir şeyi değiştirmez. `enrichment:price-only -- enqueue` eksik işleri ekler, kodu/markası/OEM'i farklı açık işleri canlı kimliğe hizalayıp `pending` yapar (yalnız açılmış markalar değil, tüm markalar: parts2world'ün `match` adımı işleri okur); ikinci koşu hiçbir şey yazmaz.
- **Uygun satır:** Dinamik, fiyat listesinde (`presence='present'`), çakışmasız, ürün bağlantısız, işi `pending` ve hizalı; aynı marka anahtarı + parça numarasıyla bir ana ürün varsa atlanır (o ürün mağaza kuyruğundan zenginleşip paylaşılır).
- **spareto:** yalnız `enrichment_price_only_brands` tablosunda açılmış markaların satırlarını, spareto'nun henüz `found`/`not_found` demediklerini arar; parts2world arşivinde eşleşen satırlar sona kalır (onları parts2world alır), sonra ters hash sırası. Sıra `supplier_items_brand_label_idx` üzerinden okunur (yerelde 5 marka, ~70 bin satır: ~0,6–0,8 sn).
- **parts2world:** marka listesine bakmaz; arşiv makalesiyle eşleşmiş (`parts2world_job_articles`) tüm uygun satırları alır (yerelde ~42 bin satır, ~0,8 sn).
- **Pay:** iki işçi de bekleyen turunda `--price-only-share F` ya da `ENRICHMENT_PRICE_ONLY_SHARE` kadarını bu kademeye verir (0–1 arası, varsayılan 0: kapalı). 0,2'de her beşinci arama fiyat listesi kodudur; mağaza sırası korunur ve bir taraf bitince diğeri devam eder. Hız ve bekleme aralıkları değişmez.
- **Canlıdaki değer (#1652, 2 Ara 2026):** AWS toplayıcı görevleri (spareto-collect, enrichment-fallback, p2w-collect) `ENRICHMENT_PRICE_ONLY_SHARE` vermez; etkin değer 0'dır, yani bu kademe canlıda kapalıdır. Mac döneminde 0,3 ile üretilen kartlar yerinde durur. Açmak için önce #1567'nin gözlem süresi kapanmalı ve satılabilir bekleyen kuyruk küçülmeli; sonra 0,2 ile başlanır. Bu, infra'da `PRODUCTION_*` ortam değişkeni ve sahip onaylı App dağıtımı gerektirir; ölçüm aşağıdaki gibi yapılır.
- **Kayıt ve sayaç:** bu aramalar `enrichment_source_attempts.queue='price_only'` ile yazılır. spareto'nun marka isabet oranları (`brandRateSql`) bunları saymaz; parts2world turu ilerlemesi bekleyen turda bunları da sayar. Açık markaların kapsam / aranan / zenginleşen / yayında / kalan sayıları `npm run enrichment:price-only -- status` ile görülür (panel kartı kaldırıldı). `/yonetim/urun-verileri` → Kaynaklar sekmesi bunun yerine iki tablo gösterir: "Verinin kaynağı" (verisi yazılan ürünler kaynağa göre; bir dakika önbellekli) ve "Markalara göre zenginleştirme" (ürünler sayfasındaki ana ürünler marka başına; 5 dakika önbellekli).

```bash
npm run enrichment:price-only -- enqueue                       # işleri ekler/hizalar; sonra parts2world eşleşmesi:
npm run enrichment:parts2world -- match
npm run enrichment:price-only -- enable BLUEPRINT DELPHI SWAG VALEO FEBI --note "ilk parti"
npm run enrichment:price-only -- disable VALEO
npm run enrichment:price-only -- status                        # marka başına sayılar + her işçinin sıradaki 10 kodu
```

Canlıda operations görevi olarak doğrudan çağrılır: `node --conditions=react-server --import tsx scripts/enrichment-price-only.ts <komut>`.

`enqueue` yalnız açık işleri (`pending`/`not_found`/`review`) hizalar; `complete`/`partial` bir işi yeniden açmaz (açsaydı ürünün zenginleştirmesi gizlenirdi). İlk koşu ~380 bin işi günceller: paylaşım kuyruğu tek bir tam yeniden kurmaya döner (yerelde 10–20 sn) ve tabloda ~380 bin ölü satır kalır (autovacuum toplar). Pay, `db:setup` uygulanmadan yükseltilmez: `price_only` kuyruk değeri yoksa aramaların kaydı yazılamaz.

**GKL ve VICTOR REINZ (#1111).** Dinamik VICTOR REINZ kodlarını markanın tam adıyla yazar (`VICTOR REINZ 61-36960-00`); eşleşme sözleşmesi eskiden yalnız tek kelimelik öneki atıyordu, bu yüzden spareto `61-36960-00`'ı hiç aramıyor ve markanın kendi sayfasını reddediyordu (önceki 0/65, #1068 örneği 0/53). Artık kodun başındaki marka adı kaç kelime olursa olsun atılır (`KIT KTB`, `ELWIS ROYAL` de aynı yapıda); spareto bu markayı `VICTOR REINZ` adıyla, URL'de `reinz-` önekiyle listeler, Trodo `REINZ` der (takma ad). Düzeltmeden sonra 60 kodluk kuru örnek: 52 bulundu (45 aynı parça, 7 muadil), 38'i (%63) Türkçe etiketli kategoriyle yayına uygun; kalanların çoğu spareto'nun tipsiz `goods-to-assign` sayfaları. GKL ise Dinamik'in kendi 6 haneli kodlarıyla gelen kaporta/plastik parça markasıdır: spareto'da marka yok (marka ve kod aramaları yalnız başka markaların aynı numaralı kartlarını getirir), fiyat listesi satırlarında OEM alanı da yok; kapalı kalır. parts2world'ün site araması olmadığı için yalnız eski arşivdeki makalelere ulaşır ve arşivde (`parts2world_articles`) ne REINZ ne GKL makalesi var: iki marka da parts2world'den gelmez. Arama/listeleme anahtarları da (#1117) kodun her kelime son ekinden türetilir (`supplierPartKeys()`, SQL'de `enrichment_supplier_part_keys()`): Trodo arama ürünleri `VICTOR REINZ 61-36960-00` için de bulunur ve işçi eşleşmeye tedarikçi etiketinin yanında ana markayı da verir; eski `REINZ` marka anahtarlı arama ürünleri `db:setup` ile `VICTORREINZ`'e yeniden yazılır. SQL anahtarları (`enrichment_part_key()`, `enrichment_brand_key()`) da `partKey()`/`manufacturerBrandKey()` gibi aksanları katlar (#1139): eskiden ASCII olmayan harfi atıyorlardı (`LUBRİCO` → `LUBRCO`), bu yüzden `createRun` sorgu anında tedarikçi markasını TS'in yazdığı anahtarlarla (`LUBRICO`) eşleştiremiyordu; saklanan anahtarlar bozuk değildi. `db:setup` arama ürünlerinin marka anahtarını saklanan üreticiden yeniden hesaplar; takma ad değişiklikleri ve SQL/TS arasındaki olası sapmalar böylece kendiliğinden düzelir.

**Açılış sırası:** `db:setup` → `enqueue` → `parts2world match` → `enable` → toplayıcı görevlerinde `ENRICHMENT_PRICE_ONLY_SHARE` → 24 ve 72 saatte ölçüm. Pay süreç başlarken okunur; zamanlanmış her ECS koşusu yeni süreçtir. Ölçüm sorguları:

```sql
-- Kaynak başına arama ve isabet (son 24 saat)
SELECT source,count(*) FILTER (WHERE outcome<>'blocked') AS aranan,count(*) FILTER (WHERE outcome='found') AS bulunan
FROM enrichment_source_attempts WHERE queue='price_only' AND attempted_at>now()-interval '24 hours' GROUP BY 1;
-- Kart olan fiyat listesi kodları
SELECT count(*) FROM storefront_price_only_items;
```
