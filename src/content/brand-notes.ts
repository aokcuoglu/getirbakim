// Brand notes of the product page (#1757): who the manufacturer is and what it is known for, in two or three plain
// sentences. Only well-established facts (origin, group, main product lines); no founding years, figures, rankings or
// quality claims, so a note never needs a source and never reads as advertising. Keyed by the normalised brand label
// (brandNoteKey); a brand without a note gets the page's generic text. Pure data so tests can read it.

import { guideForBrandKey, type Guide } from "./guides";

export type BrandNote = { text: string };

const notes: Record<string, BrandNote> = {
  ORIJINAL: { text: "Orijinal parça, aracın üreticisinin kendi parça numarasıyla ve logosuyla satılan parçadır. Araç üreticisinin servis ağında kullanılan parçayla aynı numarayı taşır; uyumluluk kontrolü OEM numarası üzerinden yapılır." },
  BOSCH: { text: "Bosch, Almanya merkezli bir teknoloji ve otomotiv tedarikçisidir. Fren, filtre, ateşleme, silecek, akü, sensör ve yakıt sistemi parçaları hem araç üreticilerine ilk montaj olarak hem de yedek parça pazarına sunulur." },
  MAHLE: { text: "MAHLE, Almanya merkezli bir otomotiv tedarikçisidir. Motor parçaları, filtreler ile soğutma ve klima sistemleri ana ürün gruplarıdır; filtreleri MAHLE ve KNECHT markalarıyla bilinir." },
  KNECHT: { text: "KNECHT, MAHLE grubunun filtre markasıdır. Hava, yağ, yakıt ve polen filtreleri bu marka altında yedek parça pazarına sunulur." },
  MANN: { text: "MANN-FILTER, Almanya merkezli MANN+HUMMEL grubunun filtre markasıdır. Hava, yağ, yakıt ve polen filtreleri binek ve ticari araçlar için üretilir." },
  FILTRON: { text: "FILTRON, MANN+HUMMEL grubuna ait bir filtre markasıdır. Hava, yağ, yakıt ve polen filtrelerini kapsayan geniş bir ürün yelpazesi vardır." },
  HENGST: { text: "Hengst, Almanya merkezli bir filtrasyon üreticisidir. Yağ, hava, yakıt ve kabin filtreleri ana ürün gruplarıdır." },
  FEBI: { text: "febi bilstein, Almanya merkezli bilstein group'un yedek parça markasıdır. Süspansiyon, direksiyon, motor, soğutma ve fren gibi pek çok grupta geniş bir ürün yelpazesi sunar." },
  SWAG: { text: "SWAG, bilstein group'a ait bir yedek parça markasıdır. Binek ve hafif ticari araçlar için mekanik ve elektrik parçaları sunar." },
  BLUEPRINT: { text: "Blue Print, bilstein group'a ait bir yedek parça markasıdır. Özellikle Asya ve Amerika kökenli araç markalarına yönelik parçalarıyla bilinir." },
  VALEO: { text: "Valeo, Fransa merkezli bir otomotiv tedarikçisidir. Aydınlatma, debriyaj, silecek, klima ve elektrik sistemleri ana ürün gruplarıdır." },
  DELPHI: { text: "Delphi, yakıt enjeksiyon sistemleri, fren, direksiyon ve süspansiyon parçalarıyla bilinen bir otomotiv parça markasıdır." },
  HELLA: { text: "HELLA, Almanya merkezli bir aydınlatma ve otomotiv elektroniği üreticisidir. Farlar, stoplar, sensörler ve elektrik parçaları ana ürün gruplarıdır." },
  CORTECO: { text: "Corteco, Freudenberg grubunun yedek parça markasıdır. Conta, keçe ve titreşim sönümleme parçalarıyla bilinir." },
  NRF: { text: "NRF, Hollanda merkezli bir soğutma sistemi üreticisidir. Motor radyatörleri, intercooler, klima kondenserleri ve fanlar ana ürün gruplarıdır." },
  NISSENS: { text: "Nissens, Danimarka merkezli bir motor soğutma ve klima sistemi üreticisidir. Radyatör, intercooler, kondenser ve klima kompresörleri sunar." },
  "VICTOR REINZ": { text: "Victor Reinz, conta ve sızdırmazlık parçaları markasıdır. Silindir kapak contaları, motor conta takımları ve keçeler ana ürün gruplarıdır." },
  ELRING: { text: "Elring, Almanya merkezli bir conta ve sızdırmazlık parçaları markasıdır. Silindir kapak contaları, conta takımları ve keçeler sunar." },
  TRW: { text: "TRW, ZF grubunun fren ve direksiyon parçaları markasıdır. Balata, disk, kaliper ve direksiyon-süspansiyon parçaları sunar." },
  LEMFORDER: { text: "LEMFÖRDER, ZF grubunun direksiyon ve süspansiyon parçaları markasıdır. Rotil, rot başı, salıncak, burç ve amortisör takozları ana ürün gruplarıdır." },
  SACHS: { text: "SACHS, ZF grubunun amortisör ve debriyaj markasıdır. Amortisörler, debriyaj setleri ve çift kütleli volanlar ana ürün gruplarıdır." },
  MANDO: { text: "Mando, Güney Kore merkezli bir otomotiv tedarikçisidir. Fren, süspansiyon ve direksiyon parçalarıyla bilinir." },
  MOBIS: { text: "Hyundai Mobis, Hyundai ve Kia araçlarının orijinal yedek parça tedarikçisidir." },
  EUROREPAR: { text: "Eurorepar, Stellantis grubunun çok markalı yedek parça serisidir. Farklı marka araçlar için bakım ve onarım parçaları sunar." },
  DAYCO: { text: "Dayco, motor kayışları, gergi ve avare rulmanları ile triger setleri üreten bir markadır." },
  GATES: { text: "Gates, kayış ve hortum ürünleriyle bilinen bir üreticidir. Triger setleri, V/kanallı kayışlar ve gergi rulmanları ana ürün gruplarıdır." },
  CONTITECH: { text: "ContiTech, Continental grubunun kayış ve kauçuk teknolojileri markasıdır. Triger setleri ve V/kanallı kayışlar sunar." },
  INA: { text: "INA, Schaeffler grubunun motor ve şanzıman uygulamalarına yönelik markasıdır. Triger setleri, gergi ve avare rulmanları ile kayış kasnakları sunar." },
  LUK: { text: "LuK, Schaeffler grubunun debriyaj markasıdır. Debriyaj setleri ve çift kütleli volanlar ana ürün gruplarıdır." },
  FAG: { text: "FAG, Schaeffler grubunun rulman markasıdır. Porya rulmanları ve tekerlek göbeği setleri sunar." },
  SKF: { text: "SKF, İsveç merkezli bir rulman üreticisidir. Porya rulmanları, triger ve kayış setleri ile devirdaim pompaları sunar." },
  SNR: { text: "SNR, NTN-SNR'nin rulman markasıdır. Porya rulmanları, triger setleri ve süspansiyon rulmanları sunar." },
  "MAGNETI MARELLI": { text: "Magneti Marelli, İtalya kökenli bir otomotiv tedarikçisidir. Aydınlatma, elektronik, enjeksiyon ve süspansiyon parçaları sunar." },
  NGK: { text: "NGK, Japonya merkezli bir buji üreticisidir. Bujiler, kızdırma bujileri ve buji kabloları ile NTK markasıyla sensörler sunar." },
  DENSO: { text: "DENSO, Japonya merkezli bir otomotiv tedarikçisidir. Buji, sensör, klima, marş motoru ve alternatör parçaları sunar." },
  KYB: { text: "KYB, Japonya merkezli bir amortisör üreticisidir. Amortisörler, yaylar ve süspansiyon montaj setleri sunar." },
  MONROE: { text: "Monroe, amortisör ve süspansiyon parçalarıyla bilinen bir markadır." },
  BREMBO: { text: "Brembo, İtalya merkezli bir fren sistemi üreticisidir. Fren diskleri, balatalar ve kaliperler ana ürün gruplarıdır." },
  TEXTAR: { text: "Textar, TMD Friction grubunun fren markasıdır. Balata, disk ve fren aksesuarları sunar." },
  ATE: { text: "ATE, Continental grubunun fren markasıdır. Balata, disk, fren hidroliği ve fren sistemi parçaları sunar." },
  ZIMMERMANN: { text: "Zimmermann, Almanya merkezli bir fren diski ve balata üreticisidir." },
  PIERBURG: { text: "Pierburg, hava ve yakıt yönetimi parçalarıyla bilinen bir Alman markasıdır. EGR valfleri, yakıt pompaları, gaz kelebekleri ve vakum pompaları sunar." },
  TOPRAN: { text: "TOPRAN, Almanya merkezli bir yedek parça markasıdır. Motor, soğutma, süspansiyon ve gövde parçalarını kapsayan geniş bir ürün yelpazesi sunar." },
  "HERTH BUSS": { text: "Herth+Buss, Almanya merkezli bir yedek parça markasıdır. Elektrik parçaları ile Asya kökenli araçlara yönelik ürünleri (JAKOPARTS) sunar." },
  FACET: { text: "Facet, İtalya merkezli bir otomotiv elektrik ve elektronik parçaları üreticisidir. Sensörler, valfler ve ateşleme parçaları sunar." },
  DEPO: { text: "DEPO, aydınlatma ürünleri üreten bir markadır. Farlar, stoplar, sinyal ve sis lambaları sunar." },
  GSP: { text: "GSP, aks mili, aks mafsalı ve porya rulmanı gibi güç aktarma parçaları sunan bir markadır." },
  VARTA: { text: "VARTA, akü markasıdır. Standart, EFB ve AGM aküler ile start-stop sistemli araçlara uygun ürünler sunar." },
  CASTROL: { text: "Castrol, motor yağları ve otomotiv sıvılarıyla bilinen bir madeni yağ markasıdır." },
  MOTUL: { text: "Motul, Fransa merkezli bir madeni yağ üreticisidir. Motor yağları, şanzıman yağları ve bakım sıvıları sunar." },
  "LIQUI MOLY": { text: "LIQUI MOLY, Almanya merkezli bir madeni yağ ve katkı maddesi üreticisidir." },
  SHELL: { text: "Shell, motor yağları ve otomotiv sıvıları sunan bir enerji şirketidir; motor yağları Helix serisiyle bilinir." },
  MOBIL: { text: "Mobil, ExxonMobil'in madeni yağ markasıdır; motor yağları ve otomotiv sıvıları sunar." },
};

