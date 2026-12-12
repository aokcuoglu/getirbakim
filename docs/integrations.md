# Tedarikçi entegrasyon durumu — 1 Ekim 2026 (Dinamik: 11 Ekim)

Eski `gb` kodu, şeması, sorguları veya verileri okunmadı/taşınmadı. Yalnızca `.env` ve `.env.local` içinden gerekli bağlantı alanları seçildi. Gereksiz eski proxy, TLS güvensizliği, eşzamanlılık ve senkronizasyon ayarları taşınmadı.

## Dinamik

11 Ekim 2026: canlı bağlandı. API (`https://dinamikapp-api.dinamik.online`, `ApiKey` + `SecretKey` başlıkları) IP allow-list'iyle çalışır: VPS (173.249.36.2) ve 16 Kasım 2026'dan beri AWS çıkış IP'si (18.194.217.212). AWS'ten proxy'siz doğrudan çağrı aynı gün doğrulandı (tek seferlik ECS görevi, `SUPPLIER_EGRESS_PROXY` kapalı → `getBrandList` 800 marka, #802). Lokal geliştirmede `ssh -N -L 18443:dinamikapp-api.dinamik.online:443 root@173.249.36.2` + `DINAMIK_DIRECT_TUNNEL=127.0.0.1:18443` (SNI, sertifika ve `Host` gerçek ad kalır). AWS'te `SUPPLIER_EGRESS_PROXY` boştur, çağrılar doğrudan çıkar; VPS'teki squid 1 Aralık 2026'da kaldırıldı (#1561). Genel proxy ayarı kodda durur (#411). Swagger 404; sözleşme canlı yanıtlardan doğrulandı.

Sunucu TLS zincirinde ara sertifikayı göndermiyor. Doğrulama kapatılmadı: Sectigo DV R36 ara sertifikası koda sabitlendi (kök, sistem güven deposundaki Sectigo Root R46; ara sertifika 2036'ya kadar geçerli).

| Uç nokta | İçerik |
| --- | --- |
| `GET /api/Dnmk_Customer/getBrandList` | 786 marka (`[{brand}]`) |
| `GET /api/Dnmk_Customer/getStockList/{marka}` | Ürün ayrıntısı + `varyok1..4` (İstanbul/Ankara/Sakarya/Kayseri), `varyokAll`, `kaporta` VAR/YOK bayrakları, `fiyat`, `kampanyaOrani`, paket/koli/ölçü/desi |
| `GET /api/Dnmk_Customer/getPriceList/{marka}` | `marka`, `stokKodu`, `fiyat`; stok listesinin üst kümesi |

Gözlemler (FEBI/BOSCH örneği): fiyat listesi stok listesinin ~2-3 katı; stok listesinde olup fiyat listesinde olmayan kod yok; iki listedeki fiyatlar birebir aynı. Stok değerleri adet değil VAR/YOK. **Ticari karar (11 Ekim 2026):** `fiyat` KDV hariç TRY maliyettir; satış fiyatı Başbuğ ile aynı ortak kâr + KDV oranlarıyla (varsayılan %30 + %20) hesaplanır. Kampanya oranının anlamı doğrulanmadığından uygulanmaz. Ayrıntı: [supplier-sync.md](supplier-sync.md#dinamik--11-ekim-2026).

## Başbuğ

Kullanıcının sağladığı Postman koleksiyonu ile `POST /auth/Login` ve yedi salt okunur ürün/grup/fiyat/stok/kur çağrısı canlı doğrulandı. Firma `BASBUG`; token 300 saniye, refresh token 3600 saniye geçerli. Swagger adresleri hâlâ 403 dönüyor ancak API çağrıları çalışıyor.

FIAT grubunda 18.921 ürün satırı, 19.106 fiyat satırı, MRK deposunda 18.921 stok satırı alındı. Tekrarlanan kodlar ve bir eksik fiyat kaydı var. Stok değerleri bu örnekte 0/1; gerçek adet olduğu doğrulanmadı. Fiyat türleri, vergi ve `k` anlamı da doğrulanmalı. Bu nedenle mağazaya aktarma kapalı tutuluyor. [Alanlar, veri kalitesi ve önerilen DB yapısı](basbug-data-analysis.md). Tekrar inceleme: `npm run supplier:basbug:inspect`; ham örnekler Git dışında `.local/basbug/` altında.

## Geliver (kargo etiketi)

18 Kasım 2026 (#960): Yurtiçi Kargo etiketleri Geliver REST API'si (`https://api.geliver.io/api/v1`, Bearer token `GELIVER_API_TOKEN`) üzerinden `/yonetim/siparisler` → **Kargoya ver** penceresinden alınır; takip durumu `TRACK_UPDATED` webhook'uyla (`/api/shipping/geliver/webhook`, `GELIVER_WEBHOOK_SECRET`) gelir. `GELIVER_MODE=live` olmadıkça yalnız ücretsiz test etiketleri alınır. SDK kullanılmaz (yeniden deneme = mükerrer ücretli etiket riski). Akış, durum makinesi, webhook kaydı ve doğrulanmış yanıtlar: [Geliver ile kargo etiketi](commerce.md#geliver-ile-kargo-etiketi-960).

## Güvenli başlangıç sınırı

Sunucu katalog istemci giriş noktası henüz hata verir. Yönetim, Başbuğ için canlı erişimin doğrulandığını ve fiyat/stok anlamlarının beklediğini gösterir. İç normalize ürün şeması tedarikçi yanıt şeması değildir. Sırlar, tokenlar ve ham yanıtlar tarayıcıya aktarılmamalıdır. Kataloğa veri aktarımı fiyat/vergi/stok anlamları doğrulandıktan sonra eklenmelidir.

## Üçüncü taraf etiketler ve CSP (#1287, #1291)

Uygulanan (enforced) CSP 1. aşamadır ve `next.config.ts` `headers()` içindedir: `object-src 'none'; base-uri 'self'; frame-ancestors 'self'` (+ https'te `upgrade-insecure-requests`). 2. aşama, nonce tabanlı `script-src`'yi **yalnız ölçer**: `Content-Security-Policy-Report-Only` başlığı istek başına `src/proxy.ts` (sayfalar) ve `src/modules/payments/popup-return.ts` (TAMI dönüş sayfası) tarafından eklenir; politika kaynağı `src/lib/csp.ts`'dir.

- Politika: `script-src 'self' 'nonce-…' 'strict-dynamic' 'sha256-…'` (kök layout'taki yönetim teması betiği `src/lib/admin-theme-script.ts`, hash ondan hesaplanır) + Google Tag Manager / Meta Pixel; `connect-src`, `img-src`, `frame-src` GA4/Google Ads/Meta adresleri; `form-action 'self'` + TAMI portal adresleri; `report-uri /api/csp-report; report-to csp` ve `Reporting-Endpoints: csp="/api/csp-report"`. `style-src`/`default-src` yoktur (satır içi stiller serbest kalır).
- Report-Only anahtarı `next.config.ts` `headers()` içine **asla** eklenmez: yapılandırma başlığı istek başına üretilen nonce'lu değeri ezer.
- **Yeni bir üçüncü taraf etiket** (betik, beacon, piksel, iframe) eklenirken adresleri `src/lib/csp.ts`'ye eklenir; eklenmezse ihlal raporu olarak görünür (3. aşamada engellenir).
- Statik (`○`/`●`) bir sayfa nonce taşımaz; sayfalar dinamik kalmalıdır (`/_not-found` için `src/app/not-found.tsx` `await connection()` çağırır).
- İstisna (#1349): kenarda önbelleklenen çerezsiz ana sayfa (sorgusuz `/`, kişisel çerezsiz; [seo-geo.md](seo-geo.md#3-aws-gereksinimleri-getirbakim-infra)) nonce'suz politikayı alır: `script-src` yoktur, diğer yönergeler ölçülmeye devam eder; bu yüzden anonim ana sayfada `script-src` ihlali ölçülmez. Proxy bu istekte istemcinin gönderdiği `content-security-policy` / `content-security-policy-report-only` istek başlıklarını siler (yoksa Next nonce'u onlardan alır ve önbelleğe girer).
- Kapatma anahtarı: `CSP_REPORT_ONLY=off` (yeniden başlatma yeter, yeni build gerekmez); 1. aşama etkilenmez.
- `/api/csp-report` her zaman 204 döner; yalnız `application/csp-report` ve `application/reports+json`, en çok 16 KB, adres başına 30/dk, toplam 120/dk, aynı ihlal 10 dakikada bir kez. Raporlar veritabanına yazılmaz; temizlenmiş tek satır loglanır (sayfa yalnız ilk iki yol parçası, belirteç/kimlik içeren parçalar `*`; referrer, örnek kod, politika, UA ve IP tutulmaz). `kind: "extension"` tarayıcı eklentisi kaynaklıdır.
- CloudWatch Logs Insights sorgusu:

  ```
  filter @message like /^csp-report / | parse @message "csp-report *" as j | stats count() by j
  ```

- 3. aşamaya (politikayı uygulamaya) geçiş ölçütleri: 7 gün boyunca birinci taraf `kind:"page"` satırı sıfır; TAMI sandbox ödemesi (açılır pencere + dönüş) temiz; etiket adres listesi sabit. Uygulamaya geçerken: proxy, istemcinin gönderdiği `content-security-policy` / `content-security-policy-report-only` istek başlıklarını her zaman ezmeli ya da silmeli, `purpose: prefetch` atlaması yeniden değerlendirilmeli; proxy atlandığında Next nonce'u istemcinin gönderdiği başlıktan alır.

## Parça Asistanı (#1868)

Sağ alttaki yüzen "Asistan" düğmesi (#1931, #1934; sepet, ödeme, sipariş, `/asistan` ve giriş sayfalarında gizli) her zaman görünür ve yardım kartını açar: Siparişim nerede?, Motor yağı rehberi, Bakım Robotu, Destek / İletişim (telefon, e-posta, çalışma saatleri) ve Sık Sorulanlar. Yalnızca "Parça sor" satırı (yapay zekâ), `/asistan`, arama sonrası öneri ve sonuçsuz aramadaki "Parça Asistanı'na sor" düğmesi `AI_SEARCH=1` ve `ANTHROPIC_API_KEY` birlikte tanımlıysa görünür; varsayılan kapalıdır ve kart o zaman yalnızca menüyle açılır. Kart 601 px ve üstünde sağ alttaki yüzen bir kart, telefonda tam ekrandır; açıkken düğme kapatma (X) düğmesine döner.

- **Misafir (#1931):** kartta misafir soruyu yazabilir; metin yalnızca metin kutusunda ve bu sekmenin `sessionStorage` kaydında (`gb-assistant-draft`, en çok 300 karakter, bir kez okunur) durur; adrese, sunucu eylemine, analitiğe ya da günlüğe girmez. "Giriş yap" / "Üye ol" dönüş adresine yalnızca sabit `asistan=1` işaretini ekler (soru metnini değil); dönüşte kart açılır, işaret adresten silinir ve soru kutuya geri gelir. Rıza yine her soru için, giriş yapıldıktan sonra alınır.
- **Arama sonrası öneri (#1931):** düğmenin üstünde "Aradığını bulamadın mı?" kutusu, oturum başına en çok bir kez çıkar: düzeltilmiş (sonuç bulunamadığı için başka sorguyla çalışan) bir aramada ya da üçüncü aramada, önceki iki aramada ürüne tıklanmadıysa. Sonuçsuz aramalar sayılır ama kutuyu açmaz (boş sayfanın kendi düğmesi vardır). Kapat ya da asistanı açmak o oturumun önerisini bitirir. Sayaçlar yalnızca `sessionStorage` kaydındadır (`gb-assistant-nudge`: sayılar ve işaretler; sorgu metni yok) ve hiçbir istek gönderilmez.
- **Ne gönderilir:** yalnızca giriş yapmış müşterinin yazdığı soru metni (en çok 300 karakter) Anthropic API'sine (yurt dışı) gider. E-posta, bağlantı ve cep telefonu numarası ya da geçerli T.C. kimlik numarası biçiminde sayı içeren sorular hiç gönderilmez (parça numaraları gönderilir). Soru metni kaydedilmez ve günlüğe yazılmaz.
- **Açık rıza (#1877):** form, işaretsiz bir onay kutusuyla "sorumun yurt dışındaki yapay zekâ hizmetine (Anthropic, ABD) aktarılmasına açık rıza veriyorum" der (KVKK m. 9/6-a, arızi aktarım; metin Gizlilik Politikası ve KVKK Aydınlatma Metni "Yurt Dışına Aktarım" bölümünde). Sunucu eylemi rıza yoksa bütçeyi ve modeli çağırmadan reddeder; rıza her soru için alınır (form her yanıttan sonra kutuyu boşaltır), saklanmaz ve günlüğe yazılmaz. Metinler KVKK m. 9/6(a) gereği riski de söyler: ABD için yeterlilik kararı ve bu aktarıma özgü standart sözleşme yoktur.
- **Model ne yapar:** soruyu yalnızca arama planına çevirir (`search`, `clarify_part`, `clarify_vehicle`, `off_topic`). Müşterinin gördüğü metinleri, ürünleri ve bağlantıları sunucu katalogdan üretir; sorudaki olmayan sayılar plandan atılır ve bölüm başlıkları yalnızca müşterinin yazdığı kelimelerden kurulur (yoksa "Arama N").
- **Sınırlar:** hesap başına saatte 20 ve günde 60 soru, tüm site için günde `AI_SEARCH_DAILY_LIMIT` (varsayılan 500). Sayaçlar `ai_search_usage` tablosundadır (anahtar özetlenmiş hesap kimliği ya da `global`; token toplamları `global` satırında). Gece budaması hesap satırlarını 35, `global` satırını 100 gün sonra siler (#1904). Global sınıra takılan soru hem hesaba hem `global` sayacına geri verilir; sayaç modele giden soruları gösterir.
- **Kullanım (#1904):** bütçeye ulaşan her soru `global` satırında sonucuna göre sayılır (`answered` ürün bulundu, `clarified` netleştirme, `off_topic` konu dışı, `no_match` sonuç yok, `limited` sınıra takılan, `failed` hata; doğrulama, rıza ve bayrak redleri sayılmaz; sütunlardan önceki satırlar 0 okunur). `/yonetim/arama?tab=assistant` ("Asistan" sekmesi) gün gün soru, günlük sınır yüzdesi (bugünkü sınıra göre), farklı kullanıcı (özetlenmiş anahtar sayımı, en çok 35 gün), sonuçlar, token ve tahmini maliyeti (token × `assistantPricesUsdPerMTok` liste fiyatı, USD; fatura değil) gösterir. Soru metni ve kimlik gösterilmez.
- **Açma:** `AI_SEARCH=1`, `ANTHROPIC_API_KEY` ve gerekirse `AI_SEARCH_MODEL` (varsayılan `claude-haiku-5-5`). Gizlilik metni ve rıza kutusu bu sürümle gelir (#1877); üretimde açmak için bu sürüm canlıya çıktıktan sonra infra'da `AI_SEARCH=1` verilir, ardından giriş yapılmış bir gezinti ve bir gerçek API çağrısı denenir. Araç şasi numarası (VIN) desteği #1876'da.
