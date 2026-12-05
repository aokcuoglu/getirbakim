# Contabo dönemi (emekli)

> Güncel yayın ve işletim: production AWS'tedir (eu-central-1). Yayın kuralları [geliştirme politikasında](development-workflow.md), geçiş günü kaydı [AWS geçişi](archive/aws-cutover.md) belgesindedir. Canlıda tek seferlik veya zamanlanmış işler ECS `operations` görevleri ve EventBridge Scheduler ile koşar (örnekler: [ödemeler](payments.md), [Merchant feed](merchant-feed.md), [IndexNow](indexnow.md)); canlı veritabanına erişim [AWS DB tüneli](aws-db-tunnel.md) ile.

## Kısa tarihçe

- **5 Ekim 2026:** yeni sistem (v2) Contabo VPS'te canlıya alındı. Yerel PostgreSQL 18 + MinIO verisi tek snapshot'tan aktarıldı (38 tablo, 83 özel medya nesnesi SHA-256 ile doğrulandı). Eski `gb` kodu `archive/legacy-20261005` dalında.
- **11 Ekim 2026:** otomatik Contabo deploy ve staging durduruldu.
- **14 Kasım 2026:** production AWS'e taşınma kararı; VPS yalnız tedarikçi egress proxy'si (squid) olarak kaldı.
- **16–18 Kasım 2026:** Dinamik AWS çıkış IP'sini allow-list'e ekledi (proxy'siz çağrı), DNS CloudFront'a geçti ([AWS geçişi](archive/aws-cutover.md)).
- **1 Aralık 2026:** VPS temizlendi. Üzerinde uygulama, staging, edge nginx, squid ve eski yedekler yok; yalnız parts2world katalog taraması ([infra/p2w-crawl](../infra/p2w-crawl)) çalışır. VPS dönemine ait deploy workflow'ları, `deploy/` systemd/compose dosyaları, `scripts/deploy-*.sh`, `scripts/production-task.sh`, `infra/edge` ve `infra/squid` repodan kaldırıldı (#1561). Eski içerik Git geçmişindedir.

## Yerelde kalanlar

- ~~`deploy/storage.compose.yml` + `deploy/Dockerfile.storage`: yerel MinIO (`scripts/setup-storage.ts`).~~ #1568'de kaldırıldı; görseller S3'tedir.
- `SUPPLIER_EGRESS_PROXY`: tedarikçi çağrılarını bir HTTPS proxy'si üzerinden geçiren genel ayar (kod `src/modules/suppliers/egress-proxy.ts`). Canlıda boştur; anahtar AWS sırrında boş değerle durur.
- Yerelde Dinamik'e erişim allow-list'teki VPS IP'si üzerinden SSH tüneliyle yapılır: `ssh -N -L 127.0.0.1:18443:dinamikapp-api.dinamik.online:443 getirbakim-prod` + `DINAMIK_DIRECT_TUNNEL=127.0.0.1:18443` ([entegrasyonlar](integrations.md)).
