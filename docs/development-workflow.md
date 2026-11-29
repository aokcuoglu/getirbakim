# Geliştirme, sürümleme ve yayın politikası

Karar tarihi: 11 Ekim 2026. Bu rehber sonraki geliştirme ve düzeltmelerin varsayılan çalışma akışıdır. Kullanıcının işe özel güncel talimatı önceliklidir. Ajanlar işe başlamadan önce bu rehberi okumalıdır.

## Geliştirme akışı

**Yerel inceleme → ayrı worktree → GitHub Issue → geliştirme ve doğrulama → PR → `dev` merge.**

1. Yerelde mevcut durumu, ilgili kodu ve çalışma ağacını incele. Ana checkout'taki devam eden işleri koru.
2. Güncel `origin/dev` üzerinden işe özel, ayrı worktree oluştur. Değişiklikleri bu worktree'de yap; ana checkout veya başka işe ait worktree'de geliştirme yapma.
3. Dosya değiştirmeden önce GitHub Issue aç. Amaç, kapsam ve kabul kriterlerini yaz. Issue numarası belli olduktan sonra branch adını `<tür>/<issue>-<kısa-konu>` biçimine getir: `feat/142-basbug-product-admin`, `fix/146-stock-filter`, `docs/145-development-release-policy`. Kapsam açıkça mevcut bir Issue'ya aitse o Issue'yu kullan.
4. Yalnızca ilgili işi uygula. Başka çalışmaların değişikliklerini PR'a taşıma; onların dosyalarını, commit'lerini veya worktree'lerini temizleme. Ortak yerel veritabanına yazan işlemler de diğer worktree'leri etkileyebilir; veri işlemlerinin kapsamını ayrıca kontrol et. `npm run db:setup` öncesi dalı `origin/dev` üzerine rebase et (betik gerideki dalı reddeder; bilinçli geçiş `DB_SETUP_ALLOW_STALE=1`) ve ortak kurulumu diğer oturumlara haber vererek çalıştır.
5. Değişikliğe uygun testleri, tür kontrolünü ve lint'i çalıştır. Arayüz değişikliklerini tarayıcıda masaüstü ve mobil görünümle doğrula. CI'daki zorunlu kontrolleri koru; geçmeyen kontrollerle merge yapma.
6. Hedefi `dev` olan PR aç. Başlıkta commit türünü kullan; açıklamada problem, ortaya çıkan davranış, doğrulama ve varsa migration/operasyon ihtiyacını yaz. `Closes #<issue>` ile Issue'yu bağla. Issue ve PR etiketlerini tutarlı uygula.
7. Güncel PR commit'i için zorunlu CI kontrolleri geçtikten sonra `dev`'e merge et. Kullanıcının farklı hedef veya bekleme talebi yoksa bu adım çalışma kapsamına dahildir; yeniden izin isteme. Korumaları atlama.
8. Issue/PR bağlantılarını, doğrulama sonucunu ve merge durumunu bildir. Worktree temizliği sırasında yalnız bu işe ait, merge edilmiş ve kirli olmayan worktree'yi kaldır; diğerlerini koru.

