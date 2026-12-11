# Kurumsal ve yasal içerik revizyonu

3 Ekim 2026 tarihinde sekiz sayfanın metinleri Türkçe yazım ve noktalama kuralları, resmî tüketici/KVKK kaynakları ve uygulamanın mevcut işlevleri esas alınarak yeniden düzenlendi. Sayfalar `src/content/legal-pages.json` üzerinden sunulur. Kaynak siteden alınan ilk sürüm `docs/legal/imported-source-2026-10-03.json` dosyasında arşivlenmiştir. `sourceUpdatedAt` kaynak metnin, `updatedAt` revize metnin tarihidir.

## Kapsam

İletişim, teslimat ve iade, mesafeli satış sözleşmesi, ön bilgilendirme formu, üyelik ve kullanım koşulları, gizlilik politikası, KVKK aydınlatma metni ve çerez politikası düzenlendi. Şirketin kaynakta bulunan ticaret unvanı ve kayıt numaraları aynen korundu; adres ve etiketlerin Türkçe yazımı düzeltildi. Resmî sicil doğrulaması yapılmadı.

Tüketici ve ticari servis işlemlerinin kapsamı ayrıldı. Cayma bildirimi, geri gönderme ve bedel iadesi süreleri ayrı açıklandı; iade şirket onayına bağlanmadı. Ambalaj, montaj ve araca uygunluk için genel ret hükümleri kaldırıldı; kanuni istisnaların koşulları belirtildi. Ayıplı mala ilişkin seçimlik haklar, teslimat sorumluluğu ve stok yokluğunun ifa imkânsızlığı olmadığı açıklandı. Örnek cayma bildirimi eklendi. Genel sayfaların siparişe özgü sözleşme veya ön bilgilendirme yerine geçmediği belirtildi.

KVKK hakları tamamlandı; amaç ve hukuki sebepler mevcut hesap/sepet/garaj işlevleriyle eşleştirildi. Başvuru yöntemleri, 30 günlük cevap süresi ve Kurula şikâyet süreleri açıklandı. Aydınlatma ve açık rıza ayrı tutuldu; üyelik ekranındaki gizlilik politikasını zorunlu kabul ifadesi kaldırıldı. Çerez ve yerel depolama ayrımı ile fiilî kayıt adları ve süreleri açıklandı. Tüketici metinlerinin gövdesi 16 CSS pikseli (12 punto) boyutunda gösterilir.

## Kullanıcının doğruladığı fiilî durum

