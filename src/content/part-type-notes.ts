// Part-type articles of the product page (#1757): what the part does, when to have it checked and what to compare when
// choosing, keyed by the store category's Turkish name (source_category_labels, locale tr). Like the category notes
// (#646) they carry no interval, mileage or figure, so they never need a source: the vehicle maker's maintenance plan
// decides. Pure data so tests can read it.
import { guideForPartTypes, guidesForCategory, type Guide } from "./guides";
import { categoryGuideNotes } from "./category-guides";

export type PartTypeNote = {
  /** Singular display name: "Hava filtresi". */
  name: string;
  what: string;
  when: string;
  choose: string;
  /** Key of legacyCategoryIds: links the related guides. */
  guideCategory?: string;
};

const filter = "filtre", brake = "fren", parts = "yedek-parca", oil = "yag", wiper = "silecek";

const notes: Record<string, PartTypeNote> = {
  "Hava filtreleri": { name: "Hava filtresi", guideCategory: filter,
    what: "Motorun yanma için emdiği havadaki tozu, kumu ve yaprak gibi parçacıkları tutar. Temiz hava, motorun verimli çalışmasına ve iç parçaların aşınmamasına yardımcı olur.",
    when: "Değişim zamanını aracının bakım planı belirler. Tozlu yollarda, şantiye çevresinde veya yoğun trafikte kullanılan araçlarda filtre daha çabuk kirlenir; her bakımda kontrol ettirmek iyi bir alışkanlıktır.",
    choose: "Hava filtreleri dıştan birbirine benzese de ölçüsü, şekli ve conta yapısı motordan motora değişir. Ürün kodunu veya OEM numarasını eski filtreninkiyle karşılaştır; ölçüleri teknik özellikler tablosundan kontrol et." },
  "Yağ filtreleri": { name: "Yağ filtresi", guideCategory: filter,
    what: "Motor yağının içinde dolaşan metal tozunu, isi ve tortuyu tutarak yağın motoru temiz şekilde yağlamasını sağlar.",
    when: "Yağ filtresi genellikle motor yağıyla birlikte değiştirilir. Değişim aralığını aracının bakım planı ve kullandığın yağın özelliği belirler.",
    choose: "Kartuş (eleman) tipi ile vidalı (spin-on) tip birbirinin yerine kullanılamaz. Bağlantı dişi, yükseklik ve conta ölçüsü motora göre değişir; OEM numarasıyla eşleştirerek seç ve contanın kutudan çıktığını kontrol et." },
  "Yakıt filtreleri": { name: "Yakıt filtresi", guideCategory: filter,
    what: "Depodan gelen yakıttaki tortu ve kirleri tutarak enjektörleri ve yakıt pompasını korur. Dizel araçlarda yakıttaki suyu ayırma görevi de olabilir.",
    when: "Değişim zamanı bakım planında yazar. Kalitesi şüpheli yakıt alındıysa, motor çekişten düştüyse veya ilk çalıştırmada zorlanıyorsa kontrol ettirmek gerekir.",
    choose: "Benzinli ve dizel filtreler farklıdır; aynı motorda bile bağlantı tipi ve sensör yuvası değişebilir. Motor kodunu ve OEM numarasını karşılaştır. Dizel sistemde montaj sonrası havasının alınması gerekir." },
  "Polen filtreleri": { name: "Polen filtresi", guideCategory: filter,
    what: "Kabine giren havadaki tozu, poleni ve partikülleri tutar. Aktif karbonlu modeller kötü kokuları ve bazı gazları da azaltır.",
    when: "Havalandırmadan gelen hava zayıfladıysa, camlar zor buğusu gidiyorsa veya kabinde kötü koku varsa filtre dolmuş olabilir. Alerjisi olanlar için düzenli değişim önemlidir.",
    choose: "Ölçü ve çerçeve şekli araca özeldir. Standart, aktif karbonlu ve antibakteriyel seçenekler aynı yuvaya takılabilir; tercihini kullanım ihtiyacına göre yap." },
  "Fren balataları": { name: "Fren balatası", guideCategory: brake,
    what: "Fren pedalına bastığında diske sürtünerek aracı yavaşlatan parçadır. Frenleme mesafesi ve fren hissi doğrudan balatanın durumuna bağlıdır.",
    when: "Frenlerken gıcırtı, metalik ses veya titreşim duyuyorsan, gösterge panelinde balata uyarısı yandıysa ya da pedal eskisinden farklı hissediliyorsa kontrol ettir.",
    choose: "Ön ve arka balatalar farklıdır. Aynı modelde bile fren sisteminin markası, disk çapı ve aşınma sensörü olup olmaması seçimi değiştirir. Balatalar her zaman aks bazında, iki taraf birlikte değiştirilir." },
  "Fren diskleri": { name: "Fren diski", guideCategory: brake,
    what: "Tekerlekle birlikte dönen ve balatanın sıkıştırdığı metal disktir. Frenleme sırasında oluşan ısıyı da dağıtır.",
    when: "Frenlerken direksiyonda veya pedalda titreme, disk yüzeyinde derin çizik ya da kenarda belirgin set varsa kontrol ettir. Disk kalınlığı üreticinin belirlediği sınırın altına inmemelidir.",
    choose: "Çap, kalınlık, havalı (çift katlı) veya düz olması ve bijon deliği sayısı araca göre değişir. Disk değişiminde aynı akstaki iki disk ve yeni balatalar birlikte takılır." },
  "Fren kampanaları": { name: "Fren kampanası", guideCategory: brake,
    what: "Kampanalı fren sisteminde pabuçların içten sürtündüğü silindirik parçadır; çoğunlukla arka akslarda kullanılır.",
    when: "El freni zayıfladıysa, arka taraftan sürtünme sesi geliyorsa veya frenlemede araç bir yana çekiyorsa kontrol ettir.",
    choose: "İç çap ve bijon bağlantısı araca özeldir. Kampanalar aks bazında birlikte değiştirilir; pabuçların durumu da aynı anda kontrol edilir." },
  "Fren hidroliği": { name: "Fren hidroliği", guideCategory: oil,
    what: "Pedaldaki kuvveti fren kaliperlerine ileten sıvıdır. Zamanla nem çektiği için performansı azalır.",
    when: "Değişim aralığı bakım planında yazar. Pedal yumuşadıysa veya hazne seviyesi düşüyorsa sistemi kontrol ettir.",
    choose: "Aracının istediği standardı (ör. DOT sınıfı) kullanım kılavuzundan kontrol et. Farklı özellikteki hidrolikleri karıştırma; değişimi ve hava alma işlemini yetkin bir servise yaptır." },
  "Amortisörler": { name: "Amortisör", guideCategory: parts,
    what: "Yaylanmayı sönümleyerek tekerleğin yola temasını korur. Yol tutuşu, frenleme ve sürüş konforu amortisörlerin durumuna bağlıdır.",
    when: "Araç tümsek sonrası fazla salınıyorsa, virajda yatıyorsa, frenlemede burnu çok eğiliyorsa veya amortisörde yağ sızıntısı görülüyorsa kontrol ettir.",
    choose: "Ön ve arka, sol ve sağ amortisörler farklı olabilir. Gazlı/yağlı tip, süspansiyon paketi ve motor gücü seçimi etkiler. Amortisörler aks bazında, iki taraf birlikte değiştirilir." },
  "Gazlı amortisörler": { name: "Gazlı amortisör", guideCategory: parts,
    what: "Bagaj kapağını, kaputu veya arka camı açık tutan gaz basınçlı pistondur.",
    when: "Kapak açık kalmıyor, yavaşça kapanıyor veya soğuk havada zorlanıyorsa amortisör basıncını kaybetmiş olabilir.",
    choose: "Uzunluk, itme gücü ve bağlantı başlığı araca özeldir. İki taraflı kullanılan yerlerde ikisini birlikte değiştir." },
  "Amortisör rulmanları ve takozları": { name: "Amortisör üst bilyası ve takozu", guideCategory: parts,
    what: "Amortisörün kasaya bağlandığı noktada titreşimi emer ve direksiyon çevrildiğinde amortisörün dönmesini sağlar.",
    when: "Direksiyonu çevirirken veya tümsekten geçerken ön taraftan tıkırtı, gıcırtı ya da vuruntu geliyorsa kontrol ettir.",
    choose: "Ön/arka ve sol/sağ ayrımına dikkat et. Amortisör değişiminde üst takoz ve bilyanın da yenilenmesi çoğu zaman tavsiye edilir." },
  "Helezon yaylar": { name: "Helezon yay", guideCategory: parts,
    what: "Aracın ağırlığını taşır ve süspansiyonun yüksekliğini korur.",
    when: "Araç bir tarafa yatık duruyorsa, yük altında aşırı çöküyorsa veya yay kırığı görülüyorsa kontrol ettir.",
    choose: "Yay sertliği motor, donanım ve süspansiyon paketine göre değişir. Yaylar aks bazında birlikte değiştirilir." },
  "Rotiller": { name: "Rotil", guideCategory: parts,
    what: "Salıncağı aks taşıyıcısına bağlayan mafsaldır; tekerleğin hem dönmesine hem de yaylanmasına izin verir.",
    when: "Bozuk yolda önden tıkırtı geliyorsa, direksiyonda boşluk hissediliyorsa veya lastikler düzensiz aşınıyorsa kontrol ettir.",
    choose: "Sol/sağ ve bağlantı ölçüleri araca özeldir; bazı araçlarda rotil salıncakla tek parça satılır. Değişim sonrası rot ayarı yaptırılmalıdır." },
  "Rot başları": { name: "Rot başı", guideCategory: parts,
    what: "Direksiyon hareketini tekerleğe ileten rot kolunun uç mafsalıdır.",
    when: "Direksiyonda boşluk, düz yolda aracın yön değiştirmesi veya ön lastiklerin iç/dış kenardan aşınması rot başına işaret edebilir.",
    choose: "Sol ve sağ rot başı çoğu araçta farklıdır; diş yönü ve konik ölçü araca özeldir. Değişimden sonra rot ayarı mutlaka yaptırılmalıdır." },
  "Rot takımları": { name: "Rot takımı", guideCategory: parts,
    what: "Direksiyon kutusundan tekerleğe uzanan rot milini ve bağlantı parçalarını kapsar.",
    when: "Direksiyonda boşluk, ses veya düzensiz lastik aşınması varsa kontrol ettir.",
    choose: "Direksiyon kutusunun tipi (hidrolik/elektrikli) ve uzunluk araca göre değişir. Montaj sonrası rot ayarı yaptırılmalıdır." },
  "Salıncaklar": { name: "Salıncak", guideCategory: parts,
    what: "Tekerlek taşıyıcısını kasaya bağlar ve tekerleğin yaylanırken doğru konumda kalmasını sağlar.",
    when: "Frenlemede veya kalkışta önden vuruntu, direksiyonda titreşim ya da burçlarda çatlak varsa kontrol ettir.",
    choose: "Sol/sağ, alt/üst ve ön/arka ayrımı vardır; rotilli veya rotilsiz satılabilir. Değişim sonrası rot ayarı yaptırılmalıdır." },
  "Viraj askı rotları": { name: "Viraj demiri askı rotu", guideCategory: parts,
    what: "Viraj demirini süspansiyona bağlar ve virajda gövdenin yatmasını azaltır.",
    when: "Bozuk yolda alçak sesli tıkırtı, özellikle yavaş geçişlerde vuruntu bu parçaya işaret edebilir.",
    choose: "Uzunluk ve bağlantı tipi araca özeldir; sol ve sağ aynı veya farklı olabilir. Genellikle çift olarak değiştirilir." },
  "Bujiler": { name: "Buji", guideCategory: parts,
    what: "Benzinli motorlarda silindirdeki yakıt-hava karışımını ateşleyen kıvılcımı üretir.",
    when: "Rölantide titreme, çekiş kaybı, ilk çalıştırmada zorlanma veya artan yakıt tüketimi bujiye işaret edebilir. Değişim aralığını bakım planı belirler.",
    choose: "Diş uzunluğu, ısı değeri ve elektrot tipi (nikel, platin, iridyum) motora göre seçilir. Motor koduyla eşleşen bujiyi seç; tüm bujileri birlikte değiştir." },
  "Kızdırma bujileri": { name: "Kızdırma bujisi", guideCategory: parts,
    what: "Dizel motorlarda soğuk çalıştırmada yanma odasını ısıtarak motorun kolay çalışmasını sağlar.",
    when: "Soğuk havada zor çalışma, ilk dakikalarda beyaz duman veya kızdırma uyarı lambasının yanıp sönmesi kontrol gerektirir.",
    choose: "Voltaj, boy ve diş ölçüsü motora özeldir. Motor kodunu kontrol et; sökme işlemi hassas olduğundan montajı servise yaptır." },
  "Triger kayış setleri": { name: "Triger seti", guideCategory: parts,
    what: "Krank mili ile eksantrik milini senkronize çalıştırır. Kayış, gergi ve avare rulmanlarını bir arada içerir.",
    when: "Triger değişimi aracın bakım planında belirtilen zamanda yapılmalıdır; kopması motora ağır hasar verebilir. Kayışta çatlak veya rulmanlarda ses varsa beklemeden kontrol ettir.",
    choose: "Set içeriği (devirdaim pompalı veya pompasız) ve motor kodu seçimi belirler. Montaj, zamanlama ayarı gerektirdiği için yetkin bir serviste yapılmalıdır." },
  "Triger kayışları": { name: "Triger kayışı", guideCategory: parts,
    what: "Motorun supaplarını pistonlarla uyumlu çalıştıran dişli kayıştır.",
    when: "Değişim zamanı bakım planında yazar; kayış kopması motora ciddi zarar verebilir.",
    choose: "Diş sayısı ve genişlik motora özeldir. Kayışla birlikte gergi ve avare rulmanlarının da yenilenmesi önerilir; bu nedenle çoğu zaman set tercih edilir." },
  "Triger zincir setleri": { name: "Triger zincir seti", guideCategory: parts,
    what: "Zincir tahrikli motorlarda eksantrik milini çalıştırır; zincir, gergi ve kızakları kapsar.",
    when: "Soğuk çalıştırmada motordan gelen şıkırtı veya motor arıza lambası zincir uzamasına işaret edebilir.",
    choose: "Set içeriği motor koduna göre değişir. Montaj özel aparat ve zamanlama ayarı gerektirir." },
  "V ve kanallı kayışlar": { name: "V/kanallı kayış", guideCategory: parts,
    what: "Alternatör, klima kompresörü ve hidrolik direksiyon pompası gibi yardımcı üniteleri motordan çalıştırır.",
    when: "Motor çalışırken cırlama sesi, kayışta çatlak, parlama veya kanallarda kopma varsa kontrol ettir.",
    choose: "Kanal sayısı ve uzunluk birlikte uymalıdır; klima donanımı uzunluğu değiştirebilir. Gergi rulmanını da kontrol ettir." },
  "Debriyaj setleri": { name: "Debriyaj seti", guideCategory: parts,
    what: "Motorun gücünü şanzımana iletir ve vites değişirken bu bağlantıyı keser. Baskı, disk ve rulmanı içerir.",
    when: "Kalkışta kayma, pedalın yukarıdan tutması, vites geçişinde zorlanma veya yanık koku kontrol gerektirir.",
    choose: "Disk çapı, diş sayısı ve volan tipi (tek/çift kütleli) motora ve şanzımana göre değişir. Montaj şanzımanın indirilmesini gerektirir." },
  "Termostatlar": { name: "Termostat", guideCategory: parts,
    what: "Motor soğutma sıvısının radyatöre geçişini düzenleyerek motorun doğru çalışma sıcaklığında kalmasını sağlar.",
    when: "Hararet göstergesi normalden yüksek veya düşükse, kalorifer geç ısınıyorsa termostat kontrol edilmelidir.",
    choose: "Açılma sıcaklığı ve gövdeli/gövdesiz yapı motora özeldir. Contası ile birlikte değiştir; sonrasında soğutma sisteminin havası alınmalıdır." },
  "Soğutma radyatörleri": { name: "Radyatör", guideCategory: parts,
    what: "Motordan ısınarak gelen soğutma sıvısını havayla soğutur.",
    when: "Hararet yükselmesi, soğutma sıvısı kaybı veya radyatör peteklerinde sızıntı izi kontrol gerektirir.",
    choose: "Ölçü, bağlantı yönü ile klima ve otomatik şanzıman donanımı seçimi etkiler. Değişimde soğutma sıvısını da yenile." },
  "Antifriz": { name: "Antifriz", guideCategory: oil,
    what: "Soğutma sıvısının donmasını ve kaynamasını önler, sistemi korozyona karşı korur.",
    when: "Değişim aralığı bakım planında yazar. Seviye sık düşüyorsa sistemde kaçak olabilir.",
    choose: "Aracının istediği antifriz standardını kullanım kılavuzundan kontrol et. Farklı tipteki antifrizleri karıştırma; renk tek başına doğru seçim için yeterli değildir." },
  "Motor yağları": { name: "Motor yağı", guideCategory: oil,
    what: "Motorun hareketli parçalarını yağlar, soğutur ve temiz tutar.",
    when: "Değişim aralığını aracının bakım planı ve kullandığın yağın özelliği belirler. Seviyeyi düzenli olarak çubuktan kontrol et.",
    choose: "Belirleyici olan marka değil, kullanım kılavuzunda istenen viskozite (ör. 5W-30) ve üretici onayıdır. Ürünün teknik bilgilerindeki onayları kılavuzla karşılaştır." },
  "Aküler": { name: "Akü", guideCategory: parts,
    what: "Motoru çalıştırmak için gereken enerjiyi sağlar ve araç elektroniğini besler.",
    when: "Marşın yavaş dönmesi, soğuk havada zor çalışma veya akü uyarı lambası kontrol gerektirir.",
    choose: "Kapasite (Ah), soğuk marş akımı (CCA), kutup yönü ve ölçü araca uymalıdır. Start-stop sistemli araçlar EFB veya AGM akü ister." },
  "Silecekler": { name: "Silecek", guideCategory: wiper,
    what: "Yağmurda ve karda ön ve arka camı temizleyerek görüşü korur.",
    when: "Camda iz bırakıyorsa, sekiyorsa veya ses yapıyorsa silecek lastiği yıpranmış demektir.",
    choose: "Uzunluk ve kol bağlantı tipi birlikte uymalıdır; sürücü ve yolcu tarafı çoğu araçta farklı uzunluktadır." },
  "Lambda sensörleri": { name: "Lambda sensörü", guideCategory: parts,
    what: "Egzoz gazındaki oksijen miktarını ölçerek motor beyninin yakıt-hava karışımını ayarlamasını sağlar.",
    when: "Motor arıza lambası, artan yakıt tüketimi veya egzoz emisyon testinde sorun lambda sensörüne işaret edebilir.",
    choose: "Katalizör öncesi ve sonrası sensörler farklıdır; kablo uzunluğu ve soket tipi araca özeldir." },
  "ABS sensörleri ve halkaları": { name: "ABS sensörü", guideCategory: brake,
    what: "Tekerlek hızını ölçerek ABS ve ESP sistemlerinin çalışmasını sağlar.",
    when: "Göstergede ABS veya ESP uyarısının yanması sensör ya da kablo arızasına işaret edebilir.",
    choose: "Ön/arka ve sol/sağ sensörler farklıdır; kablo uzunluğu ve soket tipi araca özeldir." },
  "Balata aşınma sensörleri": { name: "Balata aşınma sensörü", guideCategory: brake,
    what: "Balata belirli bir kalınlığın altına indiğinde göstergeye uyarı gönderir.",
    when: "Balata uyarısı yandığında balatayla birlikte değiştirilir.",
    choose: "Uzunluk ve soket araca özeldir; ön ve arka sensörler farklıdır." },
  "Motor takozları": { name: "Motor takozu", guideCategory: parts,
    what: "Motoru kasaya bağlar ve motorun titreşimini kabine geçirmeden sönümler.",
    when: "Rölantide kabine artan titreşim, kalkışta veya vites geçişinde vuruntu kontrol gerektirir.",
    choose: "Takozun konumu (sağ, sol, arka) ve şanzıman tipi seçimi belirler." },
  "Porya rulmanları": { name: "Porya rulmanı", guideCategory: parts,
    what: "Tekerleğin aks üzerinde serbestçe ve sessizce dönmesini sağlar.",
    when: "Hız arttıkça yükselen uğultu veya virajda değişen ses porya rulmanına işaret edebilir.",
    choose: "ABS halkalı/halkasız ve ön/arka ayrımına dikkat et; ölçüler araca özeldir." },
  "Aks körükleri": { name: "Aks körüğü", guideCategory: parts,
    what: "Aks mafsalını kir ve sudan korur, gresin dışarı kaçmasını engeller.",
    when: "Körük yırtıldıysa veya jant içinde gres izi varsa beklemeden değiştirilmelidir; aksi halde mafsal hasar görür.",
    choose: "Tekerlek veya şanzıman tarafı ve aks çapı seçimi belirler." },
  "Far ampulleri": { name: "Far ampulü", guideCategory: "aksesuar",
    what: "Uzun ve kısa farların ışığını üretir.",
    when: "Ampul yanmıyorsa veya ışık belirgin şekilde zayıfladıysa değiştirilmelidir; iki taraf birlikte değiştirildiğinde ışık eşit olur.",
    choose: "Soket tipi (ör. H7, H4) farın kendisine göre belirlenir; aracının kullanım kılavuzundan veya eski ampulden kontrol et." },
};