`db/*.sql` dosyaları her yayında, önceki sürüm trafik alırken yeniden koşar; ikinci koşu hiçbir tablo veya görünümde ACCESS EXCLUSIVE almamalıdır (#925, #954). Yeni kolon `pg_attribute` bekçili `DO $$` bloğuyla yalnız eksikse eklenir (`ADD COLUMN IF NOT EXISTS` boşa da kilitler); görünüm geçici `pg_temp.setup_view_probe` görünümüyle `pg_get_viewdef` karşılaştırılarak yalnız tanımı değişince değiştirilir (örnek `db/commerce.sql`; kolon silme/yeniden sıralama yine `DROP VIEW` ister); sıcak tablodaki tetikleyici `tgrelid` + `tgname` bekçisiyle yalnız yoksa oluşturulur; her `CREATE INDEX` `pg_index` + `indrelid` bekçili `DO $$` bloğunda yalnız yoksa oluşturulur (`CREATE INDEX IF NOT EXISTS` boşa da SHARE alıp yazıcıları bekletir, #964, #993). `npm run test:setup-locks` (CI) bunları izole şemada denetler. Kurulum dosyaları koşulsuz `ANALYZE` veya tüm tabloyu tarayan bakım (arama sözlüğü yeniden kurulumu vb.) içermez; bunlar `scripts/setup-maintenance.ts` içinde COMMIT'ten sonra koşar, yoksa önceki görünüm kilitleri boyunca okuyucuları bekletir (#1054). Süreler için `node --env-file=.env.local --import tsx scripts/setup.ts --dry-run` şemayı geri alarak dosya başına süreyi yazdırır; her kurulum sonunda toplam süreyi, en yavaş üç dosyayı ve ACCESS EXCLUSIVE kilit penceresini tek satırda loglar. `--dry-run` yalnız bu dalın şemasına zaten getirilmiş bir veritabanı içindir, asla production'da koşmaz: eksik işlem içi indeksleri geri almadan önce SHARE kilidiyle yine kurabilir ve 1/3/4/8 advisory kilitlerini tutar (yerel tedarikçi içe aktarımlarını bekletir).

Yerel sunucu başlatırken port çakışmasını kontrol et. `.env.local`, API yanıtları, veri snapshot'ları, tokenlar ve erişim bilgileri Git'e girmez. Next.js kodu değişecekse `AGENTS.md` içindeki kurala göre kurulu sürümün ilgili rehberini önce oku.

## Commit ve branch adları

Commit ve PR başlıklarında [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) kullanılır: `<tür>(<alan>): <somut değişiklik>`.

| Tür | Kullanım | Örnek |
| --- | --- | --- |
| `feat` | Yeni özellik veya belirgin işlev geliştirmesi | `feat(suppliers): depo stoklarını yönetimde göster` |
| `fix` | Hatalı davranışın düzeltilmesi | `fix(stock): eksik depo verisini stok yok sayma` |
| `perf` | Performans iyileştirmesi | `perf(sync): değişiklik sorgusuna indeks ekle` |
| `refactor` | Davranışı koruyan kod düzenlemesi | `refactor(admin): ortak filtre bileşenini ayır` |
| `docs` | Dokümantasyon | `docs(workflow): geliştirme politikasını tanımla` |
| `test`, `ci`, `chore` | Test, CI ve bakım işleri | `ci(deploy): otomatik Contabo yayınını kapat` |

Uyumluluğu bozan değişikliklerde `!` ve açıklayıcı `BREAKING CHANGE:` gövdesi kullanılır; etkiler ve geçiş adımları Issue/PR'da yazılır. Commit gövdesinde veya başlığının sonunda Issue numarası belirtilir. Küçük, anlamlı commit'ler tercih edilir.

## GitHub etiketleri

Her Issue ve PR'a bir ana iş türü ve en az bir alan etiketi verilir. Birden fazla alan etkileniyorsa ilgili alanlar birlikte kullanılabilir. Eksik etiket aynı ad ve açıklamayla oluşturulur.

| Etiket | Anlamı |
| --- | --- |
| `enhancement` | Özellik (`feat`) |
| `bug` | Hata düzeltmesi (`fix`) |
| `documentation` | Dokümantasyon (`docs`) |
| `refactor` | İç düzenleme veya performans (`refactor`, `perf`) |
| `ci` | CI veya deploy workflow değişikliği |
| `maintenance` | Diğer bakım ve test işleri (`chore`, `test`) |
| `area:admin`, `area:suppliers`, `area:catalog`, `area:commerce`, `area:platform` | Yönetim, tedarikçiler, katalog, ticaret veya altyapı alanı |
| `release:minor`, `release:patch`, `release:major` | Özellik, düzeltme veya uyumluluk bozan değişikliğin planlanan sürüm etkisi |

Davranış değişikliği taşıyan işlerde sürüm etkisi etiketi kullanılır; salt dokümantasyon/CI işine kendiliğinden ürün sürümü atanmaz. Etiketler sınıflandırma içindir; sürüm yayımlamaz ve deploy başlatmaz.

## `main` sürümleri ve Git tag'leri

`dev` geliştirmelerin birleştiği branch'tir. `main` production'a çıkabilecek sürümlü kodu temsil eder; AWS yayını `main` üzerinden elle tetiklenir (aşağıdaki deploy kararı). Rutin `dev` merge'i `main` merge yetkisi vermez; `main`'e push, `dev` → `main` merge veya `main`'i değiştiren her işlem (doğrudan push, `gh api` ref güncellemesi dahil) öncesinde kullanıcının **açık onayı** alınır. Onay istenirken sürüm numarası ve kapsam gösterilir; bir sürüm için verilen onay sonrakini kapsamaz. `main`'e doğrudan commit veya hotfix push yapılmaz; acil düzeltmeler de `dev` üzerinden sürüm PR'ı ile gider. `main`'e geçiş, sürüm hazırlığı ve GitHub Release oluşturma kullanıcının sürüm çıkarma talebi kapsamında yapılır.

Sürüm numarası [SemVer](https://semver.org/) biçimindedir: `MAJOR.MINOR.PATCH`. Önemli, geriye uyumlu özellikler `feat` olarak sınıflandırılır ve `main` sürümünde **MINOR** artırılır. Bir sürüm birden fazla işi içerebilir; en yüksek etki sürüm artışını belirler.

| İçerik | Artış | Örnek |
| --- | --- | --- |
| Yeni veya önemli, geriye uyumlu özellik | MINOR; PATCH sıfırlanır | `0.22.3 → 0.23.0` |
| Geriye uyumlu hata düzeltmesi | PATCH | `0.23.0 → 0.23.1` |
| Kararlı API/sözleşmede uyumluluğu bozan değişiklik | MAJOR; MINOR/PATCH sıfırlanır | `1.4.2 → 2.0.0` |

`0.x` geliştirme döneminde kararlılık ve `1.0.0` geçişi ayrıca kararlaştırılır; otomatik olarak büyük sürüm ilan edilmez. Salt dokümantasyon/CI düzenlemesi tek başına ürün sürümü gerektirmez. Her commit veya PR için sürüm tag'i oluşturulmaz; tag tamamlanmış `main` sürümünü işaretler.

Sürüm çıkarırken:

1. `origin/main..origin/dev` kapsamını, son ilgili `main` sürüm tag'ini ve manifest sürümlerini incele. Release içine girecek tüm işleri ve sürüm etkilerini listele; ilgisiz veya hazır olmayan işleri dahil etme.
2. Sürüm hazırlığını ayrı worktree/branch ve Issue ile takip et. `package.json` ve `package-lock.json` sürümlerini birlikte güncelle. `CHANGELOG.md` dosyasına sürümün özelliklerini, düzeltmelerini, Issue/PR bağlantılarını ve varsa migration adımlarını yaz; dosya yoksa ilk sürüm hazırlığında oluştur.
3. Hazırlığı kontrol ve PR üzerinden `dev`'e merge et. Sonrasında kapsamı belirli `dev` → `main` sürüm PR'ını aç; sürüm etiketini ve doğrulamayı ekle. Merge'den hemen önce kullanıcıdan açık onay al; onaylanan sürüm kapsamı ve zorunlu CI geçtikten sonra merge et. Merge deploy başlatmaz.
4. İlgili `main` merge commit'ine açıklamalı (annotated) `vX.Y.Z` Git tag'i koy ve aynı sürümün GitHub Release notlarını yayımla. Tag ve Release notlarında sürüm kapsamını ve PR'ı belirt. Mevcut tag'leri taşıma, silme veya üzerine yazma.
5. Merge, sürüm numarası, tag ve Release bağlantısını bildir.
6. Production yayını ayrı adımdır: kullanıcı açıkça onaylarsa `main` üzerinden `release-aws` workflow'unu sürüm girdisiyle elle tetikle (`gh workflow run release-aws.yml --ref main -f version=X.Y.Z`; depo sahibinin hesabıyla), sonucu ve smoke testleri bildir.
7. Sürümde `data/vehicle_type_oil_specs.csv` veya `scripts/import-vehicle-oils.ts` değiştiyse: `release-aws` / `db:setup` bu veriyi içe aktarmaz. CHANGELOG "Deploy and operations" bölümüne yaz ve yayından sonra operations görevinde `scripts/import-vehicle-oils.ts` çalıştırılmasını hatırlat (`release-check` skill'inde `ecs run-task` biçimi var). AWS'de bunun için tanımlı bir otomasyon yoktur; açık iştir (#565).

11 Ekim 2026 itibarıyla `main` geçmişindeki en yüksek normal sürüm tag'i `v0.22.0`, mevcut paket sürümü ise `0.1.0`'dır. Eski GitHub Release kayıtları da legacy döneme aittir. Sonraki sürüm hazırlığında ilgili yeni sistemin tag geçmişi esas alınarak manifestler uyumlu hale getirilir; eski etiketlerden veya `0.1.0` değerinden bağımsız, geriye giden sürüm üretilmez. Bu politika çalışması sürüm artırmaz.

## Deploy ve staging kararı

Karar tarihi: 14 Kasım 2026 (11 Ekim 2026 Contabo kararının yerine geçer).

- Production AWS'tedir. Yayın, `main` üzerinden `release-aws.yml` workflow'unun elle (`workflow_dispatch`) tetiklenmesiyle yapılır. GitHub ortam onayı yerine koruma işi vardır: dal `main` değilse, tetikleyen depo sahibi değilse veya `version` girdisi `package.json` sürümüne eşit değilse CI'dan ve AWS'den önce durur. Değişkenler ve `INFRA_DEPLOY_KEY` depo düzeyindedir. `main`'e push/merge kendi başına deploy etmez.
- CI varsayılan olarak GitHub-hosted koşar; depo private olunca `CI_RUNS_ON` değişkeniyle sahibin Mac'indeki self-hosted runner'a alınır ([CI için Mac runner](ci-mac-runner.md)). Depo public iken runner kaydedilmez, değişken tanımlanmaz.
- Akış: `dev`'de geliştirme → kullanıcı onayıyla sürümlü `dev → main` merge → kullanıcının ayrı ve açık yayın onayıyla `release-aws` tetikleme. İki onay birbirinin yerine geçmez.
- `dev` merge'i hiçbir ortama deploy etmez. Staging yoktur; kurulması kullanıcının ayrı talebiyle tasarlanır.
- Contabo'ya otomatik deploy yapılmaz. Eski `deploy-production.yml` / `deploy-staging.yml` workflow'ları GitHub'da devre dışıdır ve açık talep olmadan etkinleştirilmez.
- CI kontrolleri zorunludur; geçmeyen kontrollerle `dev`'e de `main`'e de merge yapılmaz. Deploy workflow'larını açık talep olmadan değiştirme veya tetikleme.
- Mevcut canlı servisler, zamanlayıcılar, yedekler ve veriler bu karar nedeniyle durdurulmaz veya silinmez.

Operasyon dosyaları tarihsel bilgi olarak [geçiş rehberinde](deployment-migration.md) korunur; buradaki güncel yayın politikası önceliklidir.

## Bellek günlüğü ve ölçümü (#1262, #1461)

- Üretimde sunucu başlarken bir `Memory limits: heapLimit=… total=… constrained=…` satırı, sonra her `MEMORY_LOG_INTERVAL_MS` (varsayılan 300000 = 5 dk; `0` kapatır) bir `Memory:` satırı yazar (`src/lib/memory-log.ts`):
  `Memory: rss=… heapUsed=… heapTotal=… external=… arrayBuffers=… caches=<giriş>/<MB>MB hit=<yüzde>% evicted=<adet> top=<ad>:<giriş>:<MB>MB,… topEntries=<ad>:<giriş>,…`
  `caches=` belirteci #1461'den önce `<giriş>/<kimlik sayısı>` idi, artık `<giriş>/<MB>MB`; harness yalnız `Memory:` önekine bakar. `hit` ve `evicted` bir önceki satırdan beri olan değişimdir (`hit`: okumaların bellekten karşılanan payı, bayat sunulanlar dahil). `top` ağırlığa göre ilk 6 önbellek, `topEntries` giriş sayısına göredir; adlar `staleCache`/`ttlCache`/`sharedLoads` çağrılarındaki `name` değeridir (yeni önbelleğe ad verin, yoksa `cache#<n>` görünür). OOM ile öldürülen bir görev böylece iz bırakır: `rss − heapTotal − external` büyüyorsa sorun V8 yığını değil, yerel bellek/parçalanmadır; `heapUsed` yığın sınırına (`heapLimit`) yaklaşıyorsa yığındır, hangi önbelleğin büyüdüğü `top=`/`topEntries=` ile okunur. Uygulama imajı glibc malloc arena sayısını `MALLOC_ARENA_MAX=2` ile sınırlar (#1278): 2 GB / 1 vCPU Docker taramasında yerel bellek ~400 MB'tan ~220 MB'a indi.
- `staleCache` değerleri yaklaşık bayt cinsinden tartılır (`weigh`: `weighIds` 64 B/kimlik, `weighStrings`, `weighJson` yalnız küçük değerler için, `weighBuffer`; `weigh` yoksa giriş başına 128 B; her girişe anahtarın uzunluğu eklenir) ve her önbelleğin `maxWeight` bayt sınırı vardır. Bunların üstünde süreç geneli bir bütçe vardır: `STALE_CACHE_MAX_MB` (varsayılan 256; `0` kapatır; her yüklemeden sonra okunur) aşılınca, tüm önbellekler arasında en uzun süredir kullanılmayan, oturmuş ve 4 KB'tan büyük giriş çıkarılır (bekleyen girişe ve yeni yüklenene dokunulmaz). Oturmuş bir giriş Promise tutmaz, yalnız değeri: Node 22'de (üretim imajı #1464'e kadar; artık Node 24) AsyncLocalStorage `async_hooks` tabanlıdır ve istek içinde yaratılan her Promise o isteğin depolarını (Next/React istek önbellekleri dahil) ayakta tutar; Promise saklayan bir önbellek girişi bunları girişin ömrü boyunca bellekte tutardı. Yerel `MemoryStore` (CACHE_URL yok) 1000 girişle sınırlıdır. Arka plan yüklemeleri (TTL yenilemesi ve çağıranın eski değerle ayrılabildiği yeniden yüklemeler) süreç genelinde `STALE_CACHE_BACKGROUND_LOADS` (varsayılan 4; `0` = sınırsız, geri alma yolu) ile sınırlıdır; fazlası sırada bekler, giriş eski değeri sunmaya devam eder (#1471). `/api/health` havuzdan bağlantı beklemesin diye kendi tek bağlantısını kullanır; bellek günlüğü satırı sonunda `pool=<açık>/<boşta>/<bekleyen> bg=<çalışan>/<sıradaki>/<düşen>` yazar. Sıra uzunlukla (`STALE_CACHE_BACKGROUND_QUEUE`, varsayılan 25 × sınır, `0` = sınırsız) ve 60 sn bekleme süresiyle sınırlıdır; taşan yükleme sessizce düşer (yenileme sonraki okumada yeniden denenir), bir çağıranın beklediği yükleme ise hiç düşmez, hemen başlatılır.
- Ön plandaki ağır liste sorguları da kapıdan geçer (#1479, `src/lib/load-gate.ts`): `STALE_CACHE_FOREGROUND_LOADS` (varsayılan 6; `0` = sınırsız, geri alma yolu) sorgu aynı anda çalışır, fazlası `STALE_CACHE_FOREGROUND_QUEUE` (varsayılan 4 × sınır; `0` = sınırsız) uzunluğunda sırada en çok `STALE_CACHE_FOREGROUND_WAIT_MS` (varsayılan 10000 = havuz bağlantı zaman aşımı; soğuk üretim sorguları ~20 sn sürebilir; `0` = sıra yok) bekler, sonra havuza hiç değmeden reddedilir (`LoadShedError`, `code = "LOAD_SHED"`). Kapı yalnız sorgunun çalıştırılmasını sarar; içeride başka bir kapılı bölümü, önbellek yüklemesini veya slot alabilecek bir işi beklemek kilitlenme yaratır, süzgeç ve kimlikler kapıya girmeden hesaplanır. Reddedilen sorgu yüklemeyi düşürür: `staleCache` önceki ya da saklı değeri sunar (hata günlüğü yazmaz), sunacak değeri olmayan anahtar `error.tsx` ("Şu anda bu alanı açamıyoruz.") görür, 404 değil. Arka plan yüklemeleri (yukarıdaki slotlarda çalışanlar) kapıyı atlar. Sayfa render'ında iptal sinyali yoktur (Next 16.3.8); yalnız sinyal taşıyan çağrılar (öneri rotası) sıradan çıkar. `Memory:` satırı sonunda `fg=<çalışan>/<sıradaki>/<reddedilen>` ve ağır şerit için ` fgh=<çalışan>/<sıradaki>/<reddedilen>` yazar (#1481); `/api/search/suggest` ve partner araması reddedileni 503 + `Retry-After` yanıtlar.
- Ağır şerit (#1481): 30 sn / 64MB'lık sorgular (`catalog.searchOrder`, `catalog.priceOrder` yazan inşa, `catalog.pricedPageIds`) kapının ayrı bir şeridinde çalışır: `STALE_CACHE_FOREGROUND_HEAVY_LOADS` (varsayılan 3; `0` = sınırsız; havuz 15: arka plan 4 + liste 6 + ağır 3 = 13); sıra uzunluğu ve bekleme süresi ortaktır. Şeritler birbirinden bağımsızdır, iç içe geçmez; ağır bölüm de kapılı başka bir bölümü beklemez. `catalog.pricedListedIds` ve `home.productIds` normal liste şeridindedir. Reddedilen arama sırası ya da fiyat sırası inşası anahtarı tutmaz ve hata günlüğü yazmaz (sıradaki istek yeniden dener); `buildPriceOrder` bu durumda `LoadShedError` ile reddeder, çağıranlar yutmaz. Filtreli listenin derin sayfası reddedilen inşada canlı okur. Ana sayfa reddedilen ürün şeridini ya da koleksiyon ürünlerini boş gösterir (başlık gizlenir, koleksiyon alt kategori kutularına döner).
- `npm run harness:burst -- <taban-url> --log <sunucu-günlüğü> [--count 1000] [--over-ms 60000] [--abort-ms 2000] [--health-ms 1000] [--mode listing|search|price] [--page <n>]`: soğuk `/kategori/<kategori>/<marka>` URL'lerinin patlamasını yeniden üretir (benzersiz URL'ler süreye eşit dağıtılır, istemciler `--abort-ms` sonra vazgeçer, `/api/health` yoklanır) ve durum dağılımı, sağlık sonucu, günlükteki `timeout exceeded when trying to connect` sayısı ile en yüksek `pool=` bekleyen/`fg=` değerlerini basar; `--mode search` `/katalog?q=<kategori> <marka>&sort=…` aramalarını, `--mode price` `/kategori/<kategori>/<marka>?sort=price-asc|price-desc` fiyat sıralı listeleri patlatır (ağır şerit; `--page <n>` `&page=` ekler, derin sayfa saklı fiyat sırasına ulaşır) ve `Peak fgh:` satırı basar; sağlık hatası ya da bağlantı zaman aşımı varsa çıkış kodu 1, 3000 portunda 2. Sunucuyu her koşu için yeni başlatın (URL'ler soğuk olmalı): `STOREFRONT_WARMUP=0 MEMORY_LOG_INTERVAL_MS=5000 next start -p <port> > <günlük>`.
- Yerel yeniden üretim: Node 24 bu davranışı göstermez; `node --no-async-context-frame` Node 22'nin AsyncLocalStorage davranışını verir. Sunucuyu `next build --webpack` çıktısından (`.next/standalone`, `static` ve `public` kopyalanmış) `PORT=… HOSTNAME=127.0.0.1 MEMORY_LOG_INTERVAL_MS=15000 MEMORY_PROBE=1 node --no-async-context-frame --expose-gc --max-old-space-size=1280 server.js` ile başlatın. `MEMORY_PROBE=1` (üretimde ASLA ayarlanmaz) `SIGUSR2` ile bir sonda açar (işleyici kurulunca `Memory probe: armed pid=<pid>` yazar): `MEMORY_PROBE_DIR` ayarlıysa oraya `.heapsnapshot` yazar, `--expose-gc` varsa önbellekleri sırayla boşaltıp `Cache probe: <ad> entries=… weighed=… freed=…MB` satırlarını yazar (ortak tutulan bellek, onu tutan ilk boşaltılan önbelleğe yazılır).
- `npm run harness:memory -- <taban-url> (--pid <pid> | --container <ad>) [--log <sunucu-günlüğü>] [--rounds 6] [--limit 300] [--concurrency 4] [--images 4] [--urls <dosya>] [--filters] [--searches <dosya>] [--user-agent <ua>] [--probe]`: üretim derlemesini turlar halinde gezer (sitemap, yoksa marka→model→model×kategori→ürün bağlantıları ve sayfa başına birkaç `/_next/image`), her turdan sonra RSS, sayfa türüne göre ortalama süre ve sunucunun son `Memory:` satırını basar. `--filters` liste değişkenleri ekler (sıralar, derin sayfalar, stokta olanlar, sayfadaki marka/özellik bağlantıları). `--searches` dosyasındaki terimleri `/katalog?q=` olarak gezer, ama yalnız tarayıcı kullanıcı aracıyla (`/bot|crawl|spider|slurp|preview|headless|lighthouse/i`; varsayılan `getirbakim-memory-bot`): bu durumda `recordSearch` `search_query_stats`'a yazmaz; başka bir kullanıcı aracıyla `--searches` reddedilir. `--probe` (`--pid` ve `--log` ister) son turdan sonra, günlükte aynı pid'li `Memory probe: armed` satırını gördüyse `--pid`'e `SIGUSR2` yollar (işleyicisi olmayan süreç SIGUSR2 ile ölür; satır yoksa yollamaz) ve `Cache probe:` satırlarını basar. Sunucuyu `MEMORY_LOG_INTERVAL_MS=15000` ile başlatın.