- Site getirbakim.com adresinde yayındadır; 18 Kasım 2026'dan bu yana AWS Almanya/Frankfurt bölgesinde (eu-central-1) barındırılır ([AWS geçişi](archive/aws-cutover.md); KVKK Aydınlatma Metni "Yurt Dışına Aktarım" bölümü).
- Ödemeler TAMI ortak ödeme sayfasında alınır ([ödeme](payments.md)); kargo etiketleri Geliver aracılığıyla Yurtiçi Kargo'dan alınır ([entegrasyonlar](integrations.md)).
- Bireysel müşteri kaydı mağazada açıktır (#1254); hesap e-posta adresi doğrulanınca açılır (#1258). Kodda sosyal giriş ve pazarlama gönderimi etkin değil; Google Analytics 4 yalnızca analiz çerezi rızasıyla ve `GA4_MEASUREMENT_ID` doluyken yüklenir (#644); Google Ads ve Meta Pixel yalnızca reklam çerezi rızasıyla ve `GOOGLE_ADS_ID` / `META_PIXEL_ID` doluyken yüklenir (#676). Çerezsiz anonim ziyaret istatistiği (kendi sunucumuzda Plausible CE, AWS Frankfurt) birinci taraf analitik ölçütüyle, rıza istemeden ve yöneticiler hariç herkes için çalışır; yalnızca `PLAUSIBLE_URL` doluyken etiket basılır (#1290).

Metinler uygulanmış bir AWS aktarım mekanizması veya tamamlanmış saklama/imha takvimi varmış gibi taahhüt içermez. Şirket, bu fiilî bilgilerin değişmesiyle metinleri güncellemelidir.

## Bireysel üyelik (#1256)

Bireysel müşteri kaydının (#1254) açılmasıyla Üyelik ve Kullanım Koşulları, KVKK Aydınlatma Metni, Gizlilik Politikası ve Çerez Politikası 22 Kasım 2026 tarihinde güncellendi. KVKK Aydınlatma Metni ile Gizlilik Politikasında aynı başlığı taşıyan bölümler birlikte düzenlenir ve aynı kalır (`npm run test:customer-signup` denetler); iki sayfaya da "Bireysel Üyelik" bölümü eklendi ve adres defteri bölümü bireysel üyeleri de kapsayacak şekilde genişletildi.

Kayıt sırasında koşulların kabulü `account_term_acceptances` tablosuna sonradan değiştirilemeyen bir satır olarak yazılır: belge (`uyelik-ve-kullanim-kosullari`), kabul edilen koşul metninin sürümü, o anki KVKK Aydınlatma Metninin sürümü (her ikisi `<updatedAt>.<sayfa içeriğinin özeti>`), onay metni, kabul zamanı, IP adresi, `X-Forwarded-For` başlığı ve tarayıcı bilgisi. `terms_version` içindeki tarih ve özet, kabul edilen metni `src/content/legal-pages.json` dosyasının git geçmişindeki ilgili sürümüyle eşleştirir; o sürümdeki sayfa içeriğinin özeti satırdaki özetle aynıdır. Satır hesapla aynı ifadede oluşturulur; hesap kaydı silindiğinde onunla birlikte silinir. Aydınlatma metninin sunulması açık rıza olarak kaydedilmez.

Şifre yenileme (#1257) ile Üyelik ve Kullanım Koşulları e-postayla yenileme bağlantısını anlatır; KVKK Aydınlatma Metni ve Gizlilik Politikası yenileme bağlantısının ve talep sınırlarının özetini, Gizlilik Politikasının "Veri Güvenliği" bölümü bağlantının 60 dakika ve tek kullanımlık olduğunu söyler. İki sayfanın aktarım paragrafı işlem e-postalarının (sipariş bildirimleri, şifre yenileme) Amazon SES üzerinden gönderildiğini ve AWS'nin ad, e-posta adresi ve e-posta içeriğini veri işleyen olarak işlediğini açıklar; production gönderimi `MAIL_TRANSPORT=ses` ile yapılır ([sipariş e-postaları](commerce.md)). Gönderim sağlayıcısı değişirse bu cümle de değişmelidir.

E-posta doğrulama (#1258) ile Üyelik ve Kullanım Koşulları hesabın, e-posta adresi 24 saat geçerli tek kullanımlık bağlantıyla doğrulandığında açıldığını ve 7 gün içinde doğrulanmayan kaydın silindiğini söyler. KVKK Aydınlatma Metni ve Gizlilik Politikasının "Bireysel Üyelik" bölümü aynı akışı, doğrulama zamanının tutulduğunu ve doğrulanmayan kaydın (form bilgileri ve üyelik onay kaydı) 7 günde silindiğini; veri listesi doğrulama zamanını ve doğrulama bağlantısının özetini; saklama bölümü 7 günlük silmeyi; aktarım paragrafı doğrulama e-postalarını; Gizlilik Politikasının "Veri Güvenliği" bölümü doğrulama bağlantısının 24 saat ve tek kullanımlık olduğunu açıklar. Süreler `src/modules/auth/email-verification.ts` (`VERIFY_TTL_MINUTES`, `UNVERIFIED_KEEP_DAYS`) ile birlikte değişmelidir.

## Hukuki dayanakların kontrolü

Tüketici süreleri için Ticaret Bakanlığının 17 Ağustos 2026 tarihli güncel açıklaması esas alındı. Bakanlığın aşağıdaki yönetmelik PDF'si eski geçiş hükümleri de içerdiğinden, 2026 süreleri için tek başına kullanılmadı.

- [Mesafeli sözleşmeler hakkında güncel bilgilendirme — Ticaret Bakanlığı](https://tuketici.ticaret.gov.tr/yayinlar/tuketici-bilgi-rehberi/mesafeli-sozlesmeler-hakkinda-bilgilendirme): cayma, geri gönderme, bedel iadesi ve taşıyıcı giderleri.
- [Mesafeli Sözleşmeler Yönetmeliği — Ticaret Bakanlığı](https://tuketici.ticaret.gov.tr/data/5e819a8e13b876a1b04c7a4a/Mesafeli%20S%C3%B6zle%C5%9Fmeler%20Y%C3%B6netmeli%C4%9Fi.pdf): m. 5–11, 15–20; bilgilendirme, istisnalar, ifa, sorumluluk ve kayıtlar.
- [Ayıplı mal ve hizmetler — Ticaret Bakanlığı](https://tuketici.ticaret.gov.tr/yayinlar/tuketici-bilgi-rehberi/ayipli-mal-ve-hizmetler-hakkinda-bilgilendirme): seçimlik haklar ve zamanaşımı.
- [Tüketici sözleşmelerinde temel ilkeler — Ticaret Bakanlığı](https://tuketici.ticaret.gov.tr/yayinlar/tuketici-bilgi-rehberi/tuketici-sozlesmelerindeki-temel-ilkeler-ve-haksiz-sartlar-hakkinda-bilgilendirme): anlaşılır metin, en az 12 punto, tüketici aleyhine değişiklikler.
- [Tüketici uyuşmazlıklarında arabuluculuk — Ticaret Bakanlığı](https://tuketici.ticaret.gov.tr/duyurular/tuketici-hakem-heyetleri-gorev-alanindaki-uyusmazliklar-zorunlu-arabuluculuk-kaps): dava şartı ve istisnalar; eski parasal sınır metne alınmadı.
- [Aydınlatma yükümlülüğüne ilişkin kamuoyu duyurusu — KVKK](https://www.kvkk.gov.tr/Icerik/6765/AYDINLATMA-YUKUMLULUGUNUN-YERINE-GETIRILMESI-HAKKINDA-KAMUOYU-DUYURUSU): fiilî faaliyetlere özgü aydınlatma ve açık rızadan ayrılması.
- [Haklar ve başvuruların usul şartları — KVKK](https://www.kvkk.gov.tr/Icerik/6938/Kurumumuza-Yapilan-Sikayetlerin-Usul-Sartlarina-Iliskin-Kamuoyu-Duyurusu): m. 11 ve başvuru yöntemleri.
- [Başvuruların cevaplanması — KVKK](https://www.kvkk.gov.tr/Icerik/9024/ilgili-kisilerin-basvurularina-verilecek-cevabin-bildirim-usulune-iliskin-kamuoyu-duyurusu): 30 gün ve cevap yöntemi.
- [Şikâyet hakkı — KVKK](https://www.kvkk.gov.tr/Icerik/2063/Sikayet-Hakki): 30/60 günlük süreler.
- [Çerez Uygulamaları Hakkında Rehber — KVKK](https://www.kvkk.gov.tr/Icerik/7353/Cerez-Uygulamalari-Hakkinda-Rehber): gerekli işlevler, hukuki dayanak ve tercih yönetimi.
- [2024 Kanun değişikliği — KVKK](https://www.kvkk.gov.tr/Icerik/7834/6698-Sayili-Kisisel-Verilerin-Korunmasi-Kanununda-Yapilan-Degisiklikler-Hakkinda-Kamuoyu-Duyurusu): güncel yurt dışına aktarım rejimi.
- [Standart sözleşmelerde dikkat edilecek hususlar — KVKK](https://www.kvkk.gov.tr/Icerik/8170/Yurt-Disina-Kisisel-Veri-Aktariminda-Kullanilacak-Standart-Sozlesmelerde-Dikkat-Edilmesi-Gereken-Hususlara-Iliskin-Kamuoyu-Duyurusu): doğru sözleşme tipi, imza ve beş iş günlük bildirim.

## Yayımlamadan veya satışa başlamadan önce tamamlanacak işler

AWS hizmetinin gerçek sözleşme tarafı, erişim/alt işleyen zinciri ve yurt dışına aktarım mekanizması belirlenmelidir. Gerekliyse KVKK standart sözleşmesi imzalanıp süresinde bildirilmelidir; genel AWS sözleşmesinin varlığı bunu tek başına karşılamaz. Bu çalışma kapsamında sözleşme imzalama, bildirim veya deploy yapılmadı.

Veri kategorilerine göre somut saklama süreleri ve uygulanacak imha işlemleri belirlenip teknik olarak hayata geçirilmelidir. Çerezlerin sona ermesi, sunucu kayıtlarının fiziksel olarak silindiği anlamına gelmez.

Satış açılırken kargo taşıyıcısı ve teslimat koşulları belirlenmelidir. Siparişe özgü ön bilgilendirme ve mesafeli satış sözleşmesinin sipariş anında oluşturulması, onayın (zaman, IP, tarayıcı, metin sürümü) kaydı ve değişmez kopyanın saklanması #604 ile uygulandı ([ayrıntı](commerce.md)); kopya müşteriye `/siparis/[id]/sozlesme` sayfasında 16 piksel gövdeyle gösterilir. Kopyanın kalıcı veri saklayıcısıyla (ör. e-posta ekinde) tüketiciye iletilmesi ve siparişe özgü teslimat süresi/iade taşıyıcısı bilgileri henüz uygulanmadı. Ödeme sağlayıcısı, fiyatlar ve ürün bazlı cayma istisnaları fiilî duruma göre açıklanmalıdır. Sunulmayan ödeme/kampanya seçenekleri metinlerde vaat edilmez.

Taksit (#1462): Mesafeli Satış Sözleşmesi ve Ön Bilgilendirme Formu (27 Kasım 2026) vade farksız taksiti ve kartla iade yolunu açıklar; TAMI ödeme sayfasında 2 ve 3 taksit açıktır, komisyonu işyeri öder. Siteler "vade farksız" etiketini ücretsiz seçeneklerde gösterir. İki sayfanın tarihi değiştiği için `legalTextVersion()` yeni bir değer üretir; yeni siparişlerin onay kaydı yeni sürümü taşır, eski siparişlerin değişmez kopyası eski sürümde kalır.

Bu revizyon genel hukuki ve teknik hazırlıktır; şirketin bütün süreçlerinin mevzuata uygunluğu bakımından bir hukukçu incelemesinin veya uygulama denetiminin yerine geçmez.

## Ürün değerlendirmeleri (#1719)

Sahip onaylı metin (5 Aralık 2026). `src/content/legal-pages.json` içinde değişen bölümler:

- KVKK Aydınlatma Metni ve Gizlilik Politikası (aynı başlıklı bölümler birebir aynıdır, test denetler): "Mevcut Hizmetlerde İşlenen Veriler" (yeni madde), yeni "Ürün Değerlendirmeleri" bölümü ("Adres Defteri"nden sonra), "Verilerin Toplanma Yöntemi", "İşleme Amaçları ve Hukuki Sebepler", "Verilerin Aktarılması" (değerlendirme daveti e-postası, herkese açık yayın), "Saklama ve Silme". Gizlilik Politikası'nda ayrıca "Politikanın Kapsamı".
- Üyelik ve Kullanım Koşulları: yeni "Ürün Değerlendirmeleri" bölümü (moderasyon kuralları).
- Üç sayfanın `updatedAt` değeri 2026-12-05.

**Hukuki dayanak:** satın alımın doğrulanması, yayın öncesi inceleme ve reddedilen değerlendirme hakkında bilgi verilmesi Yönetmelik m. 28/B kaynaklı hukuki yükümlülüktür (KVKK m. 5/2(ç)); onaylanan değerlendirmenin maskeli adla yayını ve tek seferlik değerlendirme daveti meşru menfaattir (KVKK m. 5/2(f)). Açık rıza kullanılmaz. Kaynak: https://www.mevzuat.gov.tr/mevzuat?MevzuatNo=20435&MevzuatTur=7&MevzuatTertip=5 (m. 28/B; onaylanan değerlendirme en az bir yıl yayında kalır).

**Saklama:** onaylananlar en az 1 yıl ve ürün sitede olduğu sürece; bekleyen ve reddedilenler son güncellemeden 6 ay sonra silinir. Metindeki "6 ay" ile `src/modules/store/review-retention.ts` içindeki `REVIEW_UNPUBLISHED_KEEP_MONTHS` birlikte değişir.

**Sürüm:** Üyelik ve Kullanım Koşulları sürümü değişse de yeniden kabul istenmez; `legalPageVersion` yalnızca kayıt anında saklanır. Sipariş sözleşmesi metinleri (mesafeli satış, ön bilgilendirme) değişmedi.

## Kampanya indirimi ve önceki fiyat (#1872)

Sahip kararı (11 Aralık 2026): üstü çizili "önceki fiyat" yalnız yönetici kampanyalarında, indirimin başladığı günden önceki **10 günün** en düşük fiyatına göre gösterilir; en az %5 indirim şartı vardır; yüzde rozeti yoktur; bitiş tarihi olmayan kampanyada üstü çizili fiyat gösterilmez. Kaynak: mevzuat.gov.tr birleştirilmiş metinleri (Mevzuat No 20435 ve 19819, Tür 7, Tertip 5), 11 Aralık 2026'da okundu.

- Ticari Reklam ve Haksız Ticari Uygulamalar Yönetmeliği m.14(3) (RG 1/7/2026-33297 ile değişik, 1/8/2026'da yürürlükte): "İndirimden önceki fiyat tespit edilirken mal satışına ilişkin reklamlarda, indirimin başlangıç tarihinden önceki on gün içinde uygulanan en düşük fiyat … esas alınır."
- m.14(1): indirimin başlangıç ve bitiş tarihleri belirtilmelidir. m.14(5): referans fiyat indirimin yapıldığı kanaldan alınır. m.9(1): ispat yükü reklam verendedir.
- Fiyat Etiketi Yönetmeliği m.11(1) (RG 11/10/2025-33044 ile değişik): "…indirimin uygulandığı tarihten önceki on gün içinde uygulanan en düşük fiyatı esas alınır … ispat külfeti satıcı veya sağlayıcıya aittir."

Uygulama: pencere `REFERENCE_WINDOW_DAYS` (`src/modules/store/discount-rule.ts`); kanıt `commerce_price_discounts` satırlarında (budanmaz) ve `evidence` alanındadır; ayrıntı docs/commerce.md. Ürün sayfasında "Üstü çizili fiyat, indirimden önceki 10 günün en düşük fiyatıdır." notu bulunur. Yasal sayfaların metni değişmedi.