const lower = (text: string) => text.toLocaleLowerCase("tr");
// Supplier names often come in upper case without Turkish letters ("AMORTISOR UST BILYASI"): both sides are folded.
const folded = (text: string) => lower(text).replace(/ı/g, "i").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
const byName = new Map(Object.entries(notes).map(([name, note]) => [lower(name), note]));

export type PartTypeArticle = { note: PartTypeNote; primary?: Guide; /** The guide lists this very part type (not only an ancestor). */ primaryExact?: boolean; guides: Guide[] } | { fallback: { heading: string; text: string }; guides: Guide[] };

/**
 * The article for a product: the deepest category of its path with a note, else the first keyword of its name; without
 * either the top-level category's note (#646) by its legacy slug; else none.
 */
// Without a store category (no enrichment, no admin category) the product's own name decides: the first keyword found
// in it, the more specific types first ("amortisör üst bilyası" before "amortisör"). Keywords are lower case Turkish
// stems, so "Fren Balatası Ön" and "ÖN FREN BALATA TAKIMI" both match "fren balata".
const keywords: [string, string[], string[]?][] = [
  ["Amortisör rulmanları ve takozları", ["amortisör üst bilya", "amortisör takoz", "amortisör bilya", "amortisör rulman", "üst bilya", "amortisör üst takoz"]],
  ["Gazlı amortisörler", ["bagaj amortisör", "kaput amortisör", "bagaj kapağı amortisör", "gazlı amortisör"]],
  ["Balata aşınma sensörleri", ["balata fiş", "balata ikaz", "balata sensör", "aşınma sensör"]],
  ["Debriyaj setleri", ["debriyaj seti", "debriyaj set", "baskı balata", "debriyaj kiti"]],
  ["Fren balataları", ["fren balata", "balata"], ["debriyaj", "bisiklet"]],
  ["Fren diskleri", ["fren disk"], ["bisiklet", "balata"]],
  ["Fren kampanaları", ["kampana"]],
  ["Fren hidroliği", ["fren hidroli", "fren yağı", "dot 4", "dot4"]],
  ["Polen filtreleri", ["polen filtre", "kabin filtre", "klima filtre"]],
  ["Hava filtreleri", ["hava filtre"]],
  ["Yağ filtreleri", ["yağ filtre"]],
  ["Yakıt filtreleri", ["yakıt filtre", "mazot filtre", "benzin filtre"]],
  ["Triger zincir setleri", ["triger zincir", "eksantrik zincir"]],
  ["Triger kayış setleri", ["triger seti", "triger set", "triger kayış seti"]],
  ["Triger kayışları", ["triger kayış"]],
  ["V ve kanallı kayışlar", ["v kayış", "kanallı kayış", "alternatör kayış"]],
  ["Kızdırma bujileri", ["kızdırma buji", "kızdırma bujisi"], ["röle", "kablo"]],
  ["Bujiler", ["buji"], ["kablo", "soket", "anahtar"]],
  ["Termostatlar", ["termostat"], ["conta", "sensör", "müşür"]],
  ["Soğutma radyatörleri", ["su radyatör", "motor radyatör"]],
  ["Antifriz", ["antifriz"]],
  ["Motor yağları", ["motor yağı"]],
  ["Silecekler", ["silecek süpürge", "silecek lastiğ", "muz silecek", "silecek takımı", "silecek seti", "cam silecek", "aerotwin"], ["motor", "kol", "anahtar", "fıskiye"]],
  ["Lambda sensörleri", ["lambda", "oksijen sensör"]],
  ["ABS sensörleri ve halkaları", ["abs sensör", "abs halka"]],
  ["Motor takozları", ["motor takoz", "şanzıman takoz", "kulak takoz", "motor kulak takoz"], ["egzoz", "amortisör"]],
  ["Porya rulmanları", ["porya rulman", "teker rulman", "tekerlek rulman"]],
  ["Aks körükleri", ["aks körü", "aks körük"]],
  ["Viraj askı rotları", ["viraj demir", "z rot", "denge rot"]],
  ["Rot başları", ["rot başı", "rotbaşı", "rot ucu"]],
  ["Rot takımları", ["rot mili", "rot kolu", "iç rot"]],
  ["Rotiller", ["rotil"]],
  ["Salıncaklar", ["salıncak", "kol takımı"]],
  ["Helezon yaylar", ["helezon", "süspansiyon yay"]],
  ["Amortisörler", ["amortisör"], ["körü", "toz", "takoz", "bilya"]],
  ["Far ampulleri", ["far ampul", "h7 ampul", "h4 ampul", "h1 ampul"]],
];