// The same brand reaches us in several spellings: "LEMFÖRDER", "febi bilstein", "BLUE PRINT", "MANN-FILTER".
const aliases: Record<string, string> = {
  "FEBI BILSTEIN": "FEBI", "BLUE PRINT": "BLUEPRINT", "MANN FILTER": "MANN", "MANNFILTER": "MANN", "MAGNETIMARELLI": "MAGNETI MARELLI",
  "MARELLI": "MAGNETI MARELLI", "HYUNDAI MOBIS": "MOBIS", "VICTORREINZ": "VICTOR REINZ", "REINZ": "VICTOR REINZ", "HERTH+BUSS": "HERTH BUSS",
  "HERTH BUSS JAKOPARTS": "HERTH BUSS", "HERTH BUSS ELPARTS": "HERTH BUSS", "LIQUIMOLY": "LIQUI MOLY", "ORIJINAL PARCA": "ORIJINAL", "ORJINAL": "ORIJINAL",
  "CONTINENTAL CONTITECH": "CONTITECH", "MAHLE KNECHT": "MAHLE", "MAHLE ORIGINAL": "MAHLE", "TRW AUTOMOTIVE": "TRW", "ZF LEMFORDER": "LEMFORDER",
  "ZF SACHS": "SACHS", "NTN SNR": "SNR", "KAYABA": "KYB",
};

/** Upper case without Turkish/German diacritics and punctuation: "Lemförder" → "LEMFORDER", "MANN-FILTER" → "MANN FILTER". */
export function brandNoteKey(brand: string): string {
  return brand.toLocaleUpperCase("tr").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Z0-9+]+/g, " ").trim();
}

/** The canonical key of a brand note after alias resolution, or null without a note. */
export function brandNoteId(brand: string): string | null {
  const key = brandNoteKey(brand);
  if (!key) return null;
  for (const candidate of [key, aliases[key], aliases[key.replace(/ /g, "")]]) if (candidate && Object.hasOwn(notes, candidate)) return candidate;
  return null;
}

export function brandNote(brand: string): BrandNote | null {
  const id = brandNoteId(brand);
  return id ? notes[id] : null;
}

/** The brand introduction article of a brand, when one is written. */
export function brandGuide(brand: string): Guide | undefined {
  const id = brandNoteId(brand);
  return id ? guideForBrandKey(id) : undefined;
}

export const brandNoteKeys = Object.keys(notes);
