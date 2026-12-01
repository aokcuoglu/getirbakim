# AWS geliştirme ortamı (dev)

Yerel geliştirmede Mac'te veritabanı ve görsel verisi tutulmaz (#1566, epic #1565). `npm run dev` Mac'te çalışır; veritabanı AWS'teki **dev RDS**'tir, ürün görselleri **dev S3 kovasındadır**. Production'dan ayrıdır: canlı veritabanına yazmaz, canlı müşteri verisi içermez. Kaynaklar `getirbakim-infra` reposundaki `GetirbakimProduction-Dev` stack'indedir (infra #44, README "Dev environment").

```
Mac (next dev) ─► localhost:15433 ─► SSM tüneli ─► tünel görevi (ECS getirbakim-dev) ─► dev RDS (PostgreSQL 18)
               └► S3 getirbakim-dev-media-221484883374 (AWS profili getirbakim-dev)
haftalık yenileme (Pazar 07:00 TRT) ─► canlı RDS (salt okuma) ─► pg_dump ─► dev RDS
                                   └► canlı görsel kovası ─► dev görsel kovası
```

Canlı veritabanına bakmak için ayrı bir araç var: [AWS DB tüneli](aws-db-tunnel.md) (`scripts/aws/db-tunnel.sh`, salt-okunur rol). Bu belge yalnızca geliştirme ortamını anlatır.

## Mac kurulumu (bir kez)

1. Araçlar: `brew install awscli` ve `brew install --cask session-manager-plugin`. `pg_isready` ve `psql` için `brew install libpq` (tünel bekçisi `pg_isready`'yi kullanır; yoksa tünel yine çalışır ama düşen bağlantıyı yalnızca oturum kapandığında fark eder).
2. AWS profili: altyapı sahibi `getirbakim-dev` IAM kullanıcısına erişim anahtarı üretir. Anahtar yalnızca `~/.aws/credentials` dosyasında tutulur, repoya ve env dosyalarına girmez:
   ```sh
   aws configure --profile getirbakim-dev      # region: eu-central-1, output: json
   aws sts get-caller-identity --profile getirbakim-dev
   ```
   Bu kullanıcının yetkisi dar: Dev stack çıktıları, dev uygulama/yönetici sırları, dev görsel kovası ve dev tünel görevi. Canlı veritabanına ve canlı kovaya erişemez.
3. Dev ayarlarını `.env.development.local`'e yaz (dosya varsa önce yedeklenir, sırlar ekrana yazılmaz):
   ```sh
   npm run db:tunnel:dev -- --write-env
   ```
   Açık bir `npm run dev` varsa yeniden başlat. Veritabanı havuzu süreç boyunca ilk okunan `DATABASE_URL` ile kalır.

   Yazılan değerler: `DATABASE_URL` (dev uygulama rolü, `localhost:15433`, `sslmode=no-verify`), `S3_BUCKET` / `S3_REGION=eu-central-1`, boş `S3_ENDPOINT` ve `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` (kova erişimi `AWS_PROFILE=getirbakim-dev` profilinden gelir), `ADMIN_EMAIL` / `ADMIN_PASSWORD` (dev `/yonetim` yöneticisi; `db:setup` bunları ister). Diğer değişkenler olduğu gibi kalır.

   **Neden `.env.local` değil (#1579):** `next dev`, `.env.development.local`'i `.env.local`'in üstüne yükler (boş değerler de geçerli sayılır), dolayısıyla yalnız `npm run dev` dev ortamını görür. `.env.local`'i `node --env-file=.env.local` ile çalışan npm betikleri/testler okur. #1568'den sonra Mac'te yerel fabrika ve launchd işi yoktur (zenginleştirme AWS ECS'te koşar); `.env.local`'de yerel veritabanı için `DATABASE_URL` tutulmaz, boş bırak ya da sil. Dev URL'i yalnız `.env.development.local`'de durur, böylece `.env.local` üzerinden çalışan bir betik yanlışlıkla dev veritabanına yazmaz. Betik `.env.local` hedefini yine kabul eder ama uyarı yazar.

`sslmode=no-verify`: RDS sertifikası RDS adına düzenlenmiştir, `localhost`'a değil. Trafik zaten şifreli SSM tünelinin içindedir. node-postgres 8.x `sslmode=require` değerini tam doğrulama olarak yorumlar ve tünelde bağlantıyı reddeder.

## Günlük kullanım

```sh
npm run db:tunnel:dev      # ayrı bir terminalde açık kalır; Ctrl-C kapatır
npm run dev                # ikinci terminalde
```

- **Veritabanı yalnızca kullanılırken çalışır.** Dev RDS her gece 02:00'de (Europe/Istanbul) otomatik durur. `npm run db:tunnel:dev` onu kapalı bulursa başlatır; açılış 5–10 dakika sürer ve betik bu sürede bekler. Gece tünel açık kalırsa veritabanı durunca tünel kendini kapatır; sabah yeniden açman yeterli. Pazar yenilemesi de veritabanını kendisi başlatır.
- **Tünel kendini onarır.** Mac uyuyup uyandığında, ağ değiştiğinde ya da oturum düştüğünde yeniden bağlanır. `pg_isready` art arda üç kez yanıt alamazsa oturumu kendisi yeniler. Tünel görevi 12 saat sonra kendini durdurur; betik bunu görünce yenisini başlatır.
- **Görev paylaşılır.** Başka bir terminalde açık bir tünel görevi varsa betik onu kullanır ve kapanırken durdurmaz. Kendi başlattığı görevi Ctrl-C ile durdurur.
- Yerel port doluysa: `npm run db:tunnel:dev -- --port 15434`. Bu durumda `--write-env --port 15434` ile `DATABASE_URL`'i yeniden yaz.
- Dev yönetici şifresini panoya kopyalamak için: `npm run db:tunnel:dev -- --admin` (`/giris` → dev yönetici e-postası).
- `psql` ile bağlanmak için: `psql "$(grep ^DATABASE_URL= .env.development.local | cut -d= -f2- | sed 's/no-verify/require/')"`. psql'de `require` doğrulama yapmaz.
- Gecikme: her sorgu Türkiye'den yaklaşık 40–50 ms gidiş-dönüş ekler. Çok sayıda ardışık sorgu yapan sayfalar yerelde canlıdan yavaş görünebilir; bu, ortamın kendisinden gelir, tek başına bir performans hatası değildir.

## Veri ve yenileme

- **Haftalık yenileme** her Pazar 07:00'de (Europe/Istanbul) çalışır. Canlı veritabanı salt-okunur bir anlık görüntüden kopyalanır, ayrı bir veritabanına yüklenir, temizlenir ve ancak ondan sonra dev veritabanının yerine geçer. Yenileme başarısız olursa mevcut dev veritabanı olduğu gibi kalır ve alarm e-postası gider.
- **Kişisel veri dev'e girmez.** Sipariş, ödeme, adres, oturum, sepet, bülten, partner trafiği gibi tablolar yalnızca yapı olarak gelir (0 satır). `accounts` tablosu maskelenir: ad `Dev hesap …`, e-posta `hesap-<id>@dev.invalid`, telefon `05000000000`, tüm hesaplar için tek bir rastgele ve atılmış şifre hash'i. Canlı hesaplarla dev'e giriş yapılamaz. Yenilemeden sonra yalnızca dev yöneticisi (`getirbakim-dev/admin` sırrı) giriş yapabilir.
- **Katalog ve ayarlar** olduğu gibi gelir: ürünler, araçlar, tedarikçi verisi, fiyatlar, zenginleştirme durumu. Büyük kayıt tabloları (zenginleştirme istek/deneme kayıtları, kaynak önbelleği) boş gelir.
- **Görseller:** canlı görsel kovası dev kovasına eşitlenir (`feeds/` ve `internal/` hariç). Dev'de yüklenen görseller dev kovasına gider.
- **Dev'de yapılan değişiklikler kalıcı değildir.** Her yenileme dev veritabanını canlının kopyasıyla değiştirir.

### Tablo sınıflandırması

Yenileme her canlı tabloyu `getirbakim-infra/docker/db-admin/dev-refresh/tables.tsv` dosyasındaki sınıfına göre işler: `keep`, `anonymize`, `empty-personal`, `empty-bulk`. Sınıflandırılmamış bir tablo görürse **dev veritabanına dokunmadan durur**.

Bu yüzden `db/*.sql`'e yeni bir tablo eklendiğinde, o tablo canlıya çıkmadan önce `tables.tsv`'ye de eklenmeli ve infra'da `./scripts/deploy.sh production Dev` ile imaj yenilenmelidir. Kişisel veya müşteri verisi tutan tablolar `empty-personal` olur. Boş bir tabloya foreign key ile bağlanan tablo da boş sınıftan olmalıdır.

## Şema ve `db:setup`

Dev veritabanı **bütün worktree'ler ve ajanlar için ortaktır**. Bir yenilemeden sonra şeması canlınınki gibidir, yani `main`'deki şemadır. `dev`'e girmiş ama henüz yayınlanmamış `db/*.sql` değişikliklerini uygulamak için güncel `dev`'den (ana checkout) şunu çalıştır:

```sh
git switch dev && git pull --ff-only
npm run db:tunnel:dev            # açık değilse
node scripts/flow/db-setup-guard.mjs && node --env-file=.env.local --env-file=.env.development.local --import tsx scripts/setup.ts
```

`npm run db:setup` yalnız `.env.local`'i okur; #1568'den sonra orada veritabanı olmadığından tek başına bir yere uygulamaz (yerel bir test veritabanına uygulanacaksa `DATABASE_URL`'yi komutta ver). Dev veritabanına uygulamak için yukarıdaki satır iki dosyayı katmanlar; sonraki `--env-file` öncekini ezer.

`db:setup` dalın `origin/dev`'i içermediğini görürse durur (`scripts/flow/db-setup-guard.mjs`). Bu korumayı geçme. Worktree'deki ajanlar ortak dev veritabanında `db:setup` çalıştırmaz. Yeni bir şemayı denemek için SQL'i önce gözden geçir, sonra `psql` ile tek seferlik uygula.

## Kişisel veri kontrolü

Yenilemeden sonra (ya da şüphe olduğunda) tünel açıkken çalıştır. Tüm satırların 0 dönmesi gerekir:

```sql
-- Kişisel tablolar boş mu?
SELECT t AS tablo,
       (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %s', t), false, true, '')))[1]::text::int AS satir
FROM unnest(ARRAY[
  'account_addresses','account_term_acceptances','account_tokens','account_vehicles','cart_items',
  'commerce_cart_items','commerce_geliver_shipments','commerce_item_overrides','commerce_order_agreements',
  'commerce_order_emails','commerce_order_items','commerce_orders','commerce_payment_refunds','commerce_payments',
  'commerce_returns','guest_cart_items','guest_carts','login_attempts','newsletter_subscription_attempts',
  'newsletter_subscriptions','partner_customer_discount_changes','partner_customers','partner_invoice_changes',
  'partner_invoice_payments','partner_period_closes','partner_period_events','partner_return_request_lines',
  'partner_return_requests','partner_webhook_events','restock_request_attempts','restock_requests',
  'search_query_stats','service_application_attempts','service_upgrade_requests','sessions'
]) AS t
WHERE to_regclass(t) IS NOT NULL  -- dev'e girmiş ama henüz canlıda olmayan tablolar atlanır
ORDER BY satir DESC, tablo;

-- Maskelenmemiş hesap kaldı mı? (dev yöneticisi hariç)
SELECT count(*) FROM accounts
WHERE email NOT LIKE '%@dev.invalid' AND email <> 'yonetim@dev.getirbakim.invalid';

-- Gerçek telefon kaldı mı?
SELECT count(*) FROM accounts WHERE phone NOT IN ('', '05000000000');
```

`sessions` veya sepet tablolarında satır görürsen bunlar büyük olasılıkla yenilemeden sonra dev'de açılan oturumlardır (`/giris`, sepete ekleme). Yenileme tarihine göre ayırt et: `SELECT min(created_at) FROM sessions`. Tablo listesi `tables.tsv` dosyasındaki `empty-personal` satırlarıyla aynıdır. Yeni bir kişisel tablo eklendiğinde buraya da ekle.

## Sorun giderme

| Belirti | Neden / çözüm |
|---|---|
| `profile 'getirbakim-dev' is not configured` | Kurulum adımı 2. `aws configure --profile getirbakim-dev`. |
| `cannot read the GetirbakimProduction-Dev stack` | Dev stack kurulmamış ya da profil yanlış hesapta. |
| `localhost:15433 is in use` | Başka bir tünel açık. Onu kullan ya da `--port`. |
| `dev database was stopped (nightly stop): starting it` | Beklenen davranış. Veritabanı gece durmuştu, 5–10 dk içinde açılır. |
| `dev database stopped (nightly stop); closing the tunnel` | Gece 02:00 durdurması. Tüneli yeniden aç. |
| `tunnel task not ready, retrying` | Görev başlıyor (ilk açılış ~30–60 sn) ya da internet yok. Betik bekler. |
| Uygulama `ECONNREFUSED 127.0.0.1:15433` | Tünel açık değil: `npm run db:tunnel:dev`. |
| Uygulama hâlâ yerel veritabanını gösteriyor | `npm run dev` `--write-env`'den önce açılmıştı. Yeniden başlat. |
| Görseller 403 / `CredentialsProviderError` | `.env.development.local`'de `AWS_PROFILE=getirbakim-dev` var mı ve `S3_ENDPOINT` boş mu? |
| `/giris` canlı şifreyle olmuyor | Beklenen davranış. Dev yöneticisini kullan (`--admin`). |

## Maliyet

Yaklaşık 25–30 $/ay: RDS t4g.small yalnızca açık kaldığı saatler için (~0,04 $/saat; ayda ~250 saatle ~10 $), 100 GB disk ~14 $ (durdurulmuşken de ödenir), geri kalan tünel görevi (Fargate), S3, sırlar ve loglar. Gece durdurma olmasaydı aynı sunucu 7/24 açık kalırdı. Ayrıntı infra README'de.

## Mac'te veri yok (#1568)

Mac artık veri taşımaz: yerel Homebrew PostgreSQL veritabanı, OrbStack/MinIO ve `artifacts/` kaldırıldı; `deploy/storage.compose.yml`, `storage:setup` ve tek seferlik `enrichment:attempts:backfill` betiği repodan silindi. Zenginleştirme işçileri AWS ECS'te çalışır (#1567). Eski veri `s3://getirbakim-production-archive-221484883374/mac-2026-12-01/` altında arşivlidir:

- `artifacts.tar.zst`, `minio-product-media.tar.zst` ve yerel veritabanının `pg_dump -Fc` dökümü: Deep Archive. Önce `aws s3api restore-object --bucket getirbakim-production-archive-221484883374 --key mac-2026-12-01/<dosya> --restore-request Days=7` ile geri yükleme iste (saatler sürer), hazır olunca indir; `tar --zstd -xf` ile aç, dökümü boş bir veritabanına `pg_restore` ile yükle.
- `minio-unsynced/`: canlıya hiç eşitlenmemiş 521 medya nesnesi (STANDARD_IA, doğrudan indirilebilir).

Testler için yerel veritabanı gerekiyorsa bkz. [geliştirme politikası, Yerel test veritabanı](development-workflow.md#yerel-test-veritabanı). Dev veritabanına karşı test koşma.