// The guide written for this very part type comes first as `primary`; the top-level category guides fill the rest.
function article(note: PartTypeNote, primary: Guide | undefined, own: string) {
  const others = (note.guideCategory ? guidesForCategory(note.guideCategory) : []).filter(guide => guide !== primary);
  const primaryExact = !!primary?.partTypes?.some(type => lower(type) === lower(own));
  return { note, primary, primaryExact, guides: others.slice(0, primary ? 2 : 3) };
}

/** The part type a product name's keywords point at ("Z Rot Demiri" → Viraj askı rotları), with its category name; null when none matches. */
export function partTypeByName(productName: string): { category: string; note: PartTypeNote } | null {
  const text = folded(productName);
  if (!text) return null;
  for (const [name, words, not = []] of keywords)
    if (words.some(word => text.includes(folded(word))) && !not.some(word => text.includes(folded(word)))) return { category: name, note: notes[name] };
  return null;
}

// Words of a smaller or different part ("Viraj Demir Lastiği", "Termostat Gövdesi", "Buji Keçesi"), folded: a name with a word starting with one
// (or equal to one of the short exact words) is not the part its keyword names.
const subPartStems = ["lastik", "lastig", "burc", "gergi", "rulman", "kasnak", "kizak", "halka", "pim", "yay", "kapak", "kapag", "musur", "kelepce", "hortum", "conta",
  "govde", "sogutucu", "sprey", "koruk", "korug", "soket", "kece"];
