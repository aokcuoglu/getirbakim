/** Home first-screen copy (#1090). Plain data so tests can check the wording against the policy pages. */
export const homeHero = {
  brand: "getirbakım",
  title: "Aracınızın tüm ihtiyaçları için",
  lead: "Yedek parçayı adıyla, markasıyla ya da OEM koduyla bulun.",
};

export type HomeTrustIcon = "search" | "return" | "truck";

export const homeTrust: { icon: HomeTrustIcon; title: string; text: string; href: string }[] = [
  { icon: "search", title: "OEM numarasıyla arama", text: "Ürün kodu, marka veya OEM numarasıyla ara.", href: "/rehber/oem-numarasi-nedir-nasil-bulunur" },
  { icon: "return", title: "14 gün içinde cayma hakkı", text: "Teslim aldığın tarihten itibaren, gerekçe göstermeden.", href: "/teslimat-ve-iade" },
  { icon: "truck", title: "Güvenilir kargo", text: "Türkiye'nin her yerine teslimat.", href: "/bilgi/yardim#kargo-ve-teslimat" },
];

export const homeFeatured: { image: string; mobileImage: string; alt: string; category: number; label: string; title: string; description: string }[] = [
  { image: "home-brake-discs.webp", mobileImage: "home-brake-discs-mobile.webp", alt: "Atölye tezgahında üst üste duran iki fren diski", category: 269, label: "FREN DİSKLERİ", title: "Her duruşta güven", description: "Fren disklerini ölçü ve montaj konumuna göre karşılaştır." },
  { image: "home-wiper-blades.webp", mobileImage: "home-wiper-blades-mobile.webp", alt: "Ön camda silecek kolu ve silecek süpürgesi", category: 607, label: "SİLECEKLER", title: "Her koşulda net görüş", description: "Silecekleri uzunluk ve bağlantı tipine göre incele." },
];

/** The engine oil guide entry on the home page: a row under the featured cards and a quick link in the hero (#1930). */
export const homeOilGuide = {
  href: "/motor-yagi-rehberi",
  eyebrow: "MOTOR YAĞI REHBERİ",
  title: "Hangi motor yağını alacağını birlikte bulalım",
  text: "5W-30 mu, 5W-40 mı? Kalınlığı, yağ sınıfını ve aracına yetecek litreyi adım adım seç.",
  cta: "Rehbere git",
  heroLabel: "Motor yağı rehberi",
};
