# Getirbakim marka rehberi

## Konumlandırma ve dil

**Getirbakim, araç sahipleri ve oto servisleri için, parçadan anlayan insanların yedek parça mağazasıdır.**

Marka yazımı logoda `getirbakim`, metinde `Getirbakim`. Son harf noktalı i; büyük harfli Türkçe yazım `GETİRBAKİM`. Ana renk #0077c7, metin #222831, beyaz #ffffff, yardımcı zemin #eef7fd. Yerel, lisanslı Inter Regular / Medium / SemiBold kullanılır. Logo bir bütün olarak okunur; kelimeyi bölmeyin.

İmza: **Bir bakalım, doğru parçayı bulalım.** Ana başlık: **Aradığın parçaya birlikte bakalım.** Açıklama: **Araç sahiplerine ve oto servislerine yedek parça.** B2C mesajı: “Aracın için doğru parçayı birlikte bulalım.” B2B mesajı: “Servisinin parça ihtiyacı için güvenilir tedarik.” Kontroller: Parça ara / Sepete ekle / Siparişi tamamla (yalnız çalışan ödeme akışında).

Getirbakim, günlük dildeki “getir bir bakayım”dan geliyor. Bir parçayı eline alıp inceleyen, sorunu dinleyen ve çözüm arayan ustanın yaklaşımını taşıyor. ERGUL ENERJI SAN TIC LTD STI’nin servis deneyimi, kendi stoku, Mutlu Akü distribütörlüğü ve tedarik ağı hikâyenin kanıtlarını oluşturur. Gerçek servis/depo/ekip fotoğrafları kullanıcı tarafından hazırlanacaktır; referans görselleri işletmenin fotoğrafları olarak sunmayın.

## Teslim edilen görsel paket

`public/brand/` altında:

| Dosya | Kullanım |
| --- | --- |
| logo-light.webp / logo-dark.webp | Site başlığı ve ödeme altbilgisi için kompakt yatay logo (rozet + “getirbakım”, sloganlı değil); 316×80, 2x |
| logo-light.png / logo-dark.png | Tam yatay logo (rozet, yazı, “Getir, bir bakayım.” sloganı); 1270×484, şeffaf; koyu zeminde -dark |
| profile.png | Profil görseli, 512×512, beyaz zeminde rozet |
| icon-192.png / icon-512.png | Web uygulaması bildirimi (`src/app/manifest.ts`) ve JSON-LD Organization logosu; tam rozet, şeffaf |
| social-getirbakim.png | Open Graph / sosyal paylaşım görseli, 1200×630 |

Sekme ve cihaz simgeleri aynı komutla üretilir: `src/app/favicon.ico` (16/32/48 px, kasket ve yüz kırpımı, kobalt zemin), `src/app/icon.png` (96 px) ve `src/app/apple-icon.png` (180 px, beyaz zeminli tam rozet).

Kaynak dosyalar `scripts/brand/masters/` altında kayıpsız WebP olarak durur (logo-light, logo-dark, logo-slogan, badge). Tasarımcıdan yeni PNG gelirse `node scripts/brand/build-logo-assets.mjs --import <klasör>` masters’ı yeniler; tüm çıktılar `npm run brand:build` ile üretilir (sharp). Renkler: lacivert `#0f1f4b`, kobalt `#1e50da`. Yazı logosu “getirbakım”, slogan “Getir, bir bakayım.”. Logonun çevresinde en az bir i harfi yüksekliğinde boşluk bırakın; sıkıştırmayın, döndürmeyin. Koyu zeminde -dark sürümünü kullanın.

## İsim testi — ilk hafta

10 araç sahibi ve 5 servis çalışanına logoyu önce açıklamasız gösterin. “Nasıl okudun?”, “Ne sattığını düşündün?”, “Aklına hangi şirket geldi?” sorularını kaydedin. Sonra hikâyeyi okuyun ve tekrar sorun. Son i’nin doğru okunması, yedek parça çağrışımı ve Getir çağrışımını ayrı sütunlarda sayın. TÜRKPATENT benzerlik/tescil incelemesi ayrı bir uzmanlık işidir; bu paket tescil uygunluğu sonucu vermez.

## İletişimde doğruluk

Doğrulanmış kayıt olmadan otomatik/AI uyumluluk, puan, Trustpilot değerlendirmesi, stok adedi, indirim veya teslimat saati yayınlamayın. Akü distribütörlüğü dışında ürünlere yetkili satıcılık izlenimi vermeyin. Ürünler OEM, motor, model ve üretim bilgileriyle kontrol edilir. Kargo ve saha hizmetinin ilçe, saat ve ücretleri ticari olarak belirlenince yayınlanır.