const subPartExact = new Set(["sac", "saci"]);
// Position words in front of a name ("ÖN FREN BALATASI") do not change the part.
const positionWords = new Set(["on", "arka", "sag", "sol", "ust", "alt"]);
// What may follow a keyword inside its own word ("Rotbaşı", "Takozu", "Filtresi"), folded; "Rotilli" and "Rotilin" are other words.
const wordEndings = new Set(["", "i", "u", "si", "su", "ler", "leri", "lar", "lari"]);

/**
 * Like partTypeByName, but only when the name *starts* with the keyword (after the brand, when the name opens with it) and holds no
 * word of a sub-part: the safe reading for a feed's product_type ("Z Rot Demiri" yes; "Viraj Demir Lastiği", "İç Rotil", "Rotilli Salıncak" no).
 */
export function partTypeByHead(productName: string, brand = ""): { category: string; note: PartTypeNote } | null {
  let text = folded(productName);
  const brandKey = folded(brand);
  if (brandKey && text.startsWith(`${brandKey} `)) text = text.slice(brandKey.length + 1);
  const words = text.split(" ");
  while (words.length > 1 && positionWords.has(words[0])) words.shift();
  text = words.join(" ");
  if (!text || words.some(word => subPartExact.has(word) || subPartStems.some(stem => word.startsWith(stem)))) return null;
  for (const [name, words, not = []] of keywords) {
    if (not.some(word => text.includes(folded(word)))) continue;
    // "takımı" names a set of parts, not the part, when the keyword is a rot/rotil one.
    if (words.some(word => folded(word).includes("rot")) && text.includes("takim")) continue;
    const head = words.map(folded).filter(word => text.startsWith(word) && wordEndings.has(text.slice(word.length).split(" ")[0]));
    if (head.length) return { category: name, note: notes[name] };
  }
  return null;
}

export function partTypeArticle(categoryNames: string[], legacyCategory?: string, productName = ""): PartTypeArticle | null {
  for (const name of [...categoryNames].reverse()) {
    const note = byName.get(lower(name));
    if (note) return article(note, guideForPartTypes(categoryNames), name);
  }
  const byWords = partTypeByName(productName);
  if (byWords) return article(byWords.note, guideForPartTypes([byWords.category]), byWords.category);
  if (legacyCategory && Object.hasOwn(categoryGuideNotes, legacyCategory))
    return { fallback: categoryGuideNotes[legacyCategory], guides: guidesForCategory(legacyCategory).slice(0, 3) };
  return null;
}

export const partTypeNoteNames = Object.keys(notes);
