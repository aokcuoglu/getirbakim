# Changelog

All notable changes to this project are documented here. Versions follow [SemVer](https://semver.org/); see `docs/development-workflow.md`.

## v0.67.0 — 2026-12-17

Release of `dev` since v0.66.1 (2 pull requests). It does not deploy; AWS production is released separately through `release-aws.yml`.

### Added
- **Guided Bakım Robotu flow** ([#1958](https://github.com/aokcuoglu/getirbakim/pull/1958), [#1957](https://github.com/aokcuoglu/getirbakim/issues/1957)): `/bakim-robotu` requires an engine. The picker there has no model-level "Kaydet", and a model-level garage vehicle gets a "Motor hacmini seç" prompt that opens the picker at the engine step. The package cards and slot chips are gone. Every part with products for the vehicle is listed as an accordion: one part is open at a time, and a pick collapses it to a summary with "Değiştir" and opens and scrolls to the next. Parts are added with "Sete ekle" and removed with "Setten çıkar"; the four filters start included, and engine oil is added by the shopper. Each part shows four compact cards with product photos (Ekonomik, Ustaların Tercihi, Premium and Sizin Tercihiniz). The last card opens a searchable dialog listing only this vehicle's products for that part. `?paket=3|4|5` still sets the starting parts.

### Fixed
- **Manual supplier workbooks from openpyxl** ([#1956](https://github.com/aokcuoglu/getirbakim/pull/1956), [#1955](https://github.com/aokcuoglu/getirbakim/issues/1955)): uploads with cell notes saved by openpyxl no longer crash `/yonetim/tedarikciler/manuel` with a 500. "Onaylar/Normlar" also accepts a JSON object of approvals, shown as one specification row per key.

### Deploy and operations
- None. No database, vehicle or oil data change.

## v0.66.1 — 2026-12-12

Hotfix release of `dev` since v0.66.0 (1 pull request). It does not deploy; AWS production is released separately through `release-aws.yml`.

### Fixed
- **Hero search suggestions unreadable** ([#1951](https://github.com/aokcuoglu/getirbakim/pull/1951), [#1950](https://github.com/aokcuoglu/getirbakim/issues/1950)): on the home page the suggestion dropdown inherited the hero's white text; it now sets its own text colour.

### Deploy and operations
- None. No database, vehicle or oil data change.

## v0.66.0 — 2026-12-12

Release of `dev` since v0.65.0 (11 pull requests). This release:
- shows part numbers again (equivalents table and the product page's own number);
- adds a vehicle picker dialog, a motor oil guide and a floating "Asistan" hub;
- moves model × category pages to `/yedek-parca/<make>/<model>/<category>` (old addresses answer 301) and lands a vehicle pick on that page;
- answers 410 for the previous site's addresses, fixes Merchant Center disapprovals and lists only in-stock, enriched products in the sitemap;
- uses underlined tabs across the admin.

It does not deploy; AWS production is released separately through `release-aws.yml`.

### Added
- **Vehicle picker dialog, motor oil guide** ([#1923](https://github.com/aokcuoglu/getirbakim/pull/1923)): vehicle selection in a dialog from the header and home hero, card quantity stepper, `/motor-yagi-rehberi`.
- **Oil guide on the home page** ([#1932](https://github.com/aokcuoglu/getirbakim/pull/1932), [#1930](https://github.com/aokcuoglu/getirbakim/issues/1930)): a home banner and a hero link; the guide is in the sitemap.
- **Assistant launcher and hub** ([#1933](https://github.com/aokcuoglu/getirbakim/pull/1933), [#1931](https://github.com/aokcuoglu/getirbakim/issues/1931); [#1935](https://github.com/aokcuoglu/getirbakim/pull/1935), [#1934](https://github.com/aokcuoglu/getirbakim/issues/1934)): a bottom-right "Asistan" button opens the "getirbakim Asistanı" card (orders, contact, AI search when enabled); a one-time nudge after empty or repeated searches.
- **Model × category addresses** ([#1937](https://github.com/aokcuoglu/getirbakim/pull/1937), [#1936](https://github.com/aokcuoglu/getirbakim/issues/1936)): `/yedek-parca/<make>/<model>/<category>`; `/kategori/<category>/<make>/<model>` answers 301. Picking a vehicle on a category page lands on that vehicle's category page (several generations → make × category); listing cards are titled with the vehicle.
- **Crawl priority** ([#1944](https://github.com/aokcuoglu/getirbakim/pull/1944), [#1938](https://github.com/aokcuoglu/getirbakim/issues/1938)): product sitemap files list only in-stock, enriched products (~616k → ~185k URLs); indexability is unchanged; "Popüler araç markaları" on a category page links the make × category page when it is indexable. `npm run seo:sitemap-counts`.

### Changed
- **Part numbers shown again** ([#1929](https://github.com/aokcuoglu/getirbakim/pull/1929), [#1928](https://github.com/aokcuoglu/getirbakim/issues/1928)): the equivalents table and the product page show codes; "Mağazada gör" removed.
- **Underlined admin tabs** ([#1946](https://github.com/aokcuoglu/getirbakim/pull/1946), [#1945](https://github.com/aokcuoglu/getirbakim/issues/1945)): every `/yonetim` tab strip uses the line variant; admin-ui-lint enforces it.

### Fixed
- **Brake pads in the oil category** ([#1941](https://github.com/aokcuoglu/getirbakim/pull/1941), [#1922](https://github.com/aokcuoglu/getirbakim/issues/1922)): "6,0W12"-style sizes are no longer read as an oil grade; the vehicle picker always closes after a save.
- **Search Console errors** ([#1942](https://github.com/aokcuoglu/getirbakim/pull/1942), [#1939](https://github.com/aokcuoglu/getirbakim/issues/1939)): the previous site's `/tr`, `/en`, `/(tr|en)/…` and `/part/<n>` addresses answer 410 with noindex instead of redirecting into 404s.
- **Merchant Center disapprovals** ([#1943](https://github.com/aokcuoglu/getirbakim/pull/1943), [#1940](https://github.com/aokcuoglu/getirbakim/issues/1940)): 191 overlay images added to the feed denylist; `product_type` from category path, Dinamik group/type or the name's head part type; `npm run merchant:image-flags`, `scripts/merchant-feed.ts --sample`.

### Deploy and operations
- No database schema change; no vehicle or oil data change.
- After `release-aws`: resubmit the sitemap index in Search Console and "Validate fix" for 404 / soft 404 / 5xx; in Merchant Center request review for the policy disapprovals. Re-measure coverage after ~14 days (`docs/seo-geo.md` §4.1).

## v0.65.0 — 2026-12-12

Release of `dev` since v0.64.0 (11 pull requests). This release:
- shows a struck-through previous price only for admin campaigns, against the lawful 10-day lowest price, with proof kept per discount, in the admin and in the product feed;
- lets the owner mark categories as vehicle-independent (oils, tools, bicycle parts, generic accessories), so a garage vehicle no longer hides them or calls them "unverified";
- stops a garage vehicle of another model from narrowing a model page;
- adds assistant usage, outcomes and estimated cost to the admin;
- lists bare "MOTOR YAĞI" oils in the engine-oil category.

It does not deploy; AWS production is released separately through `release-aws.yml`.

### Added
- **Lawful campaign discount** ([#1912](https://github.com/aokcuoglu/getirbakim/pull/1912), [#1872](https://github.com/aokcuoglu/getirbakim/issues/1872)): cards, home rail and product page strike the previous price only for an admin campaign with an end date that is at least 5% below the lowest recorded price of the 10 days before the campaign's real start (Ticari Reklam ve Haksız Ticari Uygulamalar Yön. m.14(3), Fiyat Etiketi Yön. m.11(1)), with "Kampanya ‹başlangıç›–‹bitiş›" and a 10-day note; never for service accounts. Each discount and its 10-day evidence is kept in `commerce_price_discounts` (never pruned); opened and closed by the hourly price-history run and on campaign saves.
- **Discount state in the admin** ([#1914](https://github.com/aokcuoglu/getirbakim/pull/1914), [#1906](https://github.com/aokcuoglu/getirbakim/issues/1906), [#1907](https://github.com/aokcuoglu/getirbakim/issues/1907)): the product price tab shows whether the strike-through is shown, the reason when not, the evidence table and closed discounts; the price dialog warns when a campaign has no end date.
- **Feed sale price** ([#1913](https://github.com/aokcuoglu/getirbakim/pull/1913), [#1908](https://github.com/aokcuoglu/getirbakim/issues/1908)): the Google/Meta feed sends `price` = reference, `sale_price` and `sale_price_effective_date` exactly when the storefront shows the strike.
- **Vehicle-independent categories** ([#1911](https://github.com/aokcuoglu/getirbakim/pull/1911), [#1875](https://github.com/aokcuoglu/getirbakim/issues/1875); [#1915](https://github.com/aokcuoglu/getirbakim/pull/1915), [#1905](https://github.com/aokcuoglu/getirbakim/issues/1905)): two switches per category on `/yonetim/uyumluluk-kapsami` ("Araçtan bağımsız", "Doğrulanmamış bölümünü gizle"), inherited by subcategories; seeded on for Yağlar ve sıvılar, El aletleri, Bisiklet parçaları and the generic Aksesuar children. With a garage vehicle those products stay in category, catalog, search and manufacturer listings and out of the "Uyumluluğu doğrulanmamış" section; a vehicle with no fits keeps the plain listing. Kill switch `LISTING_INDEPENDENT_FITS=0`.
- **Garage vehicle of another model** ([#1909](https://github.com/aokcuoglu/getirbakim/pull/1909), [#1903](https://github.com/aokcuoglu/getirbakim/issues/1903)): a model page is no longer narrowed by another model's garage vehicle; a note offers "Bu modelin motorunu seç" and "Garaj aracına göre göster".
- **Assistant usage** ([#1910](https://github.com/aokcuoglu/getirbakim/pull/1910), [#1904](https://github.com/aokcuoglu/getirbakim/issues/1904)): "Asistan" tab on `/yonetim/arama` with questions, users, tokens, estimated cost and outcome counters; the global usage row is kept 100 days, account rows 35.
- **Bare "MOTOR YAĞI" oils** ([#1921](https://github.com/aokcuoglu/getirbakim/pull/1921), [#1917](https://github.com/aokcuoglu/getirbakim/issues/1917)): oils titled only "MOTOR YAGI" take their grade from the supplier description and list in the engine-oil category; carter, gasket, sensor and original-part rows are excluded; Bakım Robotu only uses oils with a known grade and pack size.

### Fixed
- **Database connect errors** ([#1901](https://github.com/aokcuoglu/getirbakim/pull/1901), [#1900](https://github.com/aokcuoglu/getirbakim/issues/1900)): failed connects are logged with their real cause instead of an empty AggregateError.

### CI
- Postgres image pulled from the ECR public mirror with retries ([#1918](https://github.com/aokcuoglu/getirbakim/pull/1918), [#1916](https://github.com/aokcuoglu/getirbakim/issues/1916)); `npm run check:dev-refresh-tables` checks new tables against the dev refresh list ([#1920](https://github.com/aokcuoglu/getirbakim/pull/1920), [#1919](https://github.com/aokcuoglu/getirbakim/issues/1919)).

### Deploy and operations
- `db:setup` (part of `release-aws`) creates `commerce_price_discounts` (+ indexes) and `storefront_category_fit_settings` (seeded with the owner's categories), and adds six outcome columns to `ai_search_usage`. getirbakim-infra#83 (dev refresh classification) is already merged and deployed.
- The first lawful strike-through can appear about 10 days after price history started (≈2026-12-21). After the first live campaign item, check it in Merchant Center and Meta Commerce Manager diagnostics.
- No vehicle or oil data change.

## v0.64.0 — 2026-12-10

Release of `dev` since v0.63.0 (6 pull requests). This release:
- leads vehicle-only searches ("renault clio 6", "golf 7") to the model's parts, or offers a model chooser;
- adds admin reports for fitment coverage and for searches whose results were never opened;
- starts the price history needed for lawful discount display;
- adds the explicit-consent step and privacy texts for the (still switched off) AI part assistant;
- fixes the header "Araç markaları" menu on iPhone.

It does not deploy; AWS production is released separately through `release-aws.yml`.

### Added
- **Vehicle-only searches** ([#1893](https://github.com/aokcuoglu/getirbakim/pull/1893), [#1873](https://github.com/aokcuoglu/getirbakim/issues/1873)): a search naming one model unit with two or more words redirects (307) to `/yedek-parca/<make>/<model>`; several generations show a "Hangi … ?" chooser above the results; the type-ahead lists model rows first. Part synonyms no longer count as vehicle names ("buji" is not Chevrolet Spark), also in the kit search.
- **Fitment coverage tab** ([#1892](https://github.com/aokcuoglu/getirbakim/pull/1892), [#1874](https://github.com/aokcuoglu/getirbakim/issues/1874)): `/yonetim/uyumluluk-kapsami` under Katalog verisi — listed products vs engine-level and description-only fits per category, with an "Kategorisiz" row.
- **No-click searches** ([#1894](https://github.com/aokcuoglu/getirbakim/pull/1894), [#1866](https://github.com/aokcuoglu/getirbakim/issues/1866)): search result pages count, without any identifier, whether a product was opened; `/yonetim/arama` gains "Tıklanmayan aramalar" and a no-click rate tile.
- **Price history** ([#1891](https://github.com/aokcuoglu/getirbakim/pull/1891), [#1871](https://github.com/aokcuoglu/getirbakim/issues/1871)): change-point daily lowest prices per offer (45 days) with a run log, `npm run commerce:price-history -- record|report`, and an immediate record on admin price saves. Evidence for #1872.
- **AI assistant consent** ([#1890](https://github.com/aokcuoglu/getirbakim/pull/1890), [#1877](https://github.com/aokcuoglu/getirbakim/issues/1877)): `/asistan` requires an explicit, per-question consent checkbox (KVKK m. 9/6(a)); Gizlilik Politikası and KVKK Aydınlatma Metni (updated 2026-12-10) describe the transfer to Anthropic. The assistant stays off.

### Fixed
- **"Araç markaları" on iPhone** ([#1896](https://github.com/aokcuoglu/getirbakim/pull/1896), [#1895](https://github.com/aokcuoglu/getirbakim/issues/1895)): the header make menu's panel is portalled out of the scrolling header strip, which iOS clipped; keyboard focus moves into the panel.

### Deploy and operations
- `db:setup` (part of `release-aws`) adds `search_query_stats.clicked_searches` (nullable, metadata-only) and creates `commerce_price_history`, `commerce_price_history_runs` and `ai_search_usage` if missing.
- Price history: after release, one manual run (owner approval): `scripts/run-task.sh production -- node --import tsx scripts/record-price-history.ts record --dry-run`, then `record`; the hourly schedule is getirbakim-infra#77 (separate approval).
- Do **not** set `AI_SEARCH=1` until a signed-in walk and one real API call are done. No vehicle or oil data change.

## v0.63.0 — 2026-12-10

Release of `dev` since v0.62.0 (13 pull requests). This release:
- shows the garage vehicle on its own "… ile uyumlu" line instead of in product names, and keeps products without fitment data reachable in a clearly labelled section;
- redesigns product cards around a brand row and a prominent price;
- routes "bakım seti" searches to the Bakım Robotu and links product pages to part guides and brand introductions;
- adds an abandoned-cart report to the admin and ships the AI part assistant switched off.

It does not deploy; AWS production is released separately through `release-aws.yml`.

### Added
- **Maintenance-kit searches** ([#1878](https://github.com/aokcuoglu/getirbakim/pull/1878), [#1862](https://github.com/aokcuoglu/getirbakim/issues/1862)): "bakım seti/kiti/paketi" searches show a Bakım Robotu block above the results (ready for the garage vehicle, choose the engine of the searched model, or pick a vehicle); the type-ahead offers "Bakım setini aracına göre kur"; `/bakim-robotu` accepts `?arac=` and `?paket=`.
- **Part guides and brand introductions on product pages** ([#1880](https://github.com/aokcuoglu/getirbakim/pull/1880), [#1863](https://github.com/aokcuoglu/getirbakim/issues/1863)): guides are tied to store categories (nearest-ancestor fallback) and the product page links "Rehberin tamamını oku"; new MANN-FILTER and Bosch introductions (owner-approved, trademark notice, no logos); the wiper guide gains "why it matters" and "how to replace"; `/rehber` is split into part guides and brand introductions.
- **Unverified-fit section** ([#1882](https://github.com/aokcuoglu/getirbakim/pull/1882), [#1867](https://github.com/aokcuoglu/getirbakim/issues/1867)): with a garage vehicle, listings stay fits-only and link "Uyumluluğu doğrulanmamış N ürünü de gör"; the last page shows a labelled section and `?fits=unverified` lists the rest (noindex). Follow-ups: coverage tab #1874, per-category switch #1875.
- **Abandoned-cart report** ([#1884](https://github.com/aokcuoglu/getirbakim/pull/1884), [#1866](https://github.com/aokcuoglu/getirbakim/issues/1866)): `/yonetim/sepetler` under Siparişler — abandoned carts, items left, paid orders, cart → order rate and the products left in carts for 7/30/90 days. Cart lines now record when they were added.
- **AI part assistant, off by default** ([#1883](https://github.com/aokcuoglu/getirbakim/pull/1883), [#1868](https://github.com/aokcuoglu/getirbakim/issues/1868)): `/asistan` for signed-in shoppers turns a question into searches of our own catalog (no model-written text, no invented numbers), refuses personal data, and is capped at 500 questions/day. Stays off (`AI_SEARCH` unset) until the privacy text is updated (#1877).

### Changed
- **Vehicle fit line** ([#1879](https://github.com/aokcuoglu/getirbakim/pull/1879), [#1864](https://github.com/aokcuoglu/getirbakim/issues/1864)): product names no longer start with the garage vehicle; fitting cards say "‹Araç› ile uyumlu" and the product page shows the line under the title, linking to the compatible vehicles.
- **Product cards** ([#1881](https://github.com/aokcuoglu/getirbakim/pull/1881), [#1865](https://github.com/aokcuoglu/getirbakim/issues/1865)): brand logo or wordmark row above the name, price first and bold, technical rows only in list view, campaign strike-through on its own line. Lawful discount display follows in #1871/#1872.
- **Campaign strike-through hidden** ([#1887](https://github.com/aokcuoglu/getirbakim/issues/1887)): until the 30-day lowest-price reference exists (#1871, #1872), cards and the product page show only the campaign price, and the Merchant feed sends the actual selling price without `sale_price` (Ticari Reklam ve Haksız Ticari Uygulamalar Yönetmeliği art. 14(3)).

### Fixed
- **Roman generation numerals** ([#1870](https://github.com/aokcuoglu/getirbakim/pull/1870), [#1861](https://github.com/aokcuoglu/getirbakim/issues/1861)): "clio vi" and "clio 6" search the same.
- **Dev DB tunnel tags** ([#1855](https://github.com/aokcuoglu/getirbakim/pull/1855)).

### Performance
- **Sitemap and listing reads** ([#1856](https://github.com/aokcuoglu/getirbakim/pull/1856), [#1859](https://github.com/aokcuoglu/getirbakim/pull/1859), [#1860](https://github.com/aokcuoglu/getirbakim/pull/1860)): bounded sitemap queries, a make's listed models read by id, model and make category sitemaps in one statement.

### Deploy and operations
- `db:setup` (part of `release-aws`) adds `commerce_cart_items.added_at` (guarded; one short ACCESS EXCLUSIVE on `commerce_cart_items` the first time) and creates `ai_search_usage`.
- The first nightly `db:prune-attempts` after release deletes expired guest cart lines without `added_at` (unreachable data).
- Do **not** set `AI_SEARCH=1` before #1877. No vehicle or oil data change.
- Separate from this release: the WAF scraper rules and request logging are already live in count mode (getirbakim-infra#76, #1869).

## v0.62.0 — 2026-12-10

Release of `dev` since v0.61.0 (4 pull requests). This release:
- shows shoppers a plain part name and never the manufacturer's part number, so the number cannot be copied and looked up in other shops ([#1844](https://github.com/aokcuoglu/getirbakim/issues/1844));
- gives every product a shorter address without the part number, and changes **every product address once**.

It does not deploy; AWS production is released separately through `release-aws.yml`.

### Added
- **In-store equivalents** ([#1849](https://github.com/aokcuoglu/getirbakim/pull/1849), [#1848](https://github.com/aokcuoglu/getirbakim/issues/1848)): equivalents we sell ourselves show again on the product page as "Mağazada gör" links, without their part number; unlinked equivalent numbers stay hidden.

### Changed
- **Shopper product names, part number hidden** ([#1846](https://github.com/aokcuoglu/getirbakim/pull/1846), [#1844](https://github.com/aokcuoglu/getirbakim/issues/1844)): cards, the product page, cart, checkout, search suggestions and the kit builder show the part name ("Ön Fren Balatası"), led by the garage vehicle when the part fits it ("Renault Clio V (2019–2023) TRW Ön Fren Balatası"). The manufacturer's part number is no longer shown to shoppers, nor in the address or tab title; OEM numbers stay, other brands' equivalent numbers are hidden. The Merchant feed and structured data keep the MPN; order e-mails, order pages and the admin keep the code. Order lines record the name the cart showed. Supplier data is unchanged.
- **Short product addresses** ([#1851](https://github.com/aokcuoglu/getirbakim/pull/1851), [#1850](https://github.com/aokcuoglu/getirbakim/issues/1850)): `/urun/<brand>-<part name>-<11-character id>` replaces `/urun/<brand>-<name>-<part number>-<uuid>`. Old addresses (UUID or old slug) 308 to the new one.

### Fixed
- **Merchant feed images** ([#1845](https://github.com/aokcuoglu/getirbakim/pull/1845), [#1843](https://github.com/aokcuoglu/getirbakim/issues/1843)): 5,053 images Merchant Center flagged for promotional overlays or invalid encoding are left out of the feed.

### Deploy and operations
- No `db:setup` change; no vehicle or oil data change.
- **Every product address changes** (owner accepted 2026-12-10): old addresses 308 to the new ones and the next IndexNow run reports old and new (paced by the daily budget, see `docs/indexnow.md`). Expect a few weeks of Search Console movement; the sitemap and Merchant feed carry the new addresses.
- After `release-aws`: open a product by an old address and check the 308; on a product page check that no part number shows and that an in-store equivalent link opens; refresh the Merchant feed and watch the image diagnostics.

## v0.61.0 — 2026-12-09

Release of `dev` since v0.60.0 (8 pull requests). This release:
- rebuilds the admin panel (`/yonetim`) around seven sections, with one job and one main table per page (epic [#1825](https://github.com/aokcuoglu/getirbakim/issues/1825));
- lets a shopper on parts that fit a whole body generation (wipers, cabin filters, bulbs) skip the engine choice.

It does not deploy; AWS production is released separately through `release-aws.yml`.

### Added
- **Generation before engine** ([#1824](https://github.com/aokcuoglu/getirbakim/pull/1824), [#1823](https://github.com/aokcuoglu/getirbakim/issues/1823)): on categories whose fits are bound to the body generation, the vehicle picker lists the generation and hides the engine field; "Motorumu seçip aracımı garaja kaydet" still saves a full vehicle.

### Changed
- **Admin structure** (epic [#1825](https://github.com/aokcuoglu/getirbakim/issues/1825)):
  - **Seven sections** ([#1827](https://github.com/aokcuoglu/getirbakim/pull/1827), [#1826](https://github.com/aokcuoglu/getirbakim/issues/1826)): the sidebar shows Genel bakış, Siparişler, Müşteriler, Ürünler, Katalog verisi, Tedarikçiler and Ayarlar, defined once in `adminNav`; each section's pages are tabs above the page with counts and status icons. A new page is a tab, not a sidebar entry.
  - **Overview and orders** ([#1834](https://github.com/aokcuoglu/getirbakim/pull/1834), [#1828](https://github.com/aokcuoglu/getirbakim/issues/1828)): pending work first, history in "Ayrıntılar"; order delivery and payment details open in a dialog.
  - **Customers** ([#1835](https://github.com/aokcuoglu/getirbakim/pull/1835), [#1832](https://github.com/aokcuoglu/getirbakim/issues/1832)): partners' six tables become one table with six tabs.
  - **Products and matching** ([#1833](https://github.com/aokcuoglu/getirbakim/pull/1833), [#1831](https://github.com/aokcuoglu/getirbakim/issues/1831)) and **catalog data** ([#1836](https://github.com/aokcuoglu/getirbakim/pull/1836), [#1829](https://github.com/aokcuoglu/getirbakim/issues/1829)): at most four summary tiles and one main table; charts, source tables and diagnostics move to "Ayrıntılar".
  - **Suppliers** ([#1837](https://github.com/aokcuoglu/getirbakim/pull/1837), [#1830](https://github.com/aokcuoglu/getirbakim/issues/1830)): "Güncelle" opens from the page header; run history, the duration chart, exchange rates and Dinamik brand coverage move to "Ayrıntılar"; the health alert above the tabs is one line, its scope table and retry form are on the sync tab.

### Fixed
- **Admin on phones** ([#1839](https://github.com/aokcuoglu/getirbakim/pull/1839), [#1838](https://github.com/aokcuoglu/getirbakim/issues/1838)): supplier filter toolbars wrap at 390 px instead of being clipped, and the products and shared-images tabs scroll.

### Deploy and operations
- No `db:setup` change; no vehicle or oil data change.
- After `release-aws`, sign in to `/yonetim` and walk the seven sections on desktop and phone; on the storefront, pick a vehicle on `/kategori/silecek`.

## v0.60.0 — 2026-12-09

Release of `dev` since v0.59.0 (4 pull requests). This release brings the admin panel (`/yonetim`) to the storefront's design language and makes it quieter (epic [#1806](https://github.com/aokcuoglu/getirbakim/issues/1806)): a title and at most one short line per page, rules behind a "Nasıl çalışır?" button, and edits in dialogs. The storefront is unchanged.

It does not deploy; AWS production is released separately through `release-aws.yml`.

### Changed
- **Admin redesign** (epic [#1806](https://github.com/aokcuoglu/getirbakim/issues/1806); the IBM Carbon colour rule is retired):
  - **Foundations and copy** ([#1812](https://github.com/aokcuoglu/getirbakim/pull/1812), [#1807](https://github.com/aokcuoglu/getirbakim/issues/1807)): cobalt primary `#1e50da`, navy-ink neutrals, 12px corners and Manrope in `admin.css`, with a navy dark theme; every text pair is at least 4.5:1. Page titles use the italic display style. Long page intros move into the new `PageHelp` popover; the Inter woff2 subsets are removed. AGENTS.md, DESIGN.md and the UI reviewer agent describe the new rule.
  - **Product detail edits in dialogs** ([#1815](https://github.com/aokcuoglu/getirbakim/pull/1815), [#1814](https://github.com/aokcuoglu/getirbakim/issues/1814)): the store-info and price cards show a summary; their forms open from "Düzenle" in the new `EditDialog` and close after a clean save.
  - **Settings and accounts in dialogs** ([#1817](https://github.com/aokcuoglu/getirbakim/pull/1817), [#1816](https://github.com/aokcuoglu/getirbakim/issues/1816)): service discount and status, "Yeni servis", partner limit and B2B discount, payment term and the synonym "Yeni grup" open in dialogs; the partners table loses two columns.
  - **Quiet sub-pages** ([#1819](https://github.com/aokcuoglu/getirbakim/pull/1819), [#1818](https://github.com/aokcuoglu/getirbakim/issues/1818)): about 180 long card, field and alert texts across suppliers, catalog, product cards, orders, partners, reviews, search and matching become one short line, with the rules in a page or card `PageHelp`. Manual list and CSV uploads, the manual refund reference, and product reference and spec additions open in dialogs.
- The pricing workspace stays inline because of its live preview; one-click row actions stay as buttons.

### Deploy and operations
- No `db:setup` change; no vehicle or oil data change.
- After `release-aws`, sign in to `/yonetim` and check the overview, orders, a supplier page and a product detail on desktop and phone.

## v0.59.0 — 2026-12-09

Release of `dev` since v0.58.0 (8 pull requests). This release:
- moves the whole storefront to the new cobalt / italic-display design language, in six phases (epic [#1778](https://github.com/aokcuoglu/getirbakim/issues/1778));
- lets a shopper who does not know the engine list a model year's parts, with an engine note on each card;
- fixes `oldest_commerce_success` in `/api/health/suppliers`.

It does not deploy; AWS production is released separately through `release-aws.yml`.

### Added
- **Storefront redesign** (epic [#1778](https://github.com/aokcuoglu/getirbakim/issues/1778); the phase 1 that left v0.58.0 is back):
  - **Foundations** ([#1799](https://github.com/aokcuoglu/getirbakim/pull/1799), [#1798](https://github.com/aokcuoglu/getirbakim/issues/1798)): cobalt primary `#1e50da` and ink, hairline, accent, `selected`, `tint` and status tokens; 12px radius; navy elevation shadows. Manrope for body text, Plus Jakarta Sans 800 italic as the display face, both self-hosted. `storeButton` gets a blue glow and a 1px hover lift. Every text pair is at least 4.5:1. `/yonetim` is unchanged.
  - **Header, navigation and footer** ([#1788](https://github.com/aokcuoglu/getirbakim/pull/1788), [#1783](https://github.com/aokcuoglu/getirbakim/issues/1783)): tinted top bar, 600-weight category bar, pill search forms with a ring focus, a destructive cart counter, the new footer and cookie bar, and a cobalt wordmark.
  - **Home page** ([#1793](https://github.com/aokcuoglu/getirbakim/pull/1793), [#1792](https://github.com/aokcuoglu/getirbakim/issues/1792)): a cobalt gradient hero replaces the photo and its three image preloads; the headline is now the LCP element. Display-face section heads, a tinted featured band, and the same gradient on the Bakım Robotu banner and page.
  - **Listing pages and filters** ([#1801](https://github.com/aokcuoglu/getirbakim/pull/1801), [#1800](https://github.com/aokcuoglu/getirbakim/issues/1800)): gradient heroes on `/katalog`, `/kategori`, `/yedek-parca` and `/marka`; token status boxes; 800-weight prices; pill chips.
  - **Product page** ([#1803](https://github.com/aokcuoglu/getirbakim/pull/1803), [#1802](https://github.com/aokcuoglu/getirbakim/issues/1802)): about 140 hex utilities mapped to tokens; 800-weight price; DESIGN.md gains a product-page section.
  - **Cart, checkout, account and info pages** ([#1805](https://github.com/aokcuoglu/getirbakim/pull/1805), [#1804](https://github.com/aokcuoglu/getirbakim/issues/1804)): the remaining hex utilities mapped to tokens. `HeroBackdrop` and its five banner images are removed. The storefront sheet is 250,260 B, back under the 248 KiB budget.
- **"Motorumu bilmiyorum" model-year listing** ([#1791](https://github.com/aokcuoglu/getirbakim/pull/1791), [#1756](https://github.com/aokcuoglu/getirbakim/issues/1756)):
  - Once the model and year are chosen, the vehicle picker offers "Motorumu bilmiyorum". It lists the model units with a type for that year, linking to the unit's model page with `?year=`, inside the current category when opened from one.
  - The listing shows the products linked at engine level to the year's types. A card that fits only some engines is labelled, e.g. `Yalnız: 1.6 dizel · 88 kW (120 hp)`. A banner shows the count and a "Tüm model yılları" link.
  - `?year=` pages are `noindex,follow`; canonicals and existing URLs are unchanged.

### Fixed
- **`oldest_commerce_success` in `/api/health/suppliers`** ([#1809](https://github.com/aokcuoglu/getirbakim/pull/1809), [#1808](https://github.com/aokcuoglu/getirbakim/issues/1808)): it read only the scopes with commerce sync on. Production's 797 catalog-only scopes without a commerce success had made it always `null`. The status code logic is unchanged.

### Deploy and operations
- No `db:setup` change; no vehicle or oil data change.
- After `release-aws`, check the home page, a listing, a product page and the cart on desktop and phone. Fonts and the hero gradient are new assets.

## v0.58.0 — 2026-12-08

Release of `dev` since v0.57.0 (13 pull requests). This release:
- turns the vehicle picker into a four-field form (Marka → Model yılı → Model → Motor), asks the year before the model in the words of the registration (ruhsat), and asks about the body or generation only when the answer matters;
- lists only the garage vehicle's fitting products on a listing while a vehicle is selected;
- redesigns the product page for shoppers, with part-type and brand notes, and brings the same language to listing cards and the sidebar;
- adds an "Araç markaları" mega menu to the header (marka → model → nesil);
- lists only priced products and vehicle category pages with a full first page in the sitemap;
- lets an admin apply a rejected Dinamik, Başbuğ or SETA full import after approval ("Yine de uygula");
- lets `fetch-types` ask parts2world only the articles of uncategorized enrichments.

It does not deploy; AWS production is released separately through `release-aws.yml`.

### Added
- **Year-first vehicle picker** ([#1755](https://github.com/aokcuoglu/getirbakim/pull/1755), [#1741](https://github.com/aokcuoglu/getirbakim/issues/1741)):
  - The flow is Marka → Model → **Model yılı** → Yakıt → Motor, then only if still ambiguous binek/ticari → kasa (nesil) → gövde → versiyon → Onay.
  - The year grid carries the hint "Ruhsatında Model yılı yazar". A model year runs one year past a closed type's production, and to next year for open types. The garage check uses the same window, so saved vehicles stay valid.
  - Engine rows are in registration language ("2.0 dizel · 110 kW (150 hp)") and filtered by the chosen year.
  - Binek/ticari, old/new body (with the series photos) and body style are asked in plain words, never with a TecDoc code as the main label.
  - Opened from a category page, the picker skips a question that cannot change the category's products. It checks at most 12 types, 3 at a time, within 2.5 s; otherwise it asks. "Kasa ve nesli kendim seçeyim" brings the question back.
  - Generation-pick categories (wipers…) list only the units with a type for the chosen year.
- **Vehicle picker as a four-field form** ([#1763](https://github.com/aokcuoglu/getirbakim/pull/1763), [#1759](https://github.com/aokcuoglu/getirbakim/issues/1759)):
  - One compact form instead of the long model list: a centred dialog on desktop, full screen under 600 px. The fields are **Marka → Model yılı → Model → Motor**, each a native select; a field with one option reads as chosen, and each field restarts the ones after it.
  - With the year chosen first, the model field lists only the families with a series that can carry that year (Renault 2019: 23 families instead of 62). Passenger and commercial families are separate option groups.
  - The engine rows are the #1741 registration-language rows, grouped by fuel. The remaining #1741 questions, the category-aware skip and the generation units (silecek) stay below the form. Quick search, the garage tab, storage, URLs and SEO are unchanged.
- **Listings narrowed to the garage vehicle** ([#1762](https://github.com/aokcuoglu/getirbakim/pull/1762), [#1761](https://github.com/aokcuoglu/getirbakim/issues/1761)):
  - While a garage vehicle is selected, a listing shows only the products linked to it: its count, facets and pages are the `fits=vehicle` listing's, with a status line naming the vehicle. The #884 lead row and the unfiltered "Tüm sonuçlar" list are gone.
  - When nothing in the listing fits, the full listing stays with the existing "aracına bağlı ürün bulunamadı" note. Without a vehicle (crawlers included) nothing changes; URLs and canonicals stay the plain listing's. DESIGN.md's vehicle rule is updated.
- **Consumer-friendly product page** ([#1758](https://github.com/aokcuoglu/getirbakim/pull/1758), [#1757](https://github.com/aokcuoglu/getirbakim/issues/1757)):
  - Gallery, key facts and a sticky purchase card on desktop; one column on phones with the existing bottom buy bar. A horizontal section nav replaces the side nav.
  - The facts column shows the brand and part number (copyable), the garage box, four key specification tiles and links to the compatible vehicles and the OEM/equivalent numbers. The purchase card holds one price ("KDV dahil · kargo ücreti hariç"), quantity, "Sepete ekle", stock, payment options and quick links.
  - New static content: notes for 36 part types (`src/content/part-type-notes.ts`), ~55 brand notes (`src/content/brand-notes.ts`) and a "Kısaca bu ürün" summary built only from the page's own data.
  - Metadata, indexing, JSON-LD and the purchase/cart logic are unchanged.
- **Consumer-friendly listing cards and sidebar** ([#1768](https://github.com/aokcuoglu/getirbakim/pull/1768), [#1767](https://github.com/aokcuoglu/getirbakim/issues/1767)):
  - Grid cards follow the product page (#1757): two-line titles, folded specifications, a tinted stock line and a full-width one-unit "Sepete ekle". Compare and the safety link show only in list view. Four columns from 1280px.
  - The sidebar uses rounded cards with a blue-tint active category; popular makes show as chips. Stray-word and unused card header utilities were dropped to keep the storefront sheet under its 248 KB budget ([#1776](https://github.com/aokcuoglu/getirbakim/pull/1776), [#1775](https://github.com/aokcuoglu/getirbakim/issues/1775)).
- **Header vehicle make mega menu** ([#1780](https://github.com/aokcuoglu/getirbakim/pull/1780), [#1772](https://github.com/aokcuoglu/getirbakim/issues/1772)):
  - An "Araç markaları" entry next to Katalog. On desktop a three-column panel: 16 popular makes → the make's models (search; popular, other, commercial, classic, two-wheelers) → generation cards with photo and years linking to `/yedek-parca/<make>/<unit>`. On phones the same steps full screen with a back button.
  - Data comes from `GET /api/vehicles?menuMake=<slug>` (10-minute per-process cache) on first hover, focus or tap. Only units that list products are linked.
- **Sitemap: priced products and substantial vehicle pages only** ([#1773](https://github.com/aokcuoglu/getirbakim/pull/1773), [#1742](https://github.com/aokcuoglu/getirbakim/issues/1742)):
  - A supplier product is indexable and in the sitemap, IndexNow and the merchant feed only when it has a positive cost and no open price anomaly (on itself or on a listed, priced offer of its group). This is a stable fact, not the live price, so a sync outage cannot empty the sitemap. Unpriced pages answer 200 with `noindex,follow`. Dinamik price-only cards are `noindex,follow` and left out.
  - Category × make and category × make × model pages need 24 products (a full first page) for robots and the sitemap; make × model and manufacturer pages stay at 10. `model-categories.xml` no longer truncates silently at 45,000 URLs (dev data: 28,293 instead of 77,012 qualifying / 45,000 served).
- **Apply a rejected supplier import after admin approval** ([#1794](https://github.com/aokcuoglu/getirbakim/pull/1794), [#1766](https://github.com/aokcuoglu/getirbakim/issues/1766)):
  - For the latest rejected full import of a Dinamik, Başbuğ or SETA scope, an admin-only "Yine de uygula" action appears on `/yonetim/tedarikciler` under "Açık sorunlar" and on each supplier's page. It is meant for cases such as Dinamik's FTE and KRAFTVOLL KLIMA RADYATORU groups, which the quality gate rejects every night after the supplier stopped selling them.
  - A confirmation dialog compares the last successful import with the rejected one. Applying re-fetches the list and runs the normal import path with the quality gate skipped once for that scope, only while the new list stays close to the rejected numbers.
  - `supplier_imports` records `approved_import_id`, `approved_by` and `approved_at`; a unique partial index lets one rejection be applied at most once. Missing, empty, superseded or already applied imports are refused.
- **`fetch-types --uncategorized`** ([#1760](https://github.com/aokcuoglu/getirbakim/pull/1760), [#1749](https://github.com/aokcuoglu/getirbakim/issues/1749)):
  - Without the flag, `fetch-types` asks every parts2world article without a stored answer. On production that is ~154k articles, about 110 h under collect's locks.
  - With the flag it asks only the articles of enrichments without categories that the crawl catalog does not name either: ~36k.

### Not included
- Storefront design foundations ([#1781](https://github.com/aokcuoglu/getirbakim/pull/1781), phase 1 of #1778) were merged into `dev` and reverted before the release ([#1790](https://github.com/aokcuoglu/getirbakim/pull/1790), [#1789](https://github.com/aokcuoglu/getirbakim/issues/1789)), so a half-finished redesign does not go live. They return with the later redesign phases.

### Deploy and operations
- After `release-aws`, the sitemap revalidates within 6–12 h. The scheduled IndexNow send then reports roughly 53–60k removals (~9% per chunk, under the 50% `removalAnomaly` guard), spread over runs at the 50,000 limit (#1773).
- `db:setup` (run by `release-aws`) adds three nullable columns and one unique partial index to `supplier_imports` (#1794); idempotent. No vehicle data change.
- After `release-aws`, #1749 runs as one-off operations tasks. Each step needs owner approval:
  1. `node --import tsx scripts/parts2world-enrichment.ts fetch-types --uncategorized --limit 5000`, repeated batch by batch (~3.5 h each). Collect runs between the batches.
  2. Then `npm run enrichment:categories -- backfill-types --source parts2world --dry-run`, followed by the write.

## v0.57.0 — 2026-12-08

Release of `dev` since v0.56.0 (4 pull requests). This release:
- builds product page titles the way people search for parts: brand, part number, part type and the vehicle;
- keeps the vehicle list out of product card reads, so listings transfer and validate far less data;
- lets `backfill-types` take a parts2world enrichment's part type from the crawl catalog, so ~12.5k uncategorized products can join their category pages;
- lets the read-only tunnel role read the parts2world schema.

It does not deploy; AWS production is released separately through `release-aws.yml`.

### Added
- **Search-shaped product page titles** ([#1745](https://github.com/aokcuoglu/getirbakim/pull/1745), [#1743](https://github.com/aokcuoglu/getirbakim/issues/1743)):
  - The product page `<title>` is now `brand + part number + part type – vehicle uyumlu` (e.g. `VALEO 585490 Hava Filtresi – Mercedes-Benz C-Class uyumlu`) instead of the supplier's abbreviated name.
  - The identity (brand and part number) is never cut. The part type comes from the supplier name's leading words, with the category label as fallback. The vehicle is the model the supplier name names first, then the existing primary vehicle / make fallback. The budget is 60 characters; the #659 rules and the OEM suffix of short titles stay.
  - The meta description lists the title's vehicle first.
  - The Merchant feed title, H1, on-page name, JSON-LD `name`, admin SEO override and the discontinued-page title are unchanged.
  - `npm run seo:title-sample` (read-only) prints before/after titles and fails when a title is over budget or loses its brand or number.

### Fixed
- **Uncategorized parts2world products** ([#1748](https://github.com/aokcuoglu/getirbakim/pull/1748), [#1747](https://github.com/aokcuoglu/getirbakim/issues/1747)):
  - 48,903 production parts2world enrichments had no category, so 65,170 storefront rows were on no category page. Example: BOSCH F 026 407 327 was missing from `/kategori/yag-filtreleri-242`, with or without "Aracıma uyanlar". Their part type was unknown on production: `parts2world_article_types` holds 730 articles there.
  - `backfill-types --source parts2world` now also reads the type from the crawl catalog (`parts2world.articles.spare_info`) when no named answer is stored. The same brand and part number check applies, and a stored named answer wins. Without the schema, or without read access to it, only stored answers are used.
  - Measured on production: 12,507 of the uncategorized enrichments get a type this way. The other ~36k need `fetch-types` ([#1749](https://github.com/aokcuoglu/getirbakim/issues/1749)).
- **Read-only tunnel role and parts2world** ([#1751](https://github.com/aokcuoglu/getirbakim/pull/1751), [#1750](https://github.com/aokcuoglu/getirbakim/issues/1750)): `scripts/aws/readonly-role.sql` grants `getirbakim_readonly` USAGE and SELECT on schema `parts2world`, with default privileges, when the schema exists and the app role owns it. The verification lists both schemas.

### Changed
- **Product card payload** ([#1746](https://github.com/aokcuoglu/getirbakim/pull/1746), [#1744](https://github.com/aokcuoglu/getirbakim/issues/1744)): the card reads (`getAutomaticProductImages`, `getCatalogProductDetails`: home, catalog, cart, partner catalog, maintenance kits, merchant feed) keep only the first vehicle of the enrichment payload, which is ~14 KB of its ~15 KB. On a sample of 800 products the checks gave identical results and the data shrank from 14.7 MB to 1.18 MB. The product page and the fitment reads still read the full payload.

### Deploy and operations
- No `db:setup` change.
- After `release-aws`, write the parts2world categories as a one-off operations task. Each step needs owner approval:
  1. `npm run enrichment:categories -- backfill-types --source parts2world --dry-run` (expect ~12.5k `mapped`).
  2. The same command without `--dry-run`. `imported_at` moves only for rows whose categories changed.
  3. Check that `/kategori/yag-filtreleri-242?q=F026407327` lists the BOSCH filter.
- `scripts/aws/readonly-role.sql` is not run by the deploy. Apply it by hand as the RDS master through the write tunnel (`docs/aws-db-tunnel.md`). It also rotates the read-only password, so this needs owner approval.

## v0.56.0 — 2026-12-05

Release of `dev` since v0.55.0 (3 pull requests). This release:
- keeps approved reviews visible for a year when a product is hidden or its supplier row is deleted, on a noindex "Bu ürün artık satılmıyor" page;
- makes `next start` exit at once on SIGTERM while the storefront warm-up runs, and lets Postgres cancel statements of a client that is gone;
- warms the make × category generation lists on container start.

It does not deploy; AWS production is released separately through `release-aws.yml`.

### Added
- **Discontinued product page** ([#1738](https://github.com/aokcuoglu/getirbakim/pull/1738), [#1728](https://github.com/aokcuoglu/getirbakim/issues/1728)):
  - A product that is hidden or whose supplier row is gone, and that has an approved review moderated in the last 12 months, gets a page instead of a 404 (Yönetmelik m. 28/B(4)).
  - The page shows the name, image, brand and part number, a "Bu ürün artık satılmıyor" note with "Benzer ürünleri gör", and the approved reviews.
  - It has no price, cart, restock form or JSON-LD, its metadata is `noindex, follow` without a canonical, and it stays out of the sitemap and the merchant feed.
  - Approval stores the review's master product in `product_reviews.master_product_id`, so a deleted supplier row no longer loses its reviews; while the live link exists it wins. `merged_into` is followed one hop.
  - `/yonetim/urunler/<id>` shows the count of published reviews and says what hiding does; hiding is not blocked.

### Fixed
- **SIGTERM during the storefront warm-up** ([#1737](https://github.com/aokcuoglu/getirbakim/pull/1737), [#1734](https://github.com/aokcuoglu/getirbakim/issues/1734)):
  - The warm-up, the delayed sitemap warm-up and the sitemap timer abort on SIGTERM/SIGINT; Next still drains visitor requests and exits with 143. Measured exit after SIGTERM: ~4.8 s before, 19–30 ms after.
  - New pool connections set `client_connection_check_interval` (default 1 s, `DATABASE_CLIENT_CHECK_INTERVAL_MS`, 0 = off), so Postgres cancels a running statement soon after its client is gone. This applies to every importer of `db.ts`.
  - `npm run harness:sigterm` measures the exit time and the leftover DB sessions.

### Changed
- **Generation list warm-up** ([#1736](https://github.com/aokcuoglu/getirbakim/pull/1736), [#1725](https://github.com/aokcuoglu/getirbakim/issues/1725)): on container start the generation-pick and top-level categories' make × category rows are loaded before the page warm-up, so the first visitor after a deploy gets the generation list.

### Deploy and operations
- `db:setup` adds `product_reviews.master_product_id`, fills it once for approved reviews, and creates `product_reviews_master_idx`; `db:setup` builds `products_merged_into_idx` concurrently before its schema transaction.
- If AWS is still on v0.54.0, the v0.55.0 operations notes below apply to this deploy as well.
- The v0.55.0 note "do not hide a product that has approved reviews younger than one year" no longer applies.
- After release, read the `Storefront warm-up: category models …` line in the ECS logs, and watch the RDS slow log for the discontinued-product check on old 404 addresses.

## v0.55.0 — 2026-12-05

Release of `dev` since v0.54.0 (8 pull requests). This release:
- collects verified-purchase product reviews, moderates them in /yonetim and shows approved ones on the product page with rating JSON-LD;
- e-mails buyers when a review is rejected and invites them to review once, 7 days after delivery;
- updates the legal texts (KVKK Aydınlatma Metni, Gizlilik Politikası, Üyelik ve Kullanım Koşulları) for reviews;
- lets shoppers pick a vehicle by generation for cabin filters and bulbs, and shows the bulb type on bulb cards;
- persists the make × category generation list and widens it to every non-root category.

It does not deploy; AWS production is released separately through `release-aws.yml`.

### Added
- **Verified-purchase product reviews** ([#1716](https://github.com/aokcuoglu/getirbakim/issues/1716)):
  - **Collection and moderation** ([#1720](https://github.com/aokcuoglu/getirbakim/pull/1720)):
    - Buyers of delivered order lines review them from `/siparis/<id>/degerlendirme`.
    - The masked name ("A*** Y***", optionally "Ahmet Y***") is snapshotted at submission.
    - Admins approve or reject in `/yonetim/degerlendirmeler`, with an audit trail in `product_review_events`.
  - **Legal texts, admin delete and purge** ([#1722](https://github.com/aokcuoglu/getirbakim/pull/1722), [#1719](https://github.com/aokcuoglu/getirbakim/issues/1719)):
    - The KVKK, Gizlilik and Üyelik texts get a "Ürün Değerlendirmeleri" section (owner-approved, 2026-12-05).
    - Admins can delete a review.
    - Pending and rejected reviews are purged after 6 months.
    - Buyers who refund after delivery can still review.
  - **Rejection e-mail** ([#1724](https://github.com/aokcuoglu/getirbakim/pull/1724), [#1721](https://github.com/aokcuoglu/getirbakim/issues/1721)): a rejection queues a `review_rejected` mail with the reason and a signed edit link. Rejections made before this release are never mailed.
  - **Review invitation** ([#1729](https://github.com/aokcuoglu/getirbakim/pull/1729), [#1718](https://github.com/aokcuoglu/getirbakim/issues/1718)):
    - Each order gets one `review_invite` mail 7 days after delivery, with no reminders.
    - Only orders delivered after the rollout cut-off (`commerce_review_invite_rollout.starts_at`, set by this release's `db:setup`) are invited.
    - The mails are queued by the existing 5-minute reconcile sweep.
  - **Product page and JSON-LD** ([#1731](https://github.com/aokcuoglu/getirbakim/pull/1731), [#1717](https://github.com/aokcuoglu/getirbakim/issues/1717)):
    - The product page shows the average, count and approved reviews, sorted newest first regardless of rating.
    - Each review carries a "Doğrulanmış satın alma" badge and the masked name.
    - Pagination is `?yorumlar=N`, and there is a "Değerlendirme kuralları" link.
    - A product's reviews are resolved across its supplier siblings.
    - The Product node gets `aggregateRating` and up to 3 `Review` nodes from approved reviews only; with reviews but no valid Offer it is printed without `offers`.
    - Moderation revalidates the product page.
- **Generation picking for cabin filters and bulbs** ([#1723](https://github.com/aokcuoglu/getirbakim/pull/1723), [#1705](https://github.com/aokcuoglu/getirbakim/issues/1705)):
  - Polen filtreleri (246) and ampuller (1074, including far ampulleri 11062) use the generation step like wipers.
  - Each category has its own sheet copy.
  - Brand pages get the open generation list, and cards get "Yalnız: …" chips.
- **Bulb type on bulb cards** ([#1730](https://github.com/aokcuoglu/getirbakim/pull/1730), [#1726](https://github.com/aokcuoglu/getirbakim/issues/1726)):
  - Bulb-category cards show "Lamba tipi: H7" from the "Lamp Type" specification, through a strict whitelist parser; unknown values show nothing.
  - About 189 of the 258 listed bulbs on dev get a chip.

### Changed
- **Make × category generation list** ([#1715](https://github.com/aokcuoglu/getirbakim/pull/1715), [#1709](https://github.com/aokcuoglu/getirbakim/issues/1709)):
  - The listed series are read once per category for all makes, in the `heavy` lane, and persisted in `storefront_listing_cache` (`listed-category-models`).
  - Every non-root category now shows the make's generations: open above the products for generation-pick categories, collapsed below them elsewhere.

### Deploy and operations
- `db:setup` creates `product_reviews` and `product_review_events` (guarded indexes).
- `db:setup` swaps the `commerce_order_emails` kind CHECK to add `review_rejected` and `review_invite`.
- `db:setup` creates `commerce_review_invite_rollout` and inserts its row once, with `starts_at` = deploy time. The first invitations go out 7 days after the release, and only for orders delivered after it.
- infra#74 (tables.tsv: reviews tables empty-personal, rollout table kept) is merged and the Dev stack is redeployed.
- Do not moderate reviews in /yonetim while the deploy runs.
- Until [#1728](https://github.com/aokcuoglu/getirbakim/issues/1728) is done, do not hide a product that has approved reviews younger than one year (Yönetmelik m. 28/B(4)).
- After release, run the Rich Results Test on a product with approved reviews.
- After release, watch the logs for `boundedQuery timeout: catalog.listedCategoryModels`.

## v0.54.0 — 2026-12-05

Release of `dev` since v0.53.1 (5 pull requests). This release:
- lets admins set and clear a master brand's Bakım Robotu class in /yonetim;
- lets shoppers pick a vehicle by generation in the wiper-blade category;
- adds shipping details to the product Offer JSON-LD (Search Console merchant listings);
- trims the storefront home bundle.

It does not deploy; AWS production is released separately through `release-aws.yml`.

### Added
- **Brand tiers in /yonetim** ([#1701](https://github.com/aokcuoglu/getirbakim/pull/1701), [#1681](https://github.com/aokcuoglu/getirbakim/issues/1681)):
  - The Markalar list (`/yonetim/urun-eslestirme`) shows a read-only **Sınıf** column; the Düzenle dialog sets or clears it (Belirlenmedi / Ekonomik / Fiyat/Performans / Premium).
  - `brand_tiers.updated_by` (FK to accounts, `ON DELETE SET NULL`) records who set it; clearing deletes the row.
  - `brand_merge` moves the source brand's tier to the target when the target has none.
- **Generation picker in the wiper category** ([#1703](https://github.com/aokcuoglu/getirbakim/pull/1703), [#1702](https://github.com/aokcuoglu/getirbakim/issues/1702)):
  - On `/kategori/silecek` the garage sheet lists the model family's generations after the family and links straight to the model × category page; the series → fuel → engine flow stays available for saving to the garage.
  - Cards whose fitment covers only some of a generation's series show a "Yalnız: …" chip.
  - New bounded reads `catalog.listedCategoryModels` (cached 10 min, 8 s limit) and `catalog.cardSeriesFits` (3 s); both degrade silently.

### Fixed
- **`shippingDetails` in the product Offer** ([#1708](https://github.com/aokcuoglu/getirbakim/pull/1708), [#1707](https://github.com/aokcuoglu/getirbakim/issues/1707)):
  - Search Console flagged merchant listings for a missing `shippingDetails`. The Offer now carries the cart's shipping rule on the item's own list price (free in production), destination TR, and the Merchant Center delivery terms (14:00 cutoff, 1–2 business days handling Mon–Sat, 1–3 days transit).
  - `review` / `aggregateRating` stay out on purpose: the store has no customer reviews.

### Changed
- **Lighter home bundle** ([#1665](https://github.com/aokcuoglu/getirbakim/pull/1665), [#1640](https://github.com/aokcuoglu/getirbakim/issues/1640)): the newsletter consent checkbox and the phone footer groups are plain HTML instead of Base UI Checkbox/Collapsible; `/` gzip JS 213.8 → 207.5 KB.
- **`harness:css -- --unused`** ([#1664](https://github.com/aokcuoglu/getirbakim/pull/1664), [#1642](https://github.com/aokcuoglu/getirbakim/issues/1642)): lists unreferenced class selectors in the built storefront stylesheets (developer tooling only).

### Deploy and operations
- `db:setup` adds `brand_tiers.updated_by` (guarded; the FK takes a one-time short SHARE ROW EXCLUSIVE lock on `accounts`) and replaces `brand_merge`. No backfill, no data step.
- After release, watch the logs for `boundedQuery timeout: catalog.listedCategoryModels` / `catalog.cardSeriesFits`.
- After release, use "Validate fix" on the Search Console merchant listings report.

## v0.53.1 — 2026-12-03

Release of `dev` since v0.53.0 (1 pull request). This release:
- stops the parts2world crawl lane and collect run as an outage when the site cannot be reached at all, instead of charging the failure to vehicles or products.

It does not deploy; AWS production is released separately through `release-aws.yml`.

### Fixed
- **Unreachable parts2world is an outage** ([#1697](https://github.com/aokcuoglu/getirbakim/pull/1697), [#1696](https://github.com/aokcuoglu/getirbakim/issues/1696)):
  - The client reports a connect-stage failure (rejected TLS certificate, DNS, refused or unreachable host, connect timeout) as `SourceUnreachable` after its one retry; connection resets, HTTP failures and timeouts are unchanged.
  - The catalog crawl ends the run as `outage` (exit 2) at once, without counting group attempts, adding failed groups or parking the vehicle as `partial`.
  - `enrichment:parts2world collect` and `fetch-types` stop the run without recording an outcome for the row, so it stays open for the next run.
  - Background: since 2026-12-02 parts2world.com serves a self-signed certificate; the VPS crawl had parked 340 vehicles (requeued by hand) and the AWS collect recorded `error` for the same rows every 30 minutes.

### Deploy and operations
- No schema change and no data step.
- The VPS crawl already runs this code (updated from `dev` on 2026-12-03); the AWS `p2w-collect` task gets it with `release-aws`.

## v0.53.0 — 2026-12-02

Release of `dev` since v0.52.0 (2 pull requests). This release:
- adds a freshness check for the VPS → S3 parts2world exports;
- makes logo compaction idempotent for palette PNGs that stay over the byte budget.

It does not deploy; AWS production is released separately through `release-aws.yml`.

### Added
- **parts2world export freshness check** ([#1689](https://github.com/aokcuoglu/getirbakim/pull/1689), [#1672](https://github.com/aokcuoglu/getirbakim/issues/1672)):
  - `parts2world-crawl-transfer status [--dir]` scans export prefixes newest first and stops at the first full export; it does not touch the database.
  - It prints a JSON summary. When the newest export is older than 24 h (`P2W_EXPORT_MAX_AGE_HOURS`) or the newest full export is older than 8 days (`P2W_FULL_EXPORT_MAX_AGE_DAYS`), it logs `p2w_export_stale` and exits 1.
  - An unreadable manifest fails with the export id; invalid limits are rejected before the scan.

### Fixed
- **Idempotent logo compaction** ([#1692](https://github.com/aokcuoglu/getirbakim/pull/1692), [#1691](https://github.com/aokcuoglu/getirbakim/issues/1691)): `compactLogo` repeats a pass until nothing changes, so a palette PNG that stays over `logoByteBudget` is no longer re-quantized on every run. Logos within budget compact as before.

### Deploy and operations
- No schema change and no data step.
- The freshness check alarms in production only after getirbakim-infra#71 runs `status` after `import && match-catalog --enqueue` in the `p2w-catalog-import` task.

## v0.52.0 — 2026-12-02

Release of `dev` since v0.51.1 (18 pull requests). This release:
- turns on remarketing under a disclosed purpose, so every visitor re-consents (consent v5);
- lets operations require `X-Partner-Customer-Id` per partner;
- ranks Bakım Robotu tier cards by brand class (curated per brand, then the brand's REPXPERT majority);
- keeps watermarked supplier images out of the Merchant Center feed;
- drops the Product JSON-LD node on offer-less product pages and makes `sku` whitespace-free;
- retries parts2world collect rows that failed on a network/TLS error;
- makes the VPS parts2world crawl DB restorable from its S3 exports;
- drops the unused enrichment tombstone log and the remaining Mac-era code and modes.

It does not deploy; AWS production is released separately through `release-aws.yml`.

### Added
- **Remarketing with re-consent** ([#1659](https://github.com/aokcuoglu/getirbakim/pull/1659), [#1657](https://github.com/aokcuoglu/getirbakim/issues/1657)):
  - `ad_personalization` now follows marketing consent.
  - `CONSENT_VERSION` goes from 4 to 5, so every visitor answers the banner again under the new text.
  - GA4 and Ads configs drop `allow_ad_personalization_signals: false`.
  - The cookie settings and the cookie policy (`cerez-politikasi`, updated 2026-12-02) name remarketing and audience lists.
- **Required partner customer header** ([#1658](https://github.com/aokcuoglu/getirbakim/pull/1658), [#1537](https://github.com/aokcuoglu/getirbakim/issues/1537)):
  - `partner_settings.customer_ref_required` (with `_at` / `_by`), off by default.
  - When on, quote, order create and `/api/partner/v1/products` reject a request without `X-Partner-Customer-Id` (400).
  - `/yonetim/partnerler/musteriler` gets the switch card; `/yonetim/partnerler` shows a badge.
  - Contracts updated: partner-order v2.6, partner-products v1.5.
- **Bakım Robotu brand class** ([#1663](https://github.com/aokcuoglu/getirbakim/pull/1663), [#1624](https://github.com/aokcuoglu/getirbakim/issues/1624); [#1680](https://github.com/aokcuoglu/getirbakim/pull/1680), [#1662](https://github.com/aokcuoglu/getirbakim/issues/1662)):
  - A tier card notes the pick's brand class when it differs from the tier ("Marka sınıfı: Ekonomik").
  - The class resolves in this order: admin override, the product's own REPXPERT class, the new curated `brand_tiers` table (ships empty), then the brand's majority REPXPERT class.
  - The brand-level map is one grouped query (about 0.2 s on dev), cached per process for 10 minutes with stale-while-revalidate. It degrades to the product's own class if it fails.

### Fixed
- **Watermarked images in the Merchant Center feed** ([#1678](https://github.com/aokcuoglu/getirbakim/pull/1678), [#1670](https://github.com/aokcuoglu/getirbakim/issues/1670)):
  - A sha256 denylist covers the 525 manufacturer images that Google flagged for overlays; about 2,830 items use them.
  - The feed uses the next clean, large-enough image, or drops the item.
  - Run output gains `imageRule` (`replaced`, `dropped`).
- **Product structured data** ([#1688](https://github.com/aokcuoglu/getirbakim/pull/1688), [#1685](https://github.com/aokcuoglu/getirbakim/issues/1685)):
  - A product page without a usable offer (no price, no supply or unconfirmed stock) no longer prints a `Product` node; Google counted those as invalid. BreadcrumbList, Organization and WebSite stay.
  - `sku` turns whitespace into `-` (`BREMBO P23177` → `BREMBO-P23177`); `mpn` and the feed `g:id` are unchanged.
- **parts2world collect retries network/TLS failures** ([#1661](https://github.com/aokcuoglu/getirbakim/pull/1661), [#1656](https://github.com/aokcuoglu/getirbakim/issues/1656)):
  - `openRow()` reopens error rows whose stored text names a connection or certificate failure (`fetch failed`, ECONNRESET, CERT_*, SELF_SIGNED*, ERR_TLS*…), as it already did for HTTP 529.
  - HTTP statuses, redirects and timeouts stay final. Errors are stored with their `cause`.
  - The 18 rows from the 2 Dec self-signed-certificate episode are asked again on the next pass.

### Changed
- **VPS crawl DB restore** ([#1677](https://github.com/aokcuoglu/getirbakim/pull/1677), [#1648](https://github.com/aokcuoglu/getirbakim/issues/1648)):
  - New `infra/p2w-crawl/restore.sh` (`fetch` the newest full export plus later incrementals from S3, `apply` them in order). It refuses a live DB, resumes after a failure and supports a drill schema.
  - Runbook "Yedek ve geri yükleme" in `docs/product-enrichment.md`, with a twice-weekly full-export cron line.
- **p2w-crawl scripts** ([#1676](https://github.com/aokcuoglu/getirbakim/pull/1676), [#1671](https://github.com/aokcuoglu/getirbakim/issues/1671)): CI runs `shellcheck infra/p2w-crawl/*.sh`; `sync.sh replan` and `seed` refuse a production database unless `P2W_ALLOW_PRODUCTION=1`.
- **Docs** ([#1674](https://github.com/aokcuoglu/getirbakim/pull/1674), [#1652](https://github.com/aokcuoglu/getirbakim/issues/1652); [#1675](https://github.com/aokcuoglu/getirbakim/pull/1675), [#1673](https://github.com/aokcuoglu/getirbakim/issues/1673)): the production value of `ENRICHMENT_PRICE_ONLY_SHARE` (0) and the SEO launch checklist brought up to the live state.

### Removed
- **Enrichment tombstone log** ([#1654](https://github.com/aokcuoglu/getirbakim/pull/1654), [#1630](https://github.com/aokcuoglu/getirbakim/issues/1630)):
  - `db:setup` drops `product_enrichment_tombstones`, its three triggers and `product_enrichment_tombstone_log()`.
  - Each object is dropped in a short transaction with `lock_timeout` 5 s and retries. On a busy table it warns and leaves the rest to the next setup.
- **Mac-era code** ([#1653](https://github.com/aokcuoglu/getirbakim/pull/1653), [#1631](https://github.com/aokcuoglu/getirbakim/issues/1631); [#1666](https://github.com/aokcuoglu/getirbakim/pull/1666), [#1651](https://github.com/aokcuoglu/getirbakim/issues/1651)):
  - Removed `scripts/supplier-background.ts`, `scripts/cutover/` and the `--items` mode of `fitment:rebuild`.
  - `docs/aws-cutover.md` moved to `docs/archive/`.
- **Mac-era modes** ([#1669](https://github.com/aokcuoglu/getirbakim/pull/1669), [#1647](https://github.com/aokcuoglu/getirbakim/issues/1647); [#1667](https://github.com/aokcuoglu/getirbakim/pull/1667), [#1650](https://github.com/aokcuoglu/getirbakim/issues/1650); [#1668](https://github.com/aokcuoglu/getirbakim/pull/1668), [#1649](https://github.com/aokcuoglu/getirbakim/issues/1649)):
  - `sync.sh` loses `backup-pull` and the public `pull` mode.
  - `backfill-types --hold` and `release-categories` are removed (the latter bumped `imported_at` on ~150k rows).
  - The MinIO clock-skew retry in placeholder image reads is gone; the AWS SDK corrects skew itself.
- **Enrichment guide** ([#1655](https://github.com/aokcuoglu/getirbakim/pull/1655), [#1632](https://github.com/aokcuoglu/getirbakim/issues/1632)): Mac-era sections pruned for the AWS flow.

### Deploy and operations
- `db:setup` (runs in `release-aws`) makes these schema changes:
  - adds three `partner_settings` columns (brief ACCESS EXCLUSIVE on a small table);
  - creates the empty `brand_tiers` table;
  - drops the tombstone objects.
- After release, check that the tombstone objects are gone (read-only; expected `NULL, 0, 0`):
  ```sql
  select to_regclass('public.product_enrichment_tombstones'),
         (select count(*) from pg_trigger where tgname like 'product_enrichment%tombstone%'),
         (select count(*) from pg_proc where proname = 'product_enrichment_tombstone_log');
  ```
  Then do getirbakim-infra#62.
- After the first feed run, `imageRule.dropped` should be about 2,830. A value near 0 means the denylist hashes do not match production media.
- `db/parts2world-catalog.sql` changes are comments only.
- VPS (owner approval): pull the repo, add the full-export cron line and run one manual full export before 15 Dec, when the only full export (`20261201T113927Z`) expires; then do the restore drill ([#1677](https://github.com/aokcuoglu/getirbakim/pull/1677)).
- Product pages without an offer lose their `Product` rich result on purpose; recheck Search Console after the release.
- `brand_tiers` is filled by a separate, owner-approved data run ([#1682](https://github.com/aokcuoglu/getirbakim/issues/1682)).
- Consent v5 asks every visitor again, so expect a short dip in consented analytics after the release.
- Vehicle oil data and the vehicle tree did not change.

## v0.51.1 — 2026-12-02

Release of `dev` since v0.51.0 (9 pull requests). This release:
- cuts storefront transfer: compressed route-handler responses (Next 16.4.6), less initial JS, SVG brand logos and a mobile crop of the about image;
- applies the logo byte budget to database logos and stops Google ad personalization signals.

It does not deploy; AWS production is released separately through `release-aws.yml`. The only `db/*.sql` change is a comment in `db/enrichment-tombstones.sql`.

### Changed
- **Next 16.4.6 and compressed non-page responses** ([#1635](https://github.com/aokcuoglu/getirbakim/pull/1635), [#1603](https://github.com/aokcuoglu/getirbakim/issues/1603)):
  - robots.txt, sitemaps, `/api/*` JSON and `/stats/*` are now gzipped. Next 16.2 copied a route handler's `Content-Length`, which made its compression skip the body.
  - `compressedJson()` no longer pre-encodes Brotli; it returns plain JSON with `Vary: Accept-Encoding` and Next gzips it.
  - Feeds and media are sent chunked (no `Content-Length`).
- **Less initial storefront JS** ([#1638](https://github.com/aokcuoglu/getirbakim/pull/1638), [#1604](https://github.com/aokcuoglu/getirbakim/issues/1604)):
  - Home 266.4 → 220.0 KB gzip, /katalog 283.8 → 262.7 KB, /urun 285.8 → 266.3 KB.
  - The header search-mode Select and the cookie preferences panel load on demand.
  - New `harness:js` report; `globals.css` budget tightened to 247 KB. The CSS itself could not shrink without structural work (follow-up Issues).
- **SVG brand logos** ([#1637](https://github.com/aokcuoglu/getirbakim/pull/1637), [#1615](https://github.com/aokcuoglu/getirbakim/issues/1615)):
  - 73 vector-sourced logos are served as sanitized SVG: 210 → 85 KB gzipped. Raster sources and the Trodo logos stay WebP.
  - `/media/logos/*` gets a locked-down CSP with `sandbox`.
  - `logos:reencode -- svg [--apply]` converts the static registry.
- **About image on mobile** ([#1636](https://github.com/aokcuoglu/getirbakim/pull/1636), [#1627](https://github.com/aokcuoglu/getirbakim/issues/1627)): below 768 px the home about section loads a 2.5 centre crop (720/1080 px WebP) instead of the 1200 px banner.
- **Logo byte budget for database logos** ([#1633](https://github.com/aokcuoglu/getirbakim/pull/1633), [#1617](https://github.com/aokcuoglu/getirbakim/issues/1617)):
  - `budgetLogo` (fit + compact, PNG palette steps) is used by the enrichment import, the admin upload (now fitted into 240×100) and `logos:reencode -- db`, which now covers `manufacturer_logos` and `brand_logos`.
  - `/api/brand-logos/[id]` serves a stale `?v=` with the current logo and a 1 h cache instead of 404.

### Fixed
- **No Google ad personalization** ([#1625](https://github.com/aokcuoglu/getirbakim/pull/1625), [#1623](https://github.com/aokcuoglu/getirbakim/issues/1623)): `ad_personalization` is always denied and GA4/Ads configs set `allow_ad_personalization_signals: false`; conversion measurement still follows marketing consent.
- **Small vehicle logo sources are not upscaled** ([#1626](https://github.com/aokcuoglu/getirbakim/pull/1626), [#1618](https://github.com/aokcuoglu/getirbakim/issues/1618)).
- **Price anomaly refresh lock per schema** ([#1629](https://github.com/aokcuoglu/getirbakim/pull/1629), [#1608](https://github.com/aokcuoglu/getirbakim/issues/1608)): uses `schema_lock_key(11)`; production (`public`) still serializes on key 11, isolated test schemas no longer contend.

### Removed
- **`storefront:sync` bundle path** ([#1634](https://github.com/aokcuoglu/getirbakim/pull/1634), [#1628](https://github.com/aokcuoglu/getirbakim/issues/1628)): 28 Mac → AWS sync scripts, their tests and the six Mac launchd installers; 18 `package.json` scripts. Enrichment already writes to production through ECS schedules.

### Deploy and operations
- Static images and logos ship inside the app image with `release-aws`.
- After `release-aws`, with owner approval: `npm run logos:reencode -- db` (dry run), then `-- db --apply --yes-remote` against production, so existing database logos meet the 4 KB budget (#1617).

## v0.51.0 — 2026-12-02

Release of `dev` since v0.50.0 (4 pull requests). This release:
- gives the Bakım Robotu tiered product suggestions per slot and a sticky package bar;
- trims storefront home bytes on mobile and re-encodes oversized brand logos, following up the PageSpeed findings.

It does not deploy; AWS production is released separately through `release-aws.yml`. There are no `db/*.sql` changes.

### Added
- **Bakım Robotu tiers and sticky package bar** ([#1616](https://github.com/aokcuoglu/getirbakim/pull/1616), [#1610](https://github.com/aokcuoglu/getirbakim/issues/1610)):
  - Each slot shows up to three cards: **Ekonomik / Ustaların Tercihi / Premium**.
    - Cards are ranked by set cost (`price × packsNeeded`). Tier prices never decrease from Ekonomik to Premium, and a brand appears at most once.
    - The REPXPERT brand class is a guard and a preference: a Budget brand is never Premium.
    - The default selection is Ustaların Tercihi when it exists, so the initial set total can be higher than before.
    - Remaining brands are listed under "Diğer markalar".
  - A compact sticky bar with the 3'lü/4'lü/5'li pills and slot chips appears once step 1 scrolls away.
  - The hero vehicle box shows an edit (pencil) icon.
  - Picking another vehicle in place resets the selections.

### Changed
- **Home featured cards on mobile** ([#1611](https://github.com/aokcuoglu/getirbakim/pull/1611), [#1601](https://github.com/aokcuoglu/getirbakim/issues/1601)): below 768 px the cards load 360×292 crops (12 KB and 5.6 KB) through `<picture>` art direction. Desktop is unchanged.
- **Newsletter background on mobile** ([#1613](https://github.com/aokcuoglu/getirbakim/pull/1613), [#1612](https://github.com/aokcuoglu/getirbakim/issues/1612)): below 768 px the section loads a 640×270 centre crop (11 KB) instead of the 1366 px image.
- **Brand logos under a 4 KB budget** ([#1614](https://github.com/aokcuoglu/getirbakim/pull/1614), [#1602](https://github.com/aokcuoglu/getirbakim/issues/1602)):
  - `compactLogo` re-encodes static WebP logos over 4096 B, keeping their pixel size; 87 files were rewritten.
    - Vehicles: 701 → 592 KB; manufacturers: 208 → 158 KB.
    - ford: 6.1 → 3.7 KB; hyundai: 5.9 → 4.0 KB.
  - The `?v=` changes only for rewritten files.
  - New vehicle logo imports apply the same budget.

### Deploy and operations
- None. The static images and logos ship inside the app image with `release-aws`.

## v0.50.0 — 2026-12-01

Release of `dev` since v0.49.1 (3 pull requests). This release:
- asks every visitor for cookie consent again (version 4), so GA4, Google Ads conversion and the Meta Pixel can be turned on for the ad campaigns;
- acts on the SEO and PageSpeed findings for the storefront home;
- keeps spareto-own partial products out of the image-fill limit.

It does not deploy; AWS production is released separately through `release-aws.yml`. There are no `db/*.sql` changes.

### Added
- **Consent version 4** ([#1599](https://github.com/aokcuoglu/getirbakim/pull/1599), [#1598](https://github.com/aokcuoglu/getirbakim/issues/1598)):
  - `CONSENT_VERSION` 3 → 4. A version 3 cookie is refused and the banner opens again; new choices are saved as `4.<analytics>.<marketing>.<seconds>`.
  - Version 3 choices were made while no analytics or advertising service was configured: analytics was idle and marketing was saved as refused.
  - The docs record the new GA4 property (`G-YQPQX354ZJ`). On the property, enhanced measurement, Google signals and user-provided data are off, and event retention is 14 months. The Google Ads link has personalised ads off.

### Changed
- **Storefront home SEO and PageSpeed** ([#1600](https://github.com/aokcuoglu/getirbakim/pull/1600), [#1596](https://github.com/aokcuoglu/getirbakim/issues/1596)):
  - Product card images carry the product title as alt text. The picture link stays hidden from screen readers.
  - The home featured cards and the maintenance-robot banner get descriptive alts.
  - `X-Powered-By` is no longer sent.
  - The maintenance-robot banner and the About artboard go through `/_next/image` with matching `sizes`. The artboard drops from 101 KB raw to 12–74 KB.

### Fixed
- **Image fill skips spareto-own partials** ([#1594](https://github.com/aokcuoglu/getirbakim/pull/1594), [#1583](https://github.com/aokcuoglu/getirbakim/issues/1583)):
  - `enrichment-image-fill collect` excludes products whose own source is a spareto page before `--limit`. Before, they filled the limit and were then skipped.
  - `own-spareto` works with the database checkpoint: shared lock, cooldown, time limit, recorded attempts.
  - `enrichment-fallback` runs `own-spareto` before `collect`.

### Deploy and operations
- **GA4, Google Ads and Meta Pixel ids** (#1598): write `GA4_MEASUREMENT_ID`, `GOOGLE_ADS_ID`, `GOOGLE_ADS_PURCHASE_LABEL` and `META_PIXEL_ID` to the production app secret right before this release's `release-aws` run. Use getirbakim-infra `./scripts/set-app-secret.sh production <file> --dry-run` first. Writing the secret needs separate owner approval.
  - Do not write them earlier: a deploy of an older release would load GA4 for version 3 consents.
- After the release: check GA4 Realtime and the Google Ads conversion status. The Google Ads campaign stays paused until the owner turns it on.

## v0.49.1 — 2026-12-01

Patch release of `dev` since v0.49.0 (2 pull requests). It fixes how the spareto collector reads a missing photo, the last code fix before the AWS spareto schedules are enabled ([#1567](https://github.com/aokcuoglu/getirbakim/issues/1567)), and removes the Mac storage tooling.

It does not deploy; AWS production is released separately through `release-aws.yml`. There are no `db/*.sql` changes.

### Fixed
- **A missing spareto photo is not a block** ([#1591](https://github.com/aokcuoglu/getirbakim/pull/1591), [#1590](https://github.com/aokcuoglu/getirbakim/issues/1590)):
  - `SparetoClient.image()` treats a 403 from the S3 origin behind `cdn.spareto.com` (XML body / `x-amz-request-id`, no `cf-mitigated`) as no photo. A Cloudflare 403/429/503 is still `SourceBlocked`.
  - Before, one product linking a removed photo recorded a `blocked` attempt, stopped the run and started the 6 h cooldown; blocked attempts never count as tried, so the AWS schedule would have retried that product first on every run.
  - `spareto-enrichment probe` downloads the first photo the search page links instead of a fixed, since-removed photo.

### Removed
- **Mac storage tooling** ([#1589](https://github.com/aokcuoglu/getirbakim/pull/1589), [#1568](https://github.com/aokcuoglu/getirbakim/issues/1568)): the local MinIO compose, its Dockerfile, `storage:setup` and the one-off `enrichment:attempts:backfill`. Docs describe the local test database and the S3 archive of the former Mac data. No production behaviour changes.

### Deploy and operations
- After `release-aws`, the spareto probe runs from the NAT IP; the `spareto-collect` and `enrichment-fallback` schedules are enabled only after that, with separate owner approval (#1567).

## v0.49.0 — 2026-12-01

Release of `dev` since v0.48.0 (4 pull requests). This release:
- lets the spareto collector, the image fill and the fallback pass run headless as AWS operations tasks, the last code step before the Mac enrichment workers retire;
- caches the slow paths of the home rails and the enrichment pace;
- moves local development onto the AWS dev environment.

It does not deploy; AWS production is released separately through `release-aws.yml`. There are no `db/*.sql` changes.

### Added
- **Headless spareto, image fill and fallback for AWS** ([#1584](https://github.com/aokcuoglu/getirbakim/pull/1584), [#1582](https://github.com/aokcuoglu/getirbakim/issues/1582), part of [#1567](https://github.com/aokcuoglu/getirbakim/issues/1567)):
  - `ENRICHMENT_CHECKPOINT=db` builds the tried set from `enrichment_source_attempts` instead of local files and requires `ENRICHMENT_WORK_DIR`. `ENRICHMENT_KEEP_IMAGES=0` deletes staged images after the write.
  - `--max-minutes` and SIGTERM/SIGINT stop between products; `SPARETO_BLOCK_COOLDOWN_HOURS` skips a run after a recent block; `spareto-enrichment probe` exits 0 ok, 3 blocked, 2 other.
  - image-fill takes a run lock; `enrichment-fallback` honours `ENRICHMENT_FALLBACK_MAX_MINUTES` and forwards signals to the running step.
  - The Mac file mode is unchanged.
- **Local development against the AWS dev environment** ([#1571](https://github.com/aokcuoglu/getirbakim/pull/1571), [#1566](https://github.com/aokcuoglu/getirbakim/issues/1566)): `npm run db:tunnel:dev` opens a self-healing tunnel to the dev RDS; `--write-env` writes the dev settings. Guide: `docs/aws-dev-environment.md`.

### Changed
- **Faster slow paths** ([#1585](https://github.com/aokcuoglu/getirbakim/pull/1585), [#1581](https://github.com/aokcuoglu/getirbakim/issues/1581)):
  - A home rail pick that hits the statement timeout settles to an empty rail for 2 minutes instead of making every visitor wait about 33 s (`staleCache` `fallbackOnError`).
  - The enrichment pace uses `staleCache(60 s)` with one refresh in flight; the unused `linked_products` subquery (up to 81 s in production) is removed.

### Fixed
- `db:tunnel:dev -- --write-env` writes to `.env.development.local` by default, so the local factory `.env.local` and its launchd jobs keep the local database ([#1580](https://github.com/aokcuoglu/getirbakim/pull/1580), [#1579](https://github.com/aokcuoglu/getirbakim/issues/1579)).

### Deploy and operations
- No schema change.
- After `release-aws`, the spareto, image-fill and fallback ECS schedules are a getirbakim-infra step; follow `docs/product-enrichment.md` ("spareto ve yedek geçiş AWS'te (#1567)"). Recommended ECS `stopTimeout` ≥ 120 s.

## v0.48.0 — 2026-12-01

Release of `dev` since v0.47.0 (1 pull request). This release moves the VPS parts2world catalog crawl into AWS production through S3 (export on the VPS, import as an ECS operations task).

It does not deploy; AWS production is released separately through `release-aws.yml`. It includes v0.46.0, so the production release runs in a quiet hour (v0.46.0's `commerce_orders` ADD COLUMN).

### Added
- **VPS → S3 → AWS transfer of the parts2world crawl** (`npm run enrichment:parts2world-transfer`, [#1575](https://github.com/aokcuoglu/getirbakim/pull/1575), [#1569](https://github.com/aokcuoglu/getirbakim/issues/1569)):
  - `export [--full] [--since-hours 72]` writes gzip NDJSON files and a `manifest.json` (written last) under `s3://<INBOUND_BUCKET>/p2w-crawl/exports/<id>/`. On the VPS it runs as the `exporter` compose service (profile `export`, crawler image) behind `flock` + `timeout 2h`.
  - `import [--export <id>]` merges the newest (or named) export in one transaction under an advisory lock, with `sync.sh pull` semantics, and records it in the new `parts2world.crawl_imports` table. A gap since the last import exits 2 and asks for a full export.
  - The manifest, file keys, columns and row counts are validated before writing; S3 calls time out after 10 minutes.

### Deploy and operations
- `release-aws` applies the new `parts2world.crawl_imports` table (`CREATE TABLE IF NOT EXISTS`).
- The VPS exporter (env keys, crawler image rebuild, cron line) and the first `export --full` + ECS import are separate operations steps; follow `docs/product-enrichment.md` ("VPS → AWS aktarımı (#1569)"). Uploader identity, lifecycle expiry and prefix scoping are getirbakim-infra#48.

## v0.47.0 — 2026-12-01

Release of `dev` since v0.46.0 (3 pull requests). This release:
- lets the parts2world detail collection run headless as an AWS operations task (DB checkpoint, run budget, block cooldown, egress probe);
- removes the dead VPS deploy, edge and squid pieces from the repo;
- brings the Merchant Center docs up to date.

It does not deploy; AWS production is released separately through `release-aws.yml`. It includes v0.46.0, so the production release runs in a quiet hour (v0.46.0's `commerce_orders` ADD COLUMN).

### Added
- **Headless parts2world detail collection for AWS** (`scripts/parts2world-enrichment.ts`, [#1570](https://github.com/aokcuoglu/getirbakim/pull/1570), [#1567](https://github.com/aokcuoglu/getirbakim/issues/1567)):
  - `PARTS2WORLD_CHECKPOINT=db` keeps the per-item checkpoint in the new `parts2world_collect_state` table (key `supplier_item_id, lane`) instead of a local file. In db mode a failed import leaves the item open. The default stays `file`.
  - `PARTS2WORLD_WORK_DIR` sets the work directory. `PARTS2WORLD_KEEP_IMAGES=0` deletes downloaded images after upload.
  - `--max-minutes N` and SIGTERM end the run as `stopped` (exit 0). `PARTS2WORLD_BLOCK_COOLDOWN_HOURS` skips a run after a recent block.
  - New `probe` command: one request, no DB; exit 0 ok, 3 blocked, 2 other.
- **`match-catalog --enqueue`** enqueues the matched products' sources, and `--enqueue --dry-run` previews the counts (`wouldEnqueue`) without writing ([#1570](https://github.com/aokcuoglu/getirbakim/pull/1570)).

### Maintenance
- **Removed dead VPS pieces:** deploy workflows, `deploy/` systemd and compose files, `production-task.sh`, `infra/squid`, `infra/edge` ([#1563](https://github.com/aokcuoglu/getirbakim/pull/1563), [#1561](https://github.com/aokcuoglu/getirbakim/issues/1561)).
- **Docs:** Merchant Center docs match the live shipping and return settings ([#1564](https://github.com/aokcuoglu/getirbakim/pull/1564), [#1562](https://github.com/aokcuoglu/getirbakim/issues/1562)). The AWS run guide for the parts2world collection is in `docs/product-enrichment.md` ("AWS'te çalıştırma (#1567)").

### Deploy and operations
- `release-aws` applies the new `parts2world_collect_state` table (`CREATE TABLE IF NOT EXISTS`, no lock on existing tables).
- The production detail collection is not scheduled by this release. Seeding, `match-catalog --enqueue` and the schedules (getirbakim-infra#48) are separate operations steps; follow `docs/product-enrichment.md`. The 2026-12-01 egress probe from the production NAT returned 200.

## v0.46.0 — 2026-12-01

Release of `dev` since v0.45.1 (13 pull requests). This release:
- prices partner API traffic per partner customer (`X-Partner-Customer-Id`), exposes the reference in order contract 2.5 and the monthly statement, and adds an admin screen to manage customer rates;
- makes the parts2world catalog crawl consumables-first, with a retry sweep for failed consumable groups and a second VPS crawl lane;
- adds a nightly backup of the VPS crawl database.

It does not deploy; AWS production is released separately through `release-aws.yml`.

### Added
- **Per-customer partner pricing** (`/api/partner/v1/products`, `/order-quotes`, `/orders`):
  - Optional `X-Partner-Customer-Id` header (opaque ref, `^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$`). Values that are only 10-12 digits once separators are removed (phone, TCKN, VKN shapes) get 400 `VALIDATION_ERROR`.
  - Precedence: customer rate, then the partner panel rate, then env, then none. The 90 % cost floor is unchanged.
  - An unseen ref is auto-registered in `partner_customers` with a NULL rate (partner default); soft cap of 5000 per partner.
  - The quote token binds the customer (`QUOTE_CHANGED` on mismatch); the rate is read inside the order transaction (`PRICE_CHANGED` on change). The order stores `partner_customer_ref`.
  - Partner products contract v1.4 and order contract v2.4 ([#1538](https://github.com/aokcuoglu/getirbakim/pull/1538), [#1207](https://github.com/aokcuoglu/getirbakim/issues/1207)).
- **Customer ref in order contract 2.5 and the statement:** the Order object, the create/replay/delete answers and the `partner.order.updated` webhook carry an optional `customerRef`, omitted (never `null`) for orders without a ref. The monthly statement CSV gets a trailing `Müşteri` column and a `Müşteri Bazında Toplamlar` section ([#1553](https://github.com/aokcuoglu/getirbakim/pull/1553), [#1536](https://github.com/aokcuoglu/getirbakim/issues/1536)).
- **Admin partner customers page** (`/yonetim/partnerler/musteriler?partner=<code>`): per-partner customer table with effective rate and source badge, sort/filter/search, an edit dialog (`savePartnerCustomer`, stale-edit guard, audit row, cache bump), rate-change history, and a "Müşteriler (N)" link on `/yonetim/partnerler` ([#1551](https://github.com/aokcuoglu/getirbakim/pull/1551), [#1535](https://github.com/aokcuoglu/getirbakim/issues/1535)).
- **Consumables-first parts2world crawl:** the 20 consumable groups of a vehicle are crawled first, and the collect queue orders consumable articles first. New columns `vehicle_crawl.consumable_count` / `consumables_done_at` and `parts2world_job_articles.consumable` ([#1540](https://github.com/aokcuoglu/getirbakim/pull/1540), [#1539](https://github.com/aokcuoglu/getirbakim/issues/1539)).
- **Consumable retry sweep:** failed consumable groups are retried (at most 2 attempts per vehicle, 6 h apart) before the full pass; new columns `consumable_retries` / `consumables_retried_at` on `vehicle_crawl` ([#1554](https://github.com/aokcuoglu/getirbakim/pull/1554), [#1541](https://github.com/aokcuoglu/getirbakim/issues/1541)).
- **Second VPS crawl lane** `vps2` (`crawl --lane vps2`), bound to the VPS's second IPv4 via `P2W_LOCAL_ADDRESS` ([#1548](https://github.com/aokcuoglu/getirbakim/pull/1548), [#1547](https://github.com/aokcuoglu/getirbakim/issues/1547)).

### Changed
- **Admin copy:** the partner discount note now reads the real cache TTL ("teklifler ve siparişler hemen, ürün fiyatları en geç 5 saniye içinde") ([#1551](https://github.com/aokcuoglu/getirbakim/pull/1551)).
- **`sync.sh pull`** copies `vehicle_crawl` and `crawl_runs` with explicit column lists instead of by position ([#1552](https://github.com/aokcuoglu/getirbakim/pull/1552), [#1542](https://github.com/aokcuoglu/getirbakim/issues/1542)).

### Performance
- **`rebuildJobArticles`** sets the consumable flag outside the TRUNCATE transaction, so the lock window covers only TRUNCATE + INSERT ([#1550](https://github.com/aokcuoglu/getirbakim/pull/1550), [#1543](https://github.com/aokcuoglu/getirbakim/issues/1543)).

### Fixed
- **Test isolation:** the `priceOnlyShare` test no longer depends on `ENRICHMENT_PRICE_ONLY_SHARE` from `.env.local` ([#1549](https://github.com/aokcuoglu/getirbakim/pull/1549), [#1544](https://github.com/aokcuoglu/getirbakim/issues/1544)).
- **parts2world crawl:** a dropped crawl DB connection (Mac asleep, SSH tunnel gone) no longer crashes the lane with an unhandled `error` event; the run records its outcome and exits 2. `backup-pull` retries ssh reachability after a wake before giving up ([#1558](https://github.com/aokcuoglu/getirbakim/pull/1558), [#1556](https://github.com/aokcuoglu/getirbakim/issues/1556)).

### Maintenance
- **Nightly backup of the VPS crawl database** (`infra/p2w-crawl/backup.sh`, 7 dumps kept) and `enrichment:parts2world-vps -- backup-pull` on the Mac ([#1546](https://github.com/aokcuoglu/getirbakim/pull/1546), [#1545](https://github.com/aokcuoglu/getirbakim/issues/1545)).
- **Docs:** the Merchant Center / Meta feed is marked live and scheduled (4x/day) ([#1534](https://github.com/aokcuoglu/getirbakim/pull/1534), [#633](https://github.com/aokcuoglu/getirbakim/issues/633)).

### Deploy and operations
- **AWS (`db:setup` in `release-aws`):** creates `partner_customers` and `partner_customer_discount_changes`, adds `commerce_orders.partner_customer_ref` with a partial index, and adds the `consumable` column on `parts2world_job_articles` and the new crawl columns on `vehicle_crawl` (empty tables, metadata-only). There is no backfill and no new environment variable.
- **Lock warning:** the first apply of `ALTER TABLE commerce_orders ADD COLUMN partner_customer_ref` takes ACCESS EXCLUSIVE on `commerce_orders` until setup commits, so `release-aws` runs at a quiet hour (planned ~23:30 TRT).
- **Vehicle tree and oil data:** unchanged since v0.45.1 (no vehicle import needed).
- **VPS (not AWS), manual:**
  1. `git -C /opt/p2w-crawl/repo pull --ff-only`.
  2. Apply the schema first: `docker exec -i p2w-crawl-postgres-1 psql -U p2w -d p2w < /opt/p2w-crawl/repo/db/parts2world-catalog.sql`. Until then a manual `sync.sh pull` fails, because it names the new columns.
  3. Make sure `/opt/p2w-crawl/.env` does not pin `P2W_PHASE=A`; for the second lane set `P2W_IP2=<ip2>` and install `p2w-second-ip.service` (docs/product-enrichment.md, "İkinci IP hattı").
  4. Rebuild and restart both lanes together: `$C build crawler && $C up -d crawler && $C --profile ip2 up -d crawler-ip2`.
  5. Add the `backup.sh` cron line (03:30 Europe/Berlin) on the VPS.
- **Mac, manual:** apply `db/parts2world-catalog.sql` and `db/enrichment-worker.sql` locally before the next `pull`/`replan`, then run `match-catalog`; install the `backup-pull` launchd agent. Verify with `npm run enrichment:parts2world-vps -- status`.
- **BakımX prerequisite:** BakımX must accept the optional `customerRef` in its strict `procurementOrderSchema` before it starts sending `X-Partner-Customer-Id` (aokcuoglu/bakimx#1205).

## v0.45.1 — 2026-11-30

Patch release of `dev` since v0.45.0 (1 pull request). It makes the vehicle fitment rebuild safe to run on the AWS operations task, so existing products can be re-matched to the vehicle tree imported with v0.45.0.

It does not deploy; AWS production is released separately through `release-aws.yml`.

### Changed
- **Bounded, changed-only fitment rebuild** (`scripts/rebuild-product-fitments.ts`, `src/modules/store/fitment-rebuild.ts`):
  - Products are processed in keyset batches of at most 500 rows and 4 MB of stored payload, each batch in its own transaction.
  - `lockFitmentSync` is held per batch only, so the 04:30 inbound `--items` step waits at most one batch.
  - Only products whose computed matches differ are rewritten. Unchanged products get no statement, no trigger fire and no queue row.
  - `--dry-run` runs read-only without the lock and reports how many products would change. `--after=<uuid>` resumes a failed run.
  - Invalid payloads are skipped and counted (exit code 1). A product whose enrichment vanishes mid-batch is skipped as `vanished`. The run aborts if the vehicle catalog changes mid-run.
  - Measured locally on the full DB as a dry run: peak RSS ~494 MB, 125 s, 248,655 products scanned.
- **Flagless vehicle import** (`scripts/import-vehicles.ts`) commits the tree in a short transaction, then runs the bounded rebuild. Tree and fitments are no longer written atomically ([#1530](https://github.com/aokcuoglu/getirbakim/pull/1530), [#1523](https://github.com/aokcuoglu/getirbakim/issues/1523)).

### Deploy and operations
- No schema change and no new environment variables.
- **AWS fitment rebuild, manual and owner-approved:** after `release-aws`, run `scripts/rebuild-product-fitments.ts --dry-run` as an ECS operations task, read `changed`, then run the same command without `--dry-run` after a separate approval. Avoid 04:30–06:30 TRT. See `docs/vehicle-catalog.md` "AWS'ye aktarım", step 5.

## v0.45.0 — 2026-11-30

Release of `dev` since v0.44.0 (13 pull requests). This release:
- syncs the vehicle tree with parts2world (6 brands, 207 models and 1,047 types added locally) and answers moved vehicle model addresses with permanent redirects;
- adds a guarded, dry-run-first vehicle tree import for AWS;
- adds a local-only parts2world catalog clone (crawler, categories, matching into the collect queue) that runs on the VPS;
- reworks the admin enrichment Kaynaklar tab: data origin per source, and a paginated, sortable, searchable per-brand table.

It does not deploy; AWS production is released separately through `release-aws.yml`.

### Added
- **Vehicle model redirects:** when an old model address no longer resolves, `/yedek-parca/<make>/<model>` and `/kategori/<cat>/<make>/<model>` answer a permanent 308 to the model's new slug. A model that split into several redirects to the make page instead. Unknown slugs still get 404.
  - The 39 moves live in `data/vehicle-model-redirects.json` and are compiled into the app.
  - `vehicles:parts2world --allow-slug-loss` maintains the file ([#1520](https://github.com/aokcuoglu/getirbakim/pull/1520), [#1519](https://github.com/aokcuoglu/getirbakim/issues/1519)).
- **parts2world vehicle tree sync** (`npm run vehicles:parts2world -- [--dry-run] [--lane direct|proxy] [--refetch] [--allow-slug-loss]`):
  - It diffs and merges the tree into the CSVs: a null at the source never overwrites our data, nothing is deleted, and conflicting date ranges keep our dates.
  - A slug guard refuses runs that would lose model addresses.
  - Uncached paths are fetched live under the lane's crawl lock, and the cache is resumable ([#1510](https://github.com/aokcuoglu/getirbakim/pull/1510), [#1513](https://github.com/aokcuoglu/getirbakim/pull/1513), [#1508](https://github.com/aokcuoglu/getirbakim/issues/1508)).
- **parts2world catalog clone** (local data only): schema `parts2world` (`db/parts2world-catalog.sql`) holds a light copy of the TecDoc catalog, walked vehicle type → leaf group → article list, with one row per `articleId`.
  - The crawler covers the 30 popular brands first, all years.
  - The tables store every category of an article and each vehicle type's categories.
  - `match-catalog` feeds part number and OE matches into the existing collect queue ([#1511](https://github.com/aokcuoglu/getirbakim/pull/1511), [#1516](https://github.com/aokcuoglu/getirbakim/pull/1516), [#1518](https://github.com/aokcuoglu/getirbakim/pull/1518), [#1507](https://github.com/aokcuoglu/getirbakim/issues/1507)).
  - The crawl runs on the VPS (`infra/p2w-crawl`) with its own crawl-only Postgres, a supervisor script and a new `vps` lane ([#1522](https://github.com/aokcuoglu/getirbakim/pull/1522), [#1521](https://github.com/aokcuoglu/getirbakim/issues/1521)).
- **Admin enrichment sources tab** (`/yonetim/urun-verileri?tab=sources`):
  - **Verinin kaynağı:** master-product counts per source (parts2world, spareto, Trodo, otoparcasan, admin upload), with the counts that got images, OEM numbers, specifications and vehicles.
  - **Markalara göre zenginleştirme:** totals and the enriched ratio per brand. Both tables sit behind `staleCache` ([#1502](https://github.com/aokcuoglu/getirbakim/pull/1502), [#1498](https://github.com/aokcuoglu/getirbakim/issues/1498)).

### Changed
- **Vehicle tree data:** `data/vehicle_brands.csv`, `vehicle_models.csv` and `vehicle_types.csv` are regenerated from the parts2world sync (1,622 types and 299 models updated) ([#1520](https://github.com/aokcuoglu/getirbakim/pull/1520)).
- **Vehicle import** (`scripts/import-vehicles.ts`):
  - `--dry-run` runs in a READ ONLY transaction. It prints the per-table delta, lost or changed model slugs with their redirect coverage, and how many enrichments a fitment reconcile would touch.
  - `--tree-only` upserts the tree under the lock without the fitment reconcile. A delta mismatch rolls back, and a stats refresh failing after commit is only a warning.
  - The AWS path is documented in `docs/vehicle-catalog.md` "AWS'ye aktarım (#1509)" ([#1526](https://github.com/aokcuoglu/getirbakim/pull/1526), [#1509](https://github.com/aokcuoglu/getirbakim/issues/1509)).
- **Per-brand enrichment table:**
  - 25 brands per page, with a search across all brands that folds case and Turkish characters.
  - Sorting from the headers, an empty state, and a range text.
  - The filtering runs on the cached array, and the SQL is unchanged ([#1525](https://github.com/aokcuoglu/getirbakim/pull/1525), [#1505](https://github.com/aokcuoglu/getirbakim/issues/1505)).
- **Sources tab cleanup:**
  - The duplicate "Toplam ürün" column is removed from "Veri kaynakları".
  - "Toplanan veri" comes first on narrow screens ([#1506](https://github.com/aokcuoglu/getirbakim/pull/1506), [#1504](https://github.com/aokcuoglu/getirbakim/issues/1504)).

### Fixed
- **Catalog crawl pacing:** beside a collect worker on the same IP, the crawl's interval now really doubles (it was about 1.4×) ([#1514](https://github.com/aokcuoglu/getirbakim/pull/1514), [#1512](https://github.com/aokcuoglu/getirbakim/issues/1512)).

### Deploy and operations
- **Schema:**
  - `db/parts2world-catalog.sql` is new. On AWS it creates empty `parts2world` tables, or skips with a NOTICE when the role cannot create a schema.
  - There are no other `db:setup` changes, and the vehicle oil specs are unchanged.
- **Vehicle tree (manual, owner-approved):** `release-aws` does not import the vehicle tree. The redirects ship with the app and only act once a model address stops resolving, so shipping them before the tree is harmless. After the release, run the operations task from `docs/vehicle-catalog.md` "AWS'ye aktarım (#1509)" on the released image:
  1. `--dry-run`
  2. owner approval
  3. `--tree-only`
  - Each production write needs separate owner approval ([#1524](https://github.com/aokcuoglu/getirbakim/issues/1524)).
  - The full fitment reconcile is not run on AWS, pending #1523.
- **No new environment variables.**

## v0.44.0 — 2026-11-29

Release of `dev` since v0.43.1 (10 pull requests). This release:
- bounds cold listing, search and price-order database work per process so that a crawler burst sheds load instead of exhausting the pool;
- answers saturated listing requests from cookie-less clients with 503 + `Retry-After` from the proxy instead of a 500 render;
- keeps the edge-cached home page rendering (200, sections hidden) when its database reads fail;
- keeps crawlers off RSC payload URLs;
- stops the Trodo and otoparcasan enrichment sources and guards parts2world retry passes.

It does not deploy; AWS production is released separately through `release-aws.yml`.

### Added
- **Proxy admission for saturated listing pages:**
  - **When it applies:** cookie-less GET/HEAD documents on `/kategori/*`, `/yedek-parca/*`, `/marka/*` and `/katalog` with a query get **503** when their gate lane has `running + queued >= limit + 50% of the queue cap` (`STOREFRONT_ADMISSION_QUEUE_PERCENT`). Price-sorted and sorted/paged search URLs also check the heavy lane.
  - **The response:**
    - `Retry-After` is the gate wait clamped to 5–30 s, 10 s by default.
    - `Cache-Control: no-store`, and no cookie is set.
    - The body is a small Turkish page, "Site şu anda çok yoğun", which reloads itself.
  - **Never refused:**
    - any request with a personal cookie (session, vehicle, garage, cart, consent);
    - `/`, products, bare `/katalog`, cart, checkout, account, sign-in, `/yonetim` and `/api`;
    - client-side navigation.
  - **Warm URLs:** URLs rendered successfully in the last 10 minutes in the same process are always admitted. The key is the path plus the listing parameters only, and the proxy signs it with a per-process token. In a local burst, 0% of warm requests were refused (20% without the warm set).
  - **Switch and log:** `STOREFRONT_ADMISSION=off` turns admission off (on by default). The `Memory:` line ends with `adm=<listing>/<heavy>` ([#1497](https://github.com/aokcuoglu/getirbakim/pull/1497), [#1485](https://github.com/aokcuoglu/getirbakim/issues/1485)).
- **Client-abort counter:** the proxy counts the document requests it matches and how many of them were aborted before their response finished. The `Memory:` line ends with `abt=<aborted>/<watched>`, cumulative since process start.
  - Nothing is cancelled. It measures whether viewer disconnects at CloudFront (`ClientCommError`) and the ALB (460) reach the task, before renders are made abortable ([#1499](https://github.com/aokcuoglu/getirbakim/pull/1499), [#1486](https://github.com/aokcuoglu/getirbakim/issues/1486)).

### Changed
- **Foreground gate for cold listing work:**
  - **The problem:** on 2026-11-28 a scraper started 1,145 cold `/kategori/<cat>/<make>` renders in one minute. 91% were aborted by the client, but each still ran its listing queries: 912 pool connect timeouts, 63 ALB 5xx, one task replaced.
  - **Listing lane:** the heavy listing statements share 6 slots per process (`STALE_CACHE_FOREGROUND_LOADS`), with a queue of 24 (`STALE_CACHE_FOREGROUND_QUEUE`) and a 10 s wait (`STALE_CACHE_FOREGROUND_WAIT_MS`). They wait one at a time; a request that does not get a slot is shed instead of queueing on the pool.
  - **What a shed request gets:** the previous or stored value when there is one, otherwise the existing error page. A shed never sets a back-off or a failure cache.
  - **Background refreshes** keep their own cap from v0.43.1.
  - **Log:** the `Memory:` line adds `fg=<running>/<queued>/<shed>` ([#1483](https://github.com/aokcuoglu/getirbakim/pull/1483), [#1479](https://github.com/aokcuoglu/getirbakim/issues/1479)).
- **Heavy lane:** search orders, first-page price orders and the stored price-order build (30 s, 64 MB sorts) get a separate 3-slot lane (`STALE_CACHE_FOREGROUND_HEAVY_LOADS`). Fast listing reads no longer wait behind them.
  - The home product rails are gated in the listing lane. A shed rail hides instead of failing `/`.
  - **Log:** the `Memory:` line adds `fgh=<running>/<queued>/<shed>` ([#1489](https://github.com/aokcuoglu/getirbakim/pull/1489), [#1481](https://github.com/aokcuoglu/getirbakim/issues/1481)).
- **robots.txt:** every group disallows `/*?_rsc=` and `/*&_rsc=`. On 26–27 Nov, about 85% of OAI-SearchBot's requests went to RSC payloads ([#1480](https://github.com/aokcuoglu/getirbakim/pull/1480), [#1478](https://github.com/aokcuoglu/getirbakim/issues/1478)).
- **Enrichment sources:** Trodo and otoparcasan collection are stopped, by owner decision after repeated HTTP 403 blocks. Their past data stays.
  - The hourly fallback and image fill use spareto only.
  - The admin sources table lists only collecting sources and labels the stopped ones "Durduruldu · yalnız geçmiş veriler" ([#1491](https://github.com/aokcuoglu/getirbakim/pull/1491), [#1493](https://github.com/aokcuoglu/getirbakim/pull/1493), [#1495](https://github.com/aokcuoglu/getirbakim/pull/1495)).

### Fixed
- **Home page failing into an edge-cached 500:** the anonymous `/` is cached at CloudFront for 60 s, and a 500 kept that header.
  - **Last-good values:** store categories (60 s) and vehicle brands (10 min) are now served from an in-process last-good cache.
  - **Section degradation:** every home section hides when its read fails, so `/` renders 200.
  - **Header and footer:** the category navigation degrades the same way on every storefront page.
  - **Verified:** a production build with the database cut, warm and cold ([#1496](https://github.com/aokcuoglu/getirbakim/pull/1496), [#1487](https://github.com/aokcuoglu/getirbakim/issues/1487)).
- **parts2world retry passes:** a site-wide outage no longer closes reopened articles for good.
  - Every HTTP 529 and every failure counts toward one streak. Rows that get a second 529 are held until a real answer or a healthy canary article confirms the site works.
  - The sources tab shows "Kuyruk boş" for an empty queue ([#1488](https://github.com/aokcuoglu/getirbakim/pull/1488), [#1484](https://github.com/aokcuoglu/getirbakim/issues/1484); local enrichment workers, no production effect).

### Deploy and operations
- **No migration or operations step:** there is no `db:setup` change, and the vehicle oil specs are unchanged.
- **New optional variables:** `STALE_CACHE_FOREGROUND_LOADS` (6), `STALE_CACHE_FOREGROUND_QUEUE` (4 × limit), `STALE_CACHE_FOREGROUND_WAIT_MS` (10000), `STALE_CACHE_FOREGROUND_HEAVY_LOADS` (3), `STOREFRONT_ADMISSION` (on), `STOREFRONT_ADMISSION_QUEUE_PERCENT` (50). The defaults apply when they are unset.
- **Connections:** gated statements use at most 4 background + 6 listing + 3 heavy = 13 of the 15 pool connections per task.
- **Rollback:**
  - `STOREFRONT_ADMISSION=off` turns off proxy admission.
  - `STALE_CACHE_FOREGROUND_HEAVY_LOADS=0` makes the heavy lane unlimited.
  - `STALE_CACHE_FOREGROUND_LOADS=0` turns off the foreground gate.
- **After release:**
  - Watch `fg=`, `fgh=` and `adm=` on the `Memory:` lines. Shed should stay 0 outside bursts.
  - Compare `abt=` with CloudFront `ClientCommError` and ALB 460 counts during the next weekday burst (#1486).
  - Request one refused URL through CloudFront and confirm the 503 is not served from cache (`x-cache`, `Age`).
  - No CloudFront change: a short error caching TTL cannot shorten an `s-maxage`'d 5xx and would remove serve-stale. The ≤60 s bound for an unexpected render 500 on `/` is accepted (#1487).

## v0.43.1 — 2026-11-28

Patch release of `dev` since v0.43.0 (3 pull requests). This release:
- keeps the daily ~08:00Z crawler burst from exhausting the database pool and getting a task replaced;
- stops an uncompressed home page from being cached at the edge;
- closes parts2world articles that keep answering HTTP 529.

It does not deploy; AWS production is released separately through `release-aws.yml`.

### Fixed
- **Database pool exhausted by crawl bursts:**
  - **The problem:** every day at about 08:00Z, a crawler on residential-proxy IPs requests 2.8–5.4k pages a minute from an old URL list.
    - Each cache refresh it started held a connection from the pool of 15, so requests waited 10 s for a connection and `/api/health` failed. ECS then replaced a task in the middle of the burst.
    - On 2026-11-28 there were 789 `timeout exceeded when trying to connect` lines, all between 08:00Z and 08:30Z.
  - **Background loads:** cache refreshes that no caller waits for run at most `STALE_CACHE_BACKGROUND_LOADS` at a time per process (default 4, `0` turns the limit off).
    - They wait in a FIFO queue capped by `STALE_CACHE_BACKGROUND_QUEUE` (default 100, `0` for unbounded). A load that waits longer than 60 s is dropped.
    - A dropped refresh keeps serving the stored value, and the next read tries the refresh again.
    - When a caller has to wait for a queued load, that load moves to the front of the queue.
  - **Health check:** `/api/health` has its own single-connection pool (1.5 s connect, 2 s query), so it answers within 2 s while the main pool is full.
  - **Log:** the `Memory:` line ends with `pool=<open>/<idle>/<waiting> bg=<running>/<queued>/<dropped>`.
  - **Measured:** a local replay of the burst on 1,601 legacy URLs gave 53 connect timeouts and 42 failed pages without the limit, and 0 and 0 with it ([#1474](https://github.com/aokcuoglu/getirbakim/pull/1474), [#1471](https://github.com/aokcuoglu/getirbakim/issues/1471)).
- **Uncompressed home page at the edge:** the cookie-less home page is cached at CloudFront for 60 s.
  - **The problem:** when a client without gzip in `Accept-Encoding` refilled that cache, CloudFront kept the raw copy and served it to every browser: 221 KB instead of 40 KB, for up to a minute. 7 of the 46 cookie-less `/` hits in the 26–27 Nov logs went out raw.
  - **The fix:** a client that does not accept gzip now gets the private render, which is never stored at the edge ([#1473](https://github.com/aokcuoglu/getirbakim/pull/1473), [#1472](https://github.com/aokcuoglu/getirbakim/issues/1472)).
- **parts2world articles that answer HTTP 529** (local enrichment workers; no production effect):
  - A 529 no longer triggers a 30 s retry within the request.
  - The second 529 for an article records it as `not_found`, so it is not asked again. spareto and otoparcasan still take these items.
  - A worker skips rows the other worker already tried during the same run.
  - 25 first-time 529s in a row stop the run, the same way a block does ([#1470](https://github.com/aokcuoglu/getirbakim/pull/1470), [#1469](https://github.com/aokcuoglu/getirbakim/issues/1469)).

### Deploy and operations
- **No migration or operations step:** no `db:setup` change, and the vehicle oil specs are unchanged.
- **Connections:** each app task holds one more database connection, so at most 17: the main pool of 15, the cancel connection and the health connection.
- **Rollback:**
  - `STALE_CACHE_BACKGROUND_LOADS=0` restores unlimited background loads.
  - The separate health connection has no switch; the previous task definition rolls it back.
- **After release:**
  - **First ~08:00Z burst:** there should be no `timeout exceeded when trying to connect` lines, no ECS "unhealthy" task replacement and no ALB 5xx. `bg=` should show at most 4 running, and `pool=` should show 0 waiting once the burst ends.
  - **Home page compression:** `curl -H 'Accept-Encoding: br' https://getirbakim.com/` should come back as a `Miss` every time, and browser hits should carry `content-encoding: gzip`.
- **WAF rule:** the rule that matches the crawler's bare `https://getirbakim.com` Referer is a separate infra stack deploy (getirbakim-infra #40/#41, `PRODUCTION_WAF_BARE_REFERER_MODE`, count mode by default).
- **Infra settings come from repo variables:** `release-aws` builds the infra config from the GitHub repo variables, which carry the IndexNow switch (`PRODUCTION_INDEXNOW_ENABLED`) and the WAF Referer rule mode (`PRODUCTION_WAF_BARE_REFERER_MODE`). Both were set on 2026-11-28, so this release's App deploy keeps their production state.

## v0.43.0 — 2026-11-28

Release of `dev` since v0.42.1 (19 pull requests). This release brings:
- no-fee installments in the storefront and the contract texts;
- the fix for app tasks hitting the V8 heap cap every 1–4 h;
- the app image on Node 24 with capped malloc arenas;
- faster deep, stock-filtered and search listings.

It does not deploy; AWS production is released separately through `release-aws.yml`.

### Added
- **Installments without a fee ("vade farksız"):**
  - An installment option with no fee reads "vade farksız" on the product page, in checkout, on the order page, in the admin order list and in the agreement. No "Vade farkı ₺0,00" row is shown.
  - The admin rate input accepts exactly 0 (vade farksız) or a rate at or above the single-payment rate. A warning appears while an offered installment still carries a fee.
  - No installment-count mismatch note is raised when both the chosen and the paid count are fee-free.
  - The admin order shows the installment count TAMI reports.
  - The distance-sale contract (§5) and the pre-sale information form (§4) gain "Taksit." and "İade." paragraphs. Agreement template v5 and legal version `2026-11-27.…` apply; new orders record the new version.
  - TAMI's hosted page offers 2 and 3 installments, and the merchant pays the commission ([#1463](https://github.com/aokcuoglu/getirbakim/pull/1463), [#1462](https://github.com/aokcuoglu/getirbakim/issues/1462); supersedes #871 and #893).

### Fixed
- **App tasks hitting the V8 heap cap:**
  - The cause: on Node 22, every cached Promise (`staleCache`, `ttlCache`, `sharedLoads`) kept the AsyncLocalStorage context of the request that created it alive, including React's per-request `cache()` results. Settled cache entries now hold plain values.
  - Weights are approximate bytes with a cap per cache, under a process-wide LRU budget `STALE_CACHE_MAX_MB` (default 256, `0` off).
  - In a local crawl with Node 22 behaviour, `heapUsed` went from 694–886 MB to 170–285 MB per round, at the same hit rate of about 70–75 %.
  - Every in-process cache is named. The `Memory:` line now ends `caches=<entries>/<MB>MB hit=…% evicted=… top=<name>:<entries>:<MB>MB,… topEntries=…`, so prod logs show which cache grows ([#1465](https://github.com/aokcuoglu/getirbakim/pull/1465), [#1461](https://github.com/aokcuoglu/getirbakim/issues/1461)).
- **Admin image preview:** the product page previews the automatic image of an unlisted supplier row ([#1445](https://github.com/aokcuoglu/getirbakim/pull/1445), [#1442](https://github.com/aokcuoglu/getirbakim/issues/1442)).

### Changed
- **Node 24 app image:**
  - Both image stages run `node:24-bookworm-slim`, whose AsyncLocalStorage is AsyncContextFrame-based. The app stage sets `MALLOC_ARENA_MAX=2`. CI tests on Node 24.
  - Docker crawl, 2 GB / 1 vCPU: heap about 35 % lower than on Node 22, and native memory about 400 → 220 MB with the arena cap ([#1464](https://github.com/aokcuoglu/getirbakim/pull/1464), [#1278](https://github.com/aokcuoglu/getirbakim/issues/1278)).
- **Deep and stock-filtered listings:**
  - Price orders of large and stock-filtered listings are stored (`storefront_listing_price_orders.filtered`). A filtered deep page races the stored order for 250 ms before reading live. `LISTING_PRICE_ORDER_FILTERED=0` rolls this back ([#1432](https://github.com/aokcuoglu/getirbakim/pull/1432), [#1390](https://github.com/aokcuoglu/getirbakim/issues/1390)).
  - `commerce_catalog` is split into `commerce_supplier_catalog` and a `WITH`-free `commerce_catalog`, so price orders skip the columns they don't use ([#1437](https://github.com/aokcuoglu/getirbakim/pull/1437), [#1424](https://github.com/aokcuoglu/getirbakim/issues/1424)).
  - Live deep price pages order on the lean columns first, then read the cards by id ([#1449](https://github.com/aokcuoglu/getirbakim/pull/1449), [#1430](https://github.com/aokcuoglu/getirbakim/issues/1430)).
  - A scoped listing reads stock for its own ids instead of the whole stock set (`LISTING_STOCK_SCOPE_MAX_IDS`, `0` rolls back) ([#1454](https://github.com/aokcuoglu/getirbakim/pull/1454), [#1429](https://github.com/aokcuoglu/getirbakim/issues/1429)).
  - Brand, manufacturer and make-only listings get the same scoped stock filter ([#1460](https://github.com/aokcuoglu/getirbakim/pull/1460), [#1455](https://github.com/aokcuoglu/getirbakim/issues/1455)).
  - Stock-filtered counts, first-page ids and search orders are served at most `LISTING_STOCK_MAX_SERVE_MS` old (default 60 min, `0` off). Stored deep price orders are exempt ([#1458](https://github.com/aokcuoglu/getirbakim/pull/1458), [#1453](https://github.com/aokcuoglu/getirbakim/issues/1453)).
- **Search:**
  - The order of a price-sorted search is cached per process as packed ids: 16 B per id, at most `SEARCH_PRICE_ORDER_MAX_IDS` (1M, about 16 MB). `SEARCH_PRICE_ORDER=0` rolls back ([#1446](https://github.com/aokcuoglu/getirbakim/pull/1446), [#1425](https://github.com/aokcuoglu/getirbakim/issues/1425)).
  - The same cache holds the ranked order of relevance-sorted filtered searches and newest searches ([#1451](https://github.com/aokcuoglu/getirbakim/pull/1451), [#1440](https://github.com/aokcuoglu/getirbakim/issues/1440)). It also serves plain relevance pages past page 20 ([#1459](https://github.com/aokcuoglu/getirbakim/pull/1459), [#1447](https://github.com/aokcuoglu/getirbakim/issues/1447)). `SEARCH_RANK_ORDER=0` rolls back both.
  - The facets of searches scoped by category, make, model or garage vehicle are cached; `SEARCH_FACETS_CACHE=0` rolls back ([#1457](https://github.com/aokcuoglu/getirbakim/pull/1457), [#1441](https://github.com/aokcuoglu/getirbakim/issues/1441)).
  - `vehicleFitCount` reads the cached search order's total ([#1456](https://github.com/aokcuoglu/getirbakim/pull/1456), [#1450](https://github.com/aokcuoglu/getirbakim/issues/1450)).
  - A vehicle reading's fits come from the search hits. Broad readings such as "dizel", "benzin" or "tdi" are read last. `VEHICLE_SEARCH_MAX_DEFERRED_HITS` (25000, `0` off) is the guard ([#1436](https://github.com/aokcuoglu/getirbakim/pull/1436), [#1407](https://github.com/aokcuoglu/getirbakim/issues/1407)).
  - A test guards rank parity between `summarizeSearch` and `catalogRank` ([#1452](https://github.com/aokcuoglu/getirbakim/pull/1452), [#1448](https://github.com/aokcuoglu/getirbakim/issues/1448)).
- **Agent harness:** the `/ship` skill is now `/deliver`, and Opus is an escalation for the developer agent ([#1444](https://github.com/aokcuoglu/getirbakim/pull/1444), [#1439](https://github.com/aokcuoglu/getirbakim/pull/1439)).

### Deploy and operations
- **`db:setup` (runs in `release-aws`):**
  - It adds `storefront_listing_price_orders.filtered` (lock about 0.1 s locally).
  - It replaces the `commerce_catalog`, `commerce_supplier_catalog` and `storefront_catalog` views. The first setup holds ACCESS EXCLUSIVE on them for about 1.6 s locally; catalog reads wait for that long.
  - Check the "Schema transaction … slowest" line in the release log. If it goes past a few seconds, move the view swap into its own short transaction.
- **App image:** Node 24 with `MALLOC_ARENA_MAX=2`.
- **App task:** it stays at 4 GB with `--max-old-space-size=2560` (getirbakim-infra #36, deployed 2026-11-27). Revisit 2 GB after a few days of `Memory:` lines.
- **New optional env vars:** `SEARCH_PRICE_ORDER`, `SEARCH_RANK_ORDER`, `SEARCH_FACETS_CACHE`, `LISTING_STOCK_MAX_SERVE_MS`, `STALE_CACHE_MAX_MB`. `0` rolls the matching change back.
- **Log query change:** the `caches=` token on the `Memory:` line changed from `<entries>/<ids>` to `<entries>/<MB>MB`. Update any saved Logs Insights query that parses it.
- **After release:**
  - In `/getirbakim-production/app`: `heap out of memory` lines per day should be 0, and `heapUsed` on the `Memory:` lines should plateau. Read `top=` and `topEntries=` to see which cache grows.
  - `boundedQuery slow:` and `boundedQuery timeout:` counts for `catalog.searchOrder` and the listing loads.
  - `/mesafeli-satis-sozlesmesi` and `/on-bilgilendirme-formu` show the new "Taksit." and "İade." paragraphs.
- **Owner, after release:** on `/yonetim/fiyatlandirma`, turn installments on, set max 3, and set the 2- and 3-installment rates to 0. The stored default rates are fee rates, so the warning stays until those are 0.
- **Vehicle oil specs:** unchanged.

## v0.42.1 — 2026-11-26

Patch release of `dev` since v0.42.0 (3 pull requests). **v0.42.0 was never deployed:** its `release-aws` run was cancelled during the pre-release snapshot, before anything changed. Production mail had moved back from Resend to Amazon SES the same day, and v0.42.0 names Resend in the legal texts. This release names Amazon SES again and adds two upload and search hardening fixes. The v0.42.0 deploy and operations steps below apply to this release. Not deployed by this release; AWS production is released separately through `release-aws.yml`.

### Fixed
- **Legal texts name Amazon SES again:** production mail goes through Amazon SES (`MAIL_TRANSPORT=ses`, SES production access granted on 2026-11-26, getirbakim-infra #33/#35). The KVKK notice and the privacy policy are byte-identical to the owner-approved 2026-11-22 text that production already shows, so the notice version new signups record does not change. This reverts #1361 ([#1427](https://github.com/aokcuoglu/getirbakim/pull/1427), [#1426](https://github.com/aokcuoglu/getirbakim/issues/1426)).

### Changed
- **Verified uploads without a read-back:** the storefront importer and `storeProductImageBytes` send `ChecksumSHA256` from the expected sha256, so S3 checks the bytes itself; the full `GetObject` read-back is gone. A mismatch stores nothing. A store that does not echo the checksum falls back to the read-back and counts it as `mediaReadBack` in the import report. A cold 4,000-object media phase went from 33.7 s to 24.6 s in the local measurement ([#1422](https://github.com/aokcuoglu/getirbakim/pull/1422), [#1417](https://github.com/aokcuoglu/getirbakim/issues/1417)).
- **Bounded spell-correction and synonym loads:**
  - The search spell-correction and the admin synonym load run under a server-side limit (at most 5 s). A failed correction searches as typed.
  - A timeout pauses correction for `SEARCH_FAILURE_HOLD_MS` (default 30 s, `0` off).
  - A type-ahead hit set that timed out is held for 30 s. A key that never loaded answers `503` with `Retry-After: 30`, and the search box then shows no dropdown ([#1428](https://github.com/aokcuoglu/getirbakim/pull/1428), [#1416](https://github.com/aokcuoglu/getirbakim/issues/1416)).

### Deploy and operations
- **All v0.42.0 steps apply:**
  - the `db:setup` tables and columns;
  - getirbakim-infra#27 right after the release;
  - the importer first-sync checks;
  - the post-release log, timing and derive steps.

  The pre-release check of catalog read durations for the 55 s limit was done on 2026-11-26 (#1420). The v0.42.0 check of `/kvkk-aydinlatma-metni` and `/gizlilik-politikasi` is replaced: they show the 2026-11-22 Amazon SES text with no Resend mention.
- **The App stack comes from getirbakim-infra `main`,** which carries the SES configuration-set permission (#35). A CDK deploy from an older infra checkout would remove it and break sending.
- **After release:**
  - no `AccessDenied` or `ses:SendRawEmail` lines in `/getirbakim-production/app`;
  - after the first storefront import, `mediaReadBack` is 0 in `report.json` (#1417);
  - review the `boundedQuery timeout` counts for `catalog.searchHits` and `search.correct` (#1416).
- No schema change beyond v0.42.0. Vehicle oil specs are unchanged.

## v0.42.0 — 2026-11-26

Release of `dev` since v0.41.0 (30 pull requests): the KVKK notice and privacy policy name Resend as the e-mail processor, the header Katalog button opens the category sheet on desktop, the anonymous home page can be edge-cached, deep price-sorted and manufacturer listings are faster, every catalog read gets a server-side time limit, partner search timeouts are answered with 503, the description fitment derive keeps the rows of enriched items, and the nightly storefront sync is lighter. Not deployed by this release; AWS production is released separately through `release-aws.yml`.

### Added
- **Category sheet from the Katalog button on desktop:** the header Katalog button opens the left category sheet at every width; from 769 px it used to open the mega menu. The category strip keeps the mega menu from 769 px. The sheet preloads on hover or focus of the Katalog button, so a desktop visitor who only uses the strip still never downloads it ([#1374](https://github.com/aokcuoglu/getirbakim/pull/1374), [#1371](https://github.com/aokcuoglu/getirbakim/issues/1371)).

### Fixed
- **Legal texts:**
  - The KVKK notice and the privacy policy name Resend (Plus Five Five, Inc., USA) as the processor of transactional e-mails, with a US transfer paragraph. `updatedAt` is 2026-11-25, so new signups record the new notice version ([#1361](https://github.com/aokcuoglu/getirbakim/pull/1361), [#1360](https://github.com/aokcuoglu/getirbakim/issues/1360), [#1364](https://github.com/aokcuoglu/getirbakim/issues/1364)).
  - The cookie policy lists `gb_garage` and `gb_order_link`. CI now fails when a `gb_*` cookie in the code is missing from the policy ([#1355](https://github.com/aokcuoglu/getirbakim/pull/1355), [#1353](https://github.com/aokcuoglu/getirbakim/issues/1353)).
- **Partner search timeouts:** every production partner timeout was `fittedProductIds` called from the vehicle search. Models whose every type matched are now read from `storefront_model_fits`, only partly matched types are read live, and `fittedProductIds` no longer spills to temp. A search that still times out answers `503 SEARCH_UNAVAILABLE` with `Retry-After` ([#1411](https://github.com/aokcuoglu/getirbakim/pull/1411), [#1395](https://github.com/aokcuoglu/getirbakim/issues/1395)).
- **One database pool per process:** `next start` loads `src/lib/db.ts` twice, so production ran two pools per process and `DATABASE_POOL_MAX` was not the real ceiling ([#1376](https://github.com/aokcuoglu/getirbakim/pull/1376), [#1362](https://github.com/aokcuoglu/getirbakim/issues/1362)).
- **Description fitment derive keeps enriched items' rows:** the first production dry run would have deleted 366,114 of 1,372,559 rows, most of them rows of enriched Dinamik items that make and model pages still list. The derive now neither deletes nor updates the rows of Dinamik items with a usable enrichment and prints a `kept` count. Locally: 16,392 deleted (1.2 %), 350,094 kept ([#1378](https://github.com/aokcuoglu/getirbakim/pull/1378), [#1370](https://github.com/aokcuoglu/getirbakim/issues/1370)).
- **Storefront bundle:**
  - Job statuses travel in job parts capped at 64 MiB, so no manifest grows with enrichments. The base manifest was ~115 MB and would have passed V8's string limit ([#1356](https://github.com/aokcuoglu/getirbakim/pull/1356), [#1317](https://github.com/aokcuoglu/getirbakim/issues/1317)).
  - The importer rewrites a job's `oem` when it changes; the AWS admin showed such products as pending ([#1399](https://github.com/aokcuoglu/getirbakim/pull/1399), [#1386](https://github.com/aokcuoglu/getirbakim/issues/1386)).

### Changed
- **Edge-cacheable home page:** a bare, cookie-less `GET`/`HEAD /` answers `public, max-age=0, s-maxage=60` and renders without the cookie header or client-sent CSP headers. Any cookie, query string, RSC or prefetch request keeps `private, no-store`. CloudFront caches it once getirbakim-infra#27 is deployed ([#1354](https://github.com/aokcuoglu/getirbakim/pull/1354), [#1349](https://github.com/aokcuoglu/getirbakim/issues/1349)).
- **Faster listings:**
  - After a listing epoch change, callers wait at most `LISTING_EPOCH_WAIT_MS` (250 ms) and then get the earlier value while it reloads. The warm-up also warms the ~55 largest manufacturer pages; `/marka/orijinal` took 2.4 s cold in production ([#1363](https://github.com/aokcuoglu/getirbakim/pull/1363), [#771](https://github.com/aokcuoglu/getirbakim/issues/771)).
  - A listing's count, page-1 ids and brand and attribute facets come from one scan instead of four statements; `LISTING_ONE_SCAN=0` is the rollback ([#1382](https://github.com/aokcuoglu/getirbakim/pull/1382), [#1367](https://github.com/aokcuoglu/getirbakim/issues/1367)).
  - Price-sorted pages past page 20 slice a stored whole price order (new UNLOGGED `storefront_listing_price_orders`) and read cards live, so price and stock stay current. `/marka/orijinal?sort=price-asc&page=57` took 5–6 s on every request ([#1388](https://github.com/aokcuoglu/getirbakim/pull/1388), [#1369](https://github.com/aokcuoglu/getirbakim/issues/1369)). Pages 1–20 take their ids from the same order ([#1409](https://github.com/aokcuoglu/getirbakim/pull/1409), [#1389](https://github.com/aokcuoglu/getirbakim/issues/1389)), and a listing with hot first and deep pages is priced once per refresh ([#1415](https://github.com/aokcuoglu/getirbakim/pull/1415), [#1405](https://github.com/aokcuoglu/getirbakim/issues/1405)).
  - The fit sync moves its own `fits_epoch`, so manufacturer, category and plain listings no longer reload on every fit-sync bump ([#1393](https://github.com/aokcuoglu/getirbakim/pull/1393), [#1368](https://github.com/aokcuoglu/getirbakim/issues/1368)).
  - A make's model list and make/model category counts persist in `storefront_listing_cache` (a new task adopts a row up to 1 h old and falls back to one up to 6 h old). A cold task had failed a make page in production ([#1401](https://github.com/aokcuoglu/getirbakim/pull/1401), [#1391](https://github.com/aokcuoglu/getirbakim/issues/1391)).
- **Time limit on catalog reads:** every catalog listing and search read goes through `boundedQuery` with `LISTING_STATEMENT_TIMEOUT_MS` (empty = 55 s, `0` = off), just under the 60 s of CloudFront and the ALB ([#1396](https://github.com/aokcuoglu/getirbakim/pull/1396), [#1377](https://github.com/aokcuoglu/getirbakim/issues/1377)).
- **Search:** searches that may name a vehicle get the 250 ms bounded wait after a fit-sync bump, and suggestions get a 10-minute hit cache ([#1403](https://github.com/aokcuoglu/getirbakim/pull/1403), [#1394](https://github.com/aokcuoglu/getirbakim/issues/1394)). An aborted type-ahead cancels its own reads, which have a 5 s limit (`SUGGEST_STATEMENT_TIMEOUT_MS`) ([#1413](https://github.com/aokcuoglu/getirbakim/pull/1413), [#1398](https://github.com/aokcuoglu/getirbakim/issues/1398)).
- **Nightly storefront sync:**
  - The export streams job statuses and item keys through server-side cursors; it peaked at 1.45 GB RSS at 203k jobs ([#1375](https://github.com/aokcuoglu/getirbakim/pull/1375), [#1357](https://github.com/aokcuoglu/getirbakim/issues/1357)).
  - Unchanged REPXPERT vehicle data ([#1381](https://github.com/aokcuoglu/getirbakim/pull/1381), [#1359](https://github.com/aokcuoglu/getirbakim/issues/1359)) and category images and logos ([#1404](https://github.com/aokcuoglu/getirbakim/pull/1404), [#1379](https://github.com/aokcuoglu/getirbakim/issues/1379)) are skipped by digest. A full send still happens weekly, with `--full`, and after an importer change.
  - The importer stores bundle media before the import transaction and skips objects whose size and sha256 metadata already match (`STOREFRONT_MEDIA_CONCURRENCY`, default 8). At 25 ms S3 latency the transaction went from 224 s to 0.2 s ([#1414](https://github.com/aokcuoglu/getirbakim/pull/1414), [#1406](https://github.com/aokcuoglu/getirbakim/issues/1406)).
  - The import report carries `importerVersion` (the image tag), so only a changed importer forces a full resend ([#1418](https://github.com/aokcuoglu/getirbakim/pull/1418), [#1380](https://github.com/aokcuoglu/getirbakim/issues/1380)).
- Maintenance: end-to-end tests of the storefront bundle export, split and import ([#1387](https://github.com/aokcuoglu/getirbakim/pull/1387), [#1372](https://github.com/aokcuoglu/getirbakim/issues/1372)), the inbound import ([#1400](https://github.com/aokcuoglu/getirbakim/pull/1400), [#1384](https://github.com/aokcuoglu/getirbakim/issues/1384)) and the media remap and static digest skip ([#1410](https://github.com/aokcuoglu/getirbakim/pull/1410), [#1385](https://github.com/aokcuoglu/getirbakim/issues/1385), [#1402](https://github.com/aokcuoglu/getirbakim/issues/1402)); a golden-file test of the part manifest format, checked against the real export ([#1373](https://github.com/aokcuoglu/getirbakim/pull/1373), [#1358](https://github.com/aokcuoglu/getirbakim/issues/1358), [#1412](https://github.com/aokcuoglu/getirbakim/pull/1412), [#1383](https://github.com/aokcuoglu/getirbakim/issues/1383)); the search vehicle scoping test checks the fitted set ([#1419](https://github.com/aokcuoglu/getirbakim/pull/1419), [#1408](https://github.com/aokcuoglu/getirbakim/issues/1408)).

### Deploy and operations
- **Before `release-aws`:** check production durations of the catalog read shapes against the new 55 s limit (#1377). The RDS postgres log keeps every statement over 2 s; a background cache load that needs more than 55 s would never refresh under the limit.
- **`db:setup`** creates the UNLOGGED `storefront_listing_price_orders` with `last_sliced_at` (#1369, #1405) and adds `storefront_listing_epoch.fits_epoch` (#1368). Both columns are added only when missing, so re-runs take no lock. On the first run, read the setup log's `ACCESS EXCLUSIVE on … to COMMIT: N s` lines.
- **Right after the release, getirbakim-infra#27** (CloudFront `/` behaviour; owner approval). Until it is deployed, back/forward can show the visitor's own earlier anonymous copy of the home page; nothing leaks between visitors (#1349).
- **Importer changes** (#1406, #1380) reach the operations image only through `release-aws`. The first sync after it re-sends the vehicle data and static media once; check the task log for `APPLIED … { mediaMs, transactionMs }` and the report's `mediaVerified` / `mediaUploaded`.
- **After release:**
  - `/kvkk-aydinlatma-metni` and `/gizlilik-politikasi` show Resend and the "Yurt Dışına Aktarım" paragraph (#1364).
  - Logs: new `boundedQuery slow:` lines or repeated `boundedQuery timeout: catalog.*` for the same key (#1377); `[partner/v1/products]` timeouts and `boundedQuery timeout: catalog.fittedProductIds` (#1395); `boundedQuery timeout: … (limit 5000 ms` and `boundedQuery cancelled:` for the type-ahead (#1398).
  - Time `/marka/orijinal?sort=price-asc&page=57` and the first `/katalog?sort=price-asc&page=21` order build. If the build falls back after 30 s, set `LISTING_PRICE_ORDER_MAX_IDS` below ~800,000 (#1369). Cold `/marka/orijinal`, `/marka/bosch` and `/marka/bsg` should answer in under 1 s (#771).
  - Description fitment derive: a dry run (deletes well under 10 %, `kept` around 350k), then one real run without `--allow-shrink`, then getirbakim-infra#11. Each step needs owner approval (#1370).
- Vehicle oil specs are unchanged.

## v0.41.0 — 2026-11-24

Release of `dev` since v0.40.0 (26 pull requests): cookieless first-party analytics with self-hosted Plausible, a Report-Only nonce CSP to measure before enforcing, a guarded description fitment derive for an AWS operations task, lighter product and home pages, faster price-sorted and property-filtered listings and searches, and listing, SEO and accessibility fixes. Not deployed by this release; AWS production is released separately through `release-aws.yml`.

### Added
- **Cookieless analytics (Plausible CE):** every visitor except admins gets a first-party tracker at `/stats/js/script.js` that sends events to `/stats/api/event`. Both routes proxy to the self-hosted Plausible on AWS (`PLAUSIBLE_URL`, getirbakim-infra #21/#24). The tracker sets no cookie and does not depend on consent (KVKK Çerez Rehberi, criterion B). Events have the client IP resolved, keys whitelisted and customer-area ids redacted, and `/yonetim` and token links are dropped. GA4, Ads and Meta stay consent-gated. The cookie policy, KVKK notice and privacy texts describe it ([#1297](https://github.com/aokcuoglu/getirbakim/pull/1297), [#1290](https://github.com/aokcuoglu/getirbakim/issues/1290)).
- **Report-Only nonce CSP:** document responses carry a per-request nonce `script-src` with `'strict-dynamic'` (plus connect, img, frame and form-action sources for the consented tags and TAMI) as `Content-Security-Policy-Report-Only`, reported to `/api/csp-report`. The enforced phase-1 policy is unchanged, and `CSP_REPORT_ONLY=off` switches it off at runtime ([#1311](https://github.com/aokcuoglu/getirbakim/pull/1311), [#1291](https://github.com/aokcuoglu/getirbakim/issues/1291)). The Plausible tag carries the nonce ([#1297](https://github.com/aokcuoglu/getirbakim/pull/1297)).
- **Description fitment derive as an operations task:** `npm run fitment:descriptions derive` runs in its own transaction with lock and statement timeouts and prints one JSON line. Exit codes are 0 ok, 1 error, 2 refused and 3 busy. It refuses an empty catalog, a result under 70 % of the stored rows, or a run that would delete more than 10 % of them unless `--allow-shrink` is given ([#1203](https://github.com/aokcuoglu/getirbakim/pull/1203), [#562](https://github.com/aokcuoglu/getirbakim/issues/562)).

### Fixed
- **"Stokta yok" filter:** a card that is in stock through a grouped offer no longer also appears under "Stokta yok" (25,018 such cards locally) ([#1347](https://github.com/aokcuoglu/getirbakim/pull/1347), [#1342](https://github.com/aokcuoglu/getirbakim/issues/1342), [#1336](https://github.com/aokcuoglu/getirbakim/issues/1336)).
- **`?page=1` listings** are served as the plain, indexable first page. `CollectionPage` JSON-LD now appears only on indexable listings ([#1323](https://github.com/aokcuoglu/getirbakim/pull/1323), [#1250](https://github.com/aokcuoglu/getirbakim/issues/1250), [#1241](https://github.com/aokcuoglu/getirbakim/issues/1241)).
- **Home cards:** no empty or text-less image links, whether the card has no image or its image is off-page ([#1314](https://github.com/aokcuoglu/getirbakim/pull/1314), [#1312](https://github.com/aokcuoglu/getirbakim/issues/1312), [#1315](https://github.com/aokcuoglu/getirbakim/pull/1315), [#1313](https://github.com/aokcuoglu/getirbakim/issues/1313)). Category and title links have 24 px targets, and the robot banner has a visible-text name ([#1329](https://github.com/aokcuoglu/getirbakim/pull/1329), [#1327](https://github.com/aokcuoglu/getirbakim/issues/1327)).
- **Storefront sync:** the bundle export streams enrichments as NDJSON instead of one string past V8's limit; the nightly sync failed on 2026-11-23 ([#1319](https://github.com/aokcuoglu/getirbakim/pull/1319), [#1316](https://github.com/aokcuoglu/getirbakim/issues/1316)). A part upload is retried after a failed `aws s3 sync` ([#1328](https://github.com/aokcuoglu/getirbakim/pull/1328), [#1326](https://github.com/aokcuoglu/getirbakim/issues/1326)). The importer serialises each part's enrichments once ([#1332](https://github.com/aokcuoglu/getirbakim/pull/1332), [#1318](https://github.com/aokcuoglu/getirbakim/issues/1318)).

### Changed
- **Lighter product pages:** "Uyumlu araçlar" prints 6 fitment groups instead of 20 and loads the rest on request, and the OEM/equivalent list loads from `/api/product-references/<id>` ([#1330](https://github.com/aokcuoglu/getirbakim/pull/1330), [#1211](https://github.com/aokcuoglu/getirbakim/issues/1211)). Heavy pages ship only group headers and load engine rows when a group opens. All six #1211 samples are now ≤ 150 KB of HTML ([#1340](https://github.com/aokcuoglu/getirbakim/pull/1340), [#1324](https://github.com/aokcuoglu/getirbakim/issues/1324)).
- **Lighter home page:** HTML 268.5 → 228.5 KB on a local build. Static sections render as client views, the category tabs use named classes, and only the first tab's children ship with the page ([#1325](https://github.com/aokcuoglu/getirbakim/pull/1325), [#1295](https://github.com/aokcuoglu/getirbakim/issues/1295)). Featured cards, the robot banner and the cart link prefetch only on intent ([#1302](https://github.com/aokcuoglu/getirbakim/pull/1302), [#1283](https://github.com/aokcuoglu/getirbakim/issues/1283)). Server components pass icon names to `StoreIcon` instead of lucide definitions ([#1334](https://github.com/aokcuoglu/getirbakim/pull/1334), [#1213](https://github.com/aokcuoglu/getirbakim/issues/1213), [#1344](https://github.com/aokcuoglu/getirbakim/pull/1344), [#1333](https://github.com/aokcuoglu/getirbakim/issues/1333)). Unused utilities are dropped from the storefront stylesheet ([#1339](https://github.com/aokcuoglu/getirbakim/pull/1339)).
- **Faster listings and search:**
  - The property filter reads `storefront_facet_specs`; cold `/katalog` Front Axle went from 2.1–2.5 s to under 0.1 s, and a price-sorted case from a 30 s timeout to 0.16 s ([#1338](https://github.com/aokcuoglu/getirbakim/pull/1338), [#1248](https://github.com/aokcuoglu/getirbakim/issues/1248)).
  - Price-sorted listings with several filters are priced by id array (3.3–4.0 s → ~0.7 s) ([#1346](https://github.com/aokcuoglu/getirbakim/pull/1346), [#1335](https://github.com/aokcuoglu/getirbakim/issues/1335)).
  - Price-sorted searches with filters read their ids once (e.g. 3.34 → 1.05 s) ([#1348](https://github.com/aokcuoglu/getirbakim/pull/1348), [#1345](https://github.com/aokcuoglu/getirbakim/issues/1345)).
  - The model × category sitemap no longer sorts 7.6M rows ([#1337](https://github.com/aokcuoglu/getirbakim/pull/1337), [#1320](https://github.com/aokcuoglu/getirbakim/issues/1320)).
- **Catalog availability rule defined once** as inlined SQL functions (`commerce_source_fresh`, `commerce_supplier_in_stock`, `commerce_supplier_available`, `commerce_supplier_stock_label`, `commerce_store_stock_label`) used by the commerce views, equal to the previous expressions ([#1341](https://github.com/aokcuoglu/getirbakim/pull/1341), [#1249](https://github.com/aokcuoglu/getirbakim/issues/1249)).
- Maintenance: `boundedQuery` timeouts log a query label ([#1322](https://github.com/aokcuoglu/getirbakim/pull/1322), [#1245](https://github.com/aokcuoglu/getirbakim/issues/1245)). Fixes for the listing-cache test isolation ([#1331](https://github.com/aokcuoglu/getirbakim/pull/1331), [#1321](https://github.com/aokcuoglu/getirbakim/issues/1321)) and `verify-catalog-filters` ([#1343](https://github.com/aokcuoglu/getirbakim/pull/1343)).

### Deploy and operations
- **`db:setup` runs first** (`release-aws`): on the first run it creates the five availability functions and replaces the dependent commerce views once through `setup_lock_dependent_views` (#1341). This is a catalog-only change with no table scan or rewrite. Re-runs are no-ops.
- **Plausible is already live** (getirbakim-infra #24/#26, deployed 2026-11-23/24: `stats.getirbakim.com`, site `getirbakim.com`). The app task already has `PLAUSIBLE_URL`, and the repository variables keep it on release. **After release:** a visit to getirbakim.com shows up on the Plausible dashboard, `/stats/js/script.js` answers 200, `/stats/api/event` answers 202, and neither sets a cookie.
- **CSP Report-Only** is on by default. After release, watch the `csp-report` log lines for 7 days (query in `docs/integrations.md`) and make one TAMI 3-D Secure payment; `CSP_REPORT_ONLY=off` plus a restart turns it off.
- **Product references API:** CloudFront has no cache behaviour yet for `/api/product-references/*` (getirbakim-infra #25, needs owner approval). Until then the route works uncached through the default behaviour.
- **Description fitment derive:** the schedule (getirbakim-infra #11, `PRODUCTION_DESCRIPTION_FITMENTS_ENABLED`, off by default) stays off. The first run follows the #1203 procedure: a dry run (expected to be refused by the delete guard), review the diff, run once with `--allow-shrink` off-peak, then enable it. Each step needs owner approval.
- **After release:** re-run the SEO audit and `npm run harness:measure -- --base https://getirbakim.com` for live home and product page sizes, and measure cold TTFB of property-filtered and price-sorted listings. Vehicle oil specs are unchanged.

## v0.40.0 — 2026-11-22

Release of `dev` since v0.39.0 (18 pull requests): individual customer accounts with e-mail verification and password reset (off in production until account e-mail is enabled), customer → service account applications, a Content-Security-Policy header, curated descriptions for 30 categories, a lighter home page (fewer requests, less HTML and CSS), bounded app memory and fast deep out-of-stock pages. Not deployed by this release; AWS production is released separately through `release-aws.yml`.

### Added
- **Individual customer accounts:** a new `customer` role signs up from the register modal (name, e-mail, password, terms acceptance, honeypot, IP/e-mail/global rate limits), sees list prices and cannot reach `/yonetim`; the B2B service application stays separate ([#1268](https://github.com/aokcuoglu/getirbakim/pull/1268), [#1254](https://github.com/aokcuoglu/getirbakim/issues/1254)). Signup terms acceptance is recorded in `account_term_acceptances` and the legal pages describe individual membership ([#1276](https://github.com/aokcuoglu/getirbakim/pull/1276), [#1256](https://github.com/aokcuoglu/getirbakim/issues/1256)).
- **E-mail verification before a customer account opens:** signup always answers "E-postanı kontrol et", the 24 h single-use link verifies and logs in (same browser) or forces a password reset (other browser); unverified accounts cannot log in and are pruned after 7 days without orders ([#1284](https://github.com/aokcuoglu/getirbakim/pull/1284), [#1258](https://github.com/aokcuoglu/getirbakim/issues/1258)).
- **Password reset by e-mail** for customers and approved service accounts (`/sifre-yenile`): identical answer for every address, 60 min single-use hashed token, all sessions ended on reset ([#1281](https://github.com/aokcuoglu/getirbakim/pull/1281), [#1257](https://github.com/aokcuoglu/getirbakim/issues/1257)).
- **Customer → service account application** from `/servisler/basvuru`; admins approve or reject on the `/yonetim` pending card, approval turns the same account into a service account with the chosen discount ([#1277](https://github.com/aokcuoglu/getirbakim/pull/1277), [#1259](https://github.com/aokcuoglu/getirbakim/issues/1259)).
- **Content-Security-Policy** on every response: `object-src 'none'; base-uri 'self'; frame-ancestors 'self'` plus `upgrade-insecure-requests` on https builds; no fetch or form directive yet (phase 2: [#1291](https://github.com/aokcuoglu/getirbakim/issues/1291)) ([#1292](https://github.com/aokcuoglu/getirbakim/pull/1292), [#1287](https://github.com/aokcuoglu/getirbakim/issues/1287)).
- **Account e-mail switch `ACCOUNT_EMAIL`:** in production, customer signup, e-mail verification and password reset are hidden and refused (`/sifre-yenile`, `/e-posta-dogrula` → 404) unless `ACCOUNT_EMAIL=on` and a mail transport are configured; login, the B2B application and the customer → service upgrade are unchanged ([#1306](https://github.com/aokcuoglu/getirbakim/pull/1306), [#1303](https://github.com/aokcuoglu/getirbakim/issues/1303)).
- **Curated part types:** the curated part type list grows from 93 to 195 entries so more Spareto / parts2world enrichments reach a category, the sitemap and price-only cards ([#1305](https://github.com/aokcuoglu/getirbakim/pull/1305), [#1299](https://github.com/aokcuoglu/getirbakim/issues/1299)).
- **Curated descriptions for 30 categories** (top-level part groups and the largest leaves, 100–160 characters) ([#1279](https://github.com/aokcuoglu/getirbakim/pull/1279), [#1223](https://github.com/aokcuoglu/getirbakim/issues/1223)).

### Fixed
- **Deep out-of-stock pages:** `/katalog?availability=out_of_stock` deep pages (93 s, page 49 → 504 on prod) read a sized `commerce_out_of_stock_ids()` set and hash it instead of nested-looping ([#1298](https://github.com/aokcuoglu/getirbakim/pull/1298), [#1286](https://github.com/aokcuoglu/getirbakim/issues/1286)).
- **App memory:** in-process caches are bounded and memory usage is logged; the V8 heap cap itself is getirbakim-infra #17 ([#1272](https://github.com/aokcuoglu/getirbakim/pull/1272), [#1262](https://github.com/aokcuoglu/getirbakim/issues/1262)).
- **Modal login** returns to the current page like signup ([#1274](https://github.com/aokcuoglu/getirbakim/pull/1274), [#1261](https://github.com/aokcuoglu/getirbakim/issues/1261)).

### Changed
- **Lighter home page:** carousels arm on approach and low-intent links no longer prefetch (mobile Lighthouse requests 125 → ~75–81) ([#1280](https://github.com/aokcuoglu/getirbakim/pull/1280), [#1226](https://github.com/aokcuoglu/getirbakim/issues/1226)); fewer cards spread by brand, client make/brand tiles, off-page images deferred, the tax note once per product section and no plain e-mail in the footer or Organization JSON-LD (home HTML 341 → 267 KB) ([#1294](https://github.com/aokcuoglu/getirbakim/pull/1294), [#1289](https://github.com/aokcuoglu/getirbakim/issues/1289)); workspace-only dark variants left out of the storefront stylesheet (251 → 244 KB) ([#1293](https://github.com/aokcuoglu/getirbakim/pull/1293), [#1288](https://github.com/aokcuoglu/getirbakim/issues/1288)).
- Maintenance: expired rate-limit attempt rows are prunable (`scripts/prune-attempt-rows.ts`) ([#1270](https://github.com/aokcuoglu/getirbakim/pull/1270), [#1260](https://github.com/aokcuoglu/getirbakim/issues/1260)); the public hero and mobile catalog image copies kept for the #1217/#1227 rollout are removed ([#1273](https://github.com/aokcuoglu/getirbakim/pull/1273), [#1285](https://github.com/aokcuoglu/getirbakim/pull/1285), [#1231](https://github.com/aokcuoglu/getirbakim/issues/1231)).

### Deploy and operations
- **No SES precondition:** without `ACCOUNT_EMAIL=on` (unset today) customer signup and password reset stay off in production, so the release does not depend on SES. To turn them on after SES production access: add `ACCOUNT_EMAIL=on` to the app environment in getirbakim-infra, then release (`docs/commerce.md` "Hesap e-postaları anahtarı").
- **`db:setup` runs first** (`release-aws`): `account_tokens`, `service_upgrade_requests` (first run takes SHARE ROW EXCLUSIVE on `accounts` once for the FK), `account_term_acceptances`, `accounts.email_verified_at` (metadata-only, `DEFAULT now()` so existing accounts stay verified), the widened `accounts_role_check`, and `commerce_out_of_stock_ids()` (`CREATE OR REPLACE FUNCTION`, no relation lock). Re-runs take no lock.
- **Infra:** schedule the nightly attempt/token/unverified-account prune (getirbakim-infra #18); the heap cap (#17) and keep-alive fix (#15) deploy with the next approved App release.
- **After release:** re-measure cold TTFB of `/katalog?availability=out_of_stock&page=22|49` (#1286); re-run the SEO audit and `npm run harness:measure -- --base https://getirbakim.com` for live home sizes and requests; `curl -sI https://getirbakim.com/` shows `Content-Security-Policy`; one TAMI sandbox 3-D Secure payment. Part type curation (#1305) reaches AWS with the next `release-categories --source all` after the local `backfill-types` runs. Vehicle oil specs are unchanged.

## v0.39.0 — 2026-11-22

Release of `dev` since v0.38.0 (9 pull requests): monthly partner period close and statements, guide notes under top-level category listings, make × category copy and sitemap, lighter listing and home HTML, faster in-stock filters and root category resolution, a noindex root category, and fresher hashed storefront assets. Not deployed by this release; AWS production is released separately through `release-aws.yml`.

### Added
- **Partner period close and monthly statements:** close or reopen an Istanbul calendar month per partner on `/yonetim/partnerler` (contiguous closes, reopen with a 5–500 character reason, every event audited); closed months refuse invoice marks, corrections, undo and payments dated in them; admin-only statement CSV `/yonetim/partnerler/ekstre?partner=&donem=YYYY-MM` with invoices, payments and opening/closing balance ([#1253](https://github.com/aokcuoglu/getirbakim/pull/1253), [#1200](https://github.com/aokcuoglu/getirbakim/issues/1200)); `/yonetim/siparisler` shows "Dönem kapalı" instead of the single-order invoice undo for orders in a closed month ([#1266](https://github.com/aokcuoglu/getirbakim/pull/1266), [#1265](https://github.com/aokcuoglu/getirbakim/issues/1265)).
- **Make × category sitemap:** `/sitemaps/make-categories.xml` lists the indexable `/kategori/<kategori>/<marka>` pages (10+ products, root excluded), cached and warmed like `model-categories.xml` ([#1255](https://github.com/aokcuoglu/getirbakim/pull/1255), [#1224](https://github.com/aokcuoglu/getirbakim/issues/1224)).
- **Category guide notes:** the six top-level categories show a short "… seçerken nelere bakılır?" note with links to their guide articles on the plain first page only; page 2's "Önceki sayfa" now links to the canonical first page ([#1246](https://github.com/aokcuoglu/getirbakim/pull/1246), [#646](https://github.com/aokcuoglu/getirbakim/issues/646)).

### Fixed
- **Root category timeout:** `/kategori/yedek-parca` no longer hits the 30 s statement timeout; the category × enrichment links are materialised before joining `supplier_items` (55.7 s → 0.56 s locally, same result set) ([#1251](https://github.com/aokcuoglu/getirbakim/pull/1251), [#1240](https://github.com/aokcuoglu/getirbakim/issues/1240)).
- **Root category SEO:** `/kategori/yedek-parca` is `noindex,follow` with a self canonical, dropped from `categories.xml` and `llms.txt`, and has no `CollectionPage` JSON-LD ([#1243](https://github.com/aokcuoglu/getirbakim/pull/1243), [#1222](https://github.com/aokcuoglu/getirbakim/issues/1222)).

### Changed
- **Make × category copy:** grammatical meta description with the product count, a make-level H2 and intro instead of the plain category copy; model × category text unchanged ([#1255](https://github.com/aokcuoglu/getirbakim/pull/1255), [#1224](https://github.com/aokcuoglu/getirbakim/issues/1224)).
- **Lighter listing and home HTML:** product cards, the vehicle model list and home product cards render through small client views fed by precomputed strings, so their markup is no longer sent twice; listings and home now stay within a 400 KB raw HTML budget (e.g. `/yedek-parca/volkswagen` 415 → 318 KB, `/kategori/filtre` 387 → 323 KB, home 385 → 345 KB on a local production build) ([#1247](https://github.com/aokcuoglu/getirbakim/pull/1247), [#1212](https://github.com/aokcuoglu/getirbakim/issues/1212), [#1214](https://github.com/aokcuoglu/getirbakim/issues/1214)).
- **In-stock filter:** `availability=` listings read the new lean `commerce_item_availability` view instead of the full `commerce_catalog` pricing subquery (cold prod listings were 9–14 s) ([#1252](https://github.com/aokcuoglu/getirbakim/pull/1252), [#1242](https://github.com/aokcuoglu/getirbakim/issues/1242)).
- **Storefront asset caching:** fonts, icons, backgrounds, the brand logo and part-art placeholders are served as content-hashed `/_next/static/media` files; the bare `/media` and `/brand` fallback is `max-age=86400, s-maxage=3600, stale-while-revalidate=600`, so it never arrives stale ([#1244](https://github.com/aokcuoglu/getirbakim/pull/1244), [#1227](https://github.com/aokcuoglu/getirbakim/issues/1227)).

### Deploy and operations
- **`db:setup` runs first** (`release-aws`): creates the `commerce_item_availability` view (additive, no lock on existing relations) and `partner_period_closes` / `partner_period_events` (first run takes SHARE ROW EXCLUSIVE on `accounts` once for the foreign keys; no backfill). Re-runs take no lock.
- **Partner webhooks:** `PARTNER_WEBHOOKS_JSON` is now on the AWS app secret (infra #13) and this release starts delivering. Release BakımX first (its v2.3 receiver, bakimx#767); otherwise the first deliveries get 400 and, after 72 h, can be re-sent from `/yonetim/partnerler`.
- **After release:** repeat the cold `availability=in_stock` TTFB check from #1242; EXPLAIN (ANALYZE) the root category id resolution over the read-only prod tunnel (#1240); optionally request removal or re-crawl of `/kategori/yedek-parca` in Search Console; re-run `npm run harness:measure -- --base https://getirbakim.com` for live sizes; before relying on `make-categories.xml`, time its query on RDS with `scripts/sitemap-model-timings.ts --explain` in the operations task. No CloudFront invalidation needed. Vehicle oil specs are unchanged.

## v0.38.0 — 2026-11-22

Release of `dev` since v0.37.0 (26 pull requests): partner collections against invoices, per-order invoice undo, partner return webhooks with requeue and retention, open price anomalies in health and the Başbuğ list, eight guide articles, blocked shared image previews, SEO titles and descriptions within length limits, security headers, a faster homepage hero, a persistent listing cache and catalog read speed-ups. Not deployed by this release; AWS production is released separately through `release-aws.yml`.

### Added
- **Partner collections:** record payments against partner invoices with a per-partner payment term (0–365 days), due date and status; partial payments allowed, over-payment refused, wrong payments voided with a reason; informational only, the credit limit is unchanged ([#1209](https://github.com/aokcuoglu/getirbakim/pull/1209), [#1006](https://github.com/aokcuoglu/getirbakim/issues/1006)).
- **Partner invoice history and per-order undo** on the `/yonetim/siparisler` order row: the last 5 invoice changes, and "Fatura işaretini geri al" with a mandatory reason, stale check and audit row ([#1195](https://github.com/aokcuoglu/getirbakim/pull/1195), [#1038](https://github.com/aokcuoglu/getirbakim/issues/1038)).
- **Partner return webhooks:** approving or rejecting a partner return request records a `partner.return.updated` event and delivers the Return object as it is at send time; an operations step on an order and an applied Geliver tracking update send that order's webhooks right away instead of on the next 5-minute sweep; partner contract v2.3 ([#1198](https://github.com/aokcuoglu/getirbakim/pull/1198), [#1002](https://github.com/aokcuoglu/getirbakim/issues/1002)).
- **Requeue given-up partner webhooks** from `/yonetim/partnerler` (single and per partner, same `eventId`), a fair queue for requeued events, and 90-day pruning of delivered/skipped/dead rows ([#1229](https://github.com/aokcuoglu/getirbakim/pull/1229), [#1002](https://github.com/aokcuoglu/getirbakim/issues/1002)).
- **Open price anomalies** in `/api/health/suppliers` (informational, never a 503), a `?quality=price-anomaly` filter on the Başbuğ list and a "Fiyat anomalisi" metric on its quality card ([#1206](https://github.com/aokcuoglu/getirbakim/pull/1206), [#1049](https://github.com/aokcuoglu/getirbakim/issues/1049)).
- **Eight guide articles** on `/rehber` for common maintenance and part questions ([#1233](https://github.com/aokcuoglu/getirbakim/pull/1233), [#646](https://github.com/aokcuoglu/getirbakim/issues/646)).
- **Blocked shared image preview** on `/yonetim/ortak-gorseller` through an admin-only, no-store media route; visitors still never get blocked media ([#1193](https://github.com/aokcuoglu/getirbakim/pull/1193), [#1176](https://github.com/aokcuoglu/getirbakim/issues/1176)).
- **Homepage title and description** written for search (59 / 146 characters) and a WebSite `SearchAction` pointing at `/katalog?q=` ([#1220](https://github.com/aokcuoglu/getirbakim/pull/1220), [#1215](https://github.com/aokcuoglu/getirbakim/issues/1215)).

### Fixed
- **Template SEO lengths:** category, product, model, make, search and legal page titles stay within 65 characters and meta descriptions within 160, with padding for short ones; `/rehber` has a descriptive H1 ([#1234](https://github.com/aokcuoglu/getirbakim/pull/1234), [#1218](https://github.com/aokcuoglu/getirbakim/issues/1218)).
- **Security headers and asset caching:** HSTS, `nosniff`, `SAMEORIGIN` and `strict-origin-when-cross-origin` on every response (`no-referrer` kept on payment and guest order link routes); `/media` and `/brand` requested with this build's `?dpl=` are cached for a year, other requests keep the one-day policy ([#1230](https://github.com/aokcuoglu/getirbakim/pull/1230), [#1216](https://github.com/aokcuoglu/getirbakim/issues/1216)).
- **Refused order lines are named** when an order fails on an unpriced, unavailable or over-cap item, with neutral copy ([#1197](https://github.com/aokcuoglu/getirbakim/pull/1197), [#1188](https://github.com/aokcuoglu/getirbakim/issues/1188)).
- **Price anomalies are re-checked** after the order-time Başbuğ refresh ([#1192](https://github.com/aokcuoglu/getirbakim/pull/1192), [#1172](https://github.com/aokcuoglu/getirbakim/issues/1172)).
- **Side safe areas** pad the static chrome and main content in landscape on notched phones ([#1219](https://github.com/aokcuoglu/getirbakim/pull/1219), [#911](https://github.com/aokcuoglu/getirbakim/issues/911)); 44px hit area for header strip triggers and search submit ([#1191](https://github.com/aokcuoglu/getirbakim/pull/1191), [#1181](https://github.com/aokcuoglu/getirbakim/issues/1181)).

### Changed
- **Homepage hero** is served from content-hashed static imports, so a stale CDN copy can no longer slow the LCP image ([#1232](https://github.com/aokcuoglu/getirbakim/pull/1232), [#1217](https://github.com/aokcuoglu/getirbakim/issues/1217)).
- **Persistent listing cache:** listing counts, page ids and facets survive restarts and deploys in the `UNLOGGED` `storefront_listing_cache` (off switch `LISTING_CACHE_PERSIST=0`) ([#1210](https://github.com/aokcuoglu/getirbakim/pull/1210), [#957](https://github.com/aokcuoglu/getirbakim/issues/957)).
- **Precomputed facet specifications** in `storefront_facet_specs` for the cold `/katalog` attribute facet ([#1194](https://github.com/aokcuoglu/getirbakim/pull/1194), [#994](https://github.com/aokcuoglu/getirbakim/issues/994)).
- **Catalog reads:** hot by-id reads as named prepared statements ([#1208](https://github.com/aokcuoglu/getirbakim/pull/1208), [#1170](https://github.com/aokcuoglu/getirbakim/issues/1170)); one SQL function for the latest succeeded import ([#1199](https://github.com/aokcuoglu/getirbakim/pull/1199), [#1169](https://github.com/aokcuoglu/getirbakim/issues/1169)); admin matching and restock prices by id array ([#1190](https://github.com/aokcuoglu/getirbakim/pull/1190), [#1168](https://github.com/aokcuoglu/getirbakim/issues/1168)).
- **Storefront stylesheet** scans only storefront sources; `/yonetim` gets its own utilities sheet ([#1204](https://github.com/aokcuoglu/getirbakim/pull/1204), [#1027](https://github.com/aokcuoglu/getirbakim/issues/1027)); storefront error box on destructive-subtle/strong tokens ([#1196](https://github.com/aokcuoglu/getirbakim/pull/1196), [#1180](https://github.com/aokcuoglu/getirbakim/issues/1180)).
- Tooling and CI: one-command production-build store measurement `npm run harness:measure` ([#1221](https://github.com/aokcuoglu/getirbakim/pull/1221)); two self-hosted runners on the Mac and no npm cache step there ([#1236](https://github.com/aokcuoglu/getirbakim/pull/1236), [#1228](https://github.com/aokcuoglu/getirbakim/pull/1228), [#1202](https://github.com/aokcuoglu/getirbakim/pull/1202)).

### Deploy and operations
- **`db:setup` runs first** (`release-aws`): `storefront_listing_cache` (fills itself; until it exists the app runs memory-only), `storefront_facet_specs` with its refresh function (filled by the closing link sync; afterwards check `SELECT count(*) FROM storefront_facet_specs` is non-zero; every full link rebuild takes ~4 s longer), the latest-import function and view (replaces `commerce_catalog` once with a brief ACCESS EXCLUSIVE), partner collections and payment term (brief SHARE ROW EXCLUSIVE on `accounts`, ACCESS EXCLUSIVE on the small `partner_settings`), `partner_invoice_changes_order_idx`, and the `partner_webhook_return_event` trigger (first run takes SHARE ROW EXCLUSIVE on `partner_return_requests`). Re-runs take no lock.
- **Partner:** send contract v2.3 to BakımX. Webhook delivery still needs `PARTNER_WEBHOOKS_JSON` on the AWS app secret.
- **Before release:** run one TAMI sandbox payment with 3-D Secure to confirm the new `X-Frame-Options: SAMEORIGIN` does not affect the bank step.
- **After release:** re-run PageSpeed on getirbakim.com; check prod `pg_stat_statements` for the prepared by-id reads; no CloudFront invalidation needed (new `?dpl=` values are new cache keys). The `public/` hero copies stay one release (#1231). Vehicle oil specs are unchanged.

## v0.37.0 — 2026-11-21

Release of `dev` since v0.36.0 (9 pull requests): partner order webhooks, admin blocking of wrong shared images, a notice page for expired guest order links, pending partner returns on the manual return form, price-anomaly re-checks after every Başbuğ price sync, faster make pages and catalog reads, and the last storefront controls on the shared button scale. Not deployed by this release; AWS production is released separately through `release-aws.yml`.

### Added
- **Partner order webhooks:** a trigger on `commerce_orders` records one `partner_webhook_events` row per partner-visible change (status, carrier and tracking, shipped/delivered, cancel and cancel request/rejection) in the same transaction; delivery runs after the 5-minute reconcile sweep, HMAC-SHA256 signed, retried for 72 h; "Webhook bildirimleri" on `/yonetim/partnerler`; partner contract v2.2 ([#1183](https://github.com/aokcuoglu/getirbakim/pull/1183), [#1002](https://github.com/aokcuoglu/getirbakim/issues/1002)). Until `PARTNER_WEBHOOKS_JSON` is set, events are recorded as `skipped`. `/api/partner/v1/*` routes and `partner_settings` are unchanged.
- **Block or unblock a shared automatic image** from `/yonetim/ortak-gorseller` (`product_image_blocks`); the block is applied where the shared links are derived, so every storefront, partner, feed and media path hides it and a storefront sync cannot undo it ([#1182](https://github.com/aokcuoglu/getirbakim/pull/1182), [#1136](https://github.com/aokcuoglu/getirbakim/issues/1136)).
- **Expired or invalid guest order link** now lands on `/siparis/baglanti` with next steps instead of a 404; signature is checked before expiry, so "expired" is only shown for a genuine link ([#1177](https://github.com/aokcuoglu/getirbakim/pull/1177), [#1148](https://github.com/aokcuoglu/getirbakim/issues/1148)).
- **Pending partner return requests** on the admin's manual return form: listed per line, the form caps at ordered − accepted − pending, and each refusal has its own message ([#1171](https://github.com/aokcuoglu/getirbakim/pull/1171), [#1151](https://github.com/aokcuoglu/getirbakim/issues/1151)).

### Fixed
- **Price anomalies are re-checked after every Başbuğ price/stock sync** (scoped to the rows whose price changed in that tick), not only after the nightly full list; unjudged dismissed rows reopen on a 1.5× move or a currency change ([#1175](https://github.com/aokcuoglu/getirbakim/pull/1175), [#1153](https://github.com/aokcuoglu/getirbakim/issues/1153)).

### Changed
- **Make pages** read description fitments from the precomputed `storefront_make_description_fits` instead of scanning `product_model_fitments` (VW 52–63 → 20–29 ms locally); the listed set is unchanged ([#1184](https://github.com/aokcuoglu/getirbakim/pull/1184), [#956](https://github.com/aokcuoglu/getirbakim/issues/956)).
- **Catalog by-id reads** (cart, checkout price check, partner offers, equivalents) use an index-backed latest import and one `id=ANY(…)` statement instead of a per-id LATERAL ([#1185](https://github.com/aokcuoglu/getirbakim/pull/1185), [#1158](https://github.com/aokcuoglu/getirbakim/issues/1158)).
- **Storefront controls:** header category menu, phone category sheet and search dropdown controls on `storeButton` at 44px with token colours ([#1178](https://github.com/aokcuoglu/getirbakim/pull/1178), [#1173](https://github.com/aokcuoglu/getirbakim/issues/1173)); hex → tokens on storefront triggers and the Bakım Robotu kit builder, and a 14px / 44px card specs toggle ([#1179](https://github.com/aokcuoglu/getirbakim/pull/1179), [#1174](https://github.com/aokcuoglu/getirbakim/issues/1174)).

### Deploy and operations
- **`db:setup` runs first** (`release-aws`): new `db/partner.sql` (webhook events table and trigger; first run takes SHARE ROW EXCLUSIVE on `commerce_orders`, `partner_return_requests`, `accounts` until commit), `product_image_blocks` and the shared-links function (brief lock on `accounts`), `storefront_make_description_fits` with triggers and a one-time backfill (17.5 s locally; SHARE ROW EXCLUSIVE on `product_model_fitments` and `product_override_fitment_hides`, which blocks writers only), and the guarded `supplier_imports_latest_success_idx`.
- **Partner webhooks:** add `PARTNER_WEBHOOKS_JSON` to the AWS app secret (infra `ADDED_APP_SECRET_KEYS` + `set-app-secret.sh`) once BakımX provides an https endpoint and a secret; send contract v2.2 to BakımX.
- Shared image blocks are not carried between AWS and local; never run `clearPlaceholderImages` for panel blocks. Vehicle oil specs are unchanged.

## v0.36.0 — 2026-11-21

Release of `dev` since v0.35.0 (21 pull requests): shipped, cancelled and refunded customer emails with a signed guest order link, partner returns and per-partner B2B discounts, new supplier price-anomaly rules with reopening of dismissed decisions, a shared-images admin list, a verified storefront sync upload, smaller logos and storefront performance work. Not deployed by this release; AWS production is released separately through `release-aws.yml`.

### Added
- **Order status emails:** shipped (carrier, tracking number, http(s)-only tracking link), cancelled (accepted orders only; expiry and unpaid cancels send nothing) and payment refunded (amount only when reliable) on the order email outbox, queued in the same transaction as the state change, one per order and kind, never for partner orders; admin rows, resend and per-kind reasons on `/yonetim/siparisler` ([#1160](https://github.com/aokcuoglu/getirbakim/pull/1160), [#1036](https://github.com/aokcuoglu/getirbakim/issues/1036)).
- **Signed guest order link** so order emails open the order on any device; 90-day token, off until `ORDER_LINK_SIGNING_SECRET` is set ([#1145](https://github.com/aokcuoglu/getirbakim/pull/1145)).
- **Partner returns endpoint** for shipped orders and return decisions in `/yonetim/siparisler`; partner contract v2.1 ([#1150](https://github.com/aokcuoglu/getirbakim/pull/1150)).
- **Per-partner B2B discount** set on `/yonetim/partnerler` instead of `PARTNER_B2B_DISCOUNT_BPS` ([#1138](https://github.com/aokcuoglu/getirbakim/pull/1138)).
- **Price anomalies:** cross-offer outliers (≥10× from other suppliers' offers and explained by a currency the brand genuinely uses) and underpriced rare-currency rows are unpriced until dismissed; a run never deletes an anomaly it could not judge for want of a rate ([#1146](https://github.com/aokcuoglu/getirbakim/pull/1146), [#1050](https://github.com/aokcuoglu/getirbakim/issues/1050)).
- **Ortak görseller** (`/yonetim/ortak-gorseller`): automatic images shared by many part numbers and the products using each, linking to the product's image tab ([#1144](https://github.com/aokcuoglu/getirbakim/pull/1144), [#1097](https://github.com/aokcuoglu/getirbakim/issues/1097)); each image shows whether it is on the placeholder denylist ([#1154](https://github.com/aokcuoglu/getirbakim/pull/1154)).

### Fixed
- **Dismissed price anomalies reopen** when the supplier value reaches 1.5× or 1/1.5 of the decided value or the currency changes; stale admin decisions are ignored ([#1156](https://github.com/aokcuoglu/getirbakim/pull/1156), [#1142](https://github.com/aokcuoglu/getirbakim/issues/1142)).
- **Storefront sync verifies every uploaded part** against its manifest before the AWS import starts; a failed check leaves the watermark in place ([#1140](https://github.com/aokcuoglu/getirbakim/pull/1140), [#1129](https://github.com/aokcuoglu/getirbakim/issues/1129)).
- **Storefront sync run prefixes (opt-in):** `STOREFRONT_SYNC_PREFIX_MODE=run` uploads every run to `storefront/current/run-<snapshotAt>/`, points the import task at it and removes the fixed-layout parts and older runs (keeping the newest previous one) after a successful import, so leftovers of an earlier run can no longer be imported; the default stays the fixed prefix until the infra change letting the sync role read run reports is deployed. `STOREFRONT_SYNC_S3_CONCURRENCY` sets `max_concurrent_requests` for the run's own `aws s3` calls without touching `~/.aws/config`; the dry run prints export/split timings ([#1155](https://github.com/aokcuoglu/getirbakim/pull/1155), [#1137](https://github.com/aokcuoglu/getirbakim/issues/1137)).
- **Enrichment part keys** come from every word suffix of the supplier code, and stale alias brand keys (REINZ, AVACLEVERCHOICE) are rewritten; Trodo search strips the label or master brand prefix ([#1141](https://github.com/aokcuoglu/getirbakim/pull/1141), [#1117](https://github.com/aokcuoglu/getirbakim/issues/1117)).
- **Known placeholder images** are denylisted at display, import and cleanup ([#1147](https://github.com/aokcuoglu/getirbakim/pull/1147)).
- **SQL brand and part keys fold diacritics** like the TypeScript normaliser (LEMFÖRDER → LEMFORDER); changed stored keys are rewritten once ([#1162](https://github.com/aokcuoglu/getirbakim/pull/1162), [#1139](https://github.com/aokcuoglu/getirbakim/issues/1139)).

### Changed
- **Logos re-encoded to 2× display size:** vehicle 1,495 KB → 701 KB, manufacturer 300 KB → 208 KB; new imports are fitted unless that would grow the file; a stale `?v=` on `/api/manufacturer-logos` serves current bytes instead of 404 ([#1159](https://github.com/aokcuoglu/getirbakim/pull/1159), [#1029](https://github.com/aokcuoglu/getirbakim/issues/1029)).
- Storefront performance: per-page shell HTML trimmed ([#1161](https://github.com/aokcuoglu/getirbakim/pull/1161)), listing and home cards read by id array ([#1157](https://github.com/aokcuoglu/getirbakim/pull/1157)), off-page home carousel images deferred ([#1143](https://github.com/aokcuoglu/getirbakim/pull/1143)), named listing markup classes and an HTML budget probe ([#1132](https://github.com/aokcuoglu/getirbakim/pull/1132)); raw storefront buttons moved onto `storeButton` ([#1131](https://github.com/aokcuoglu/getirbakim/pull/1131)).
- Privacy and KVKK texts cover orders, payments and the address book ([#1128](https://github.com/aokcuoglu/getirbakim/pull/1128)).

### Deploy and operations
- **`db:setup` runs first** (`release-aws`). Before the schema transaction, short constraint swaps widen `supplier_price_anomalies.kind` (`offer-outlier`) and `commerce_order_emails.kind` (`shipped`, `cancelled`, `refunded`); without them ship/cancel/refund steps fail. Also: partner return tables and column ([#1150](https://github.com/aokcuoglu/getirbakim/pull/1150), SHARE ROW EXCLUSIVE once on `commerce_orders`, `accounts`, `commerce_order_items`), partner discount column ([#1138](https://github.com/aokcuoglu/getirbakim/pull/1138)), `enrichment_supplier_part_keys()` and the alias backfill ([#1141](https://github.com/aokcuoglu/getirbakim/pull/1141)); diacritic-folding key functions, rewriting only changed `enrichment_search_products` keys ([#1162](https://github.com/aokcuoglu/getirbakim/pull/1162)).
- **Before release:** add `ORDER_LINK_SIGNING_SECRET` to the AWS app task environment (infra), otherwise the signed guest link stays off. Status emails need the mail transport (SES production access still pending).
- **After release:** set BakımX's discount on `/yonetim/partnerler`; tell BakımX that contract v2.1 adds the returns endpoint.
- **Separately approved data steps:** `npm run enrichment:placeholders -- clean --apply` then `storefront:sync` ([#1147](https://github.com/aokcuoglu/getirbakim/pull/1147)); `npm run logos:reencode -- db --apply` then `storefront:sync` ([#1159](https://github.com/aokcuoglu/getirbakim/pull/1159)). Storefront sync run-prefix mode needs getirbakim-infra#9 first.
- The KVKK text says the AWS standard contract is signed and notified; that must actually be done by the owner ([#1128](https://github.com/aokcuoglu/getirbakim/pull/1128)). Vehicle oil specs are unchanged.

## v0.35.0 — 2026-11-21

Release of `dev` since v0.34.0 (3 pull requests): BakımX partner search ranks the parts fitting the work-order vehicle from every match, a per-partner order intake switch and order email state with resend in the admin. Not deployed by this release; AWS production is released separately through `release-aws.yml`.

### Added
- **Per-partner order intake switch** on `/yonetim/partnerler`: a paused partner's `POST /order-quotes` and `POST /orders` answer `503 ORDER_INTAKE_PAUSED`; reads, cancels and idempotent replays keep working; checked again under the partner's order lock ([#1113](https://github.com/aokcuoglu/getirbakim/pull/1113)).
- **Order email state and resend** on `/yonetim/siparisler` ([#1116](https://github.com/aokcuoglu/getirbakim/pull/1116)).

### Fixed
- **Partner search vehicle fits from the whole match set:** guaranteed fits are taken from every search match (the storefront garage-lead intersection; a fit on a grouped secondary offer counts for its product) and listed first; production example `yağ filtresi` + Golf 1.6 TDI returned no fitting row before ([#1120](https://github.com/aokcuoglu/getirbakim/pull/1120), [#1119](https://github.com/aokcuoglu/getirbakim/issues/1119)).
- Codes prefixed with a multi-word brand name (VICTOR REINZ) match ([#1118](https://github.com/aokcuoglu/getirbakim/pull/1118); shipped in v0.34.0, missing from its notes).

### Deploy and operations
- **`db:setup` runs first** (`release-aws`): `partner_settings.order_intake_paused_at/by` ([#1113](https://github.com/aokcuoglu/getirbakim/pull/1113)) and `commerce_order_emails.requeued_at/by` ([#1116](https://github.com/aokcuoglu/getirbakim/pull/1116)); nullable, no backfill; the FKs take SHARE ROW EXCLUSIVE on `accounts` once.
- Resend needs the mail transport (SES production access is still pending). Vehicle oil specs are unchanged.

## v0.34.0 — 2026-11-20

Release of `dev` since v0.33.0 (14 pull requests): GetirBakım search inside BakımX work orders (fitting parts first, correct limits, caching, per-partner rate limit), Dinamik price-only parts as indexable unavailable pages and an enrichment tier, a new home hero, a compact cookie bar, a storefront button scale and enrichment worker fixes. Not deployed by this release; AWS production is released separately through `release-aws.yml`.

### Added
- **Partner product search for BakımX** (contract 1.3, `docs/partner-products-contract.md`): ranked over-fetch with `limit` up to 30 and exact part/OEM matches beyond rank 24; with `vehicleTypeId` fitting parts come first (guaranteed → likely → unknown, nothing filtered) and a new `fitmentLevel` field; 10-min ranked-id cache and 30 s answer cache ([#1100](https://github.com/aokcuoglu/getirbakim/pull/1100), [#1093](https://github.com/aokcuoglu/getirbakim/issues/1093)).
- **Dinamik price-list-only parts as product pages:** Dinamik codes without a stock-list row that carry an enrichment matched to their code and brand and a category with a Turkish label become unavailable cards named after that category ("Stok bilgisi bekleniyor", "Gelince haber ver", no price). Unlike other unavailable cards they are indexed and listed in the sitemap and IndexNow; never in the merchant feed, never orderable. Kept in `storefront_price_only_items` by `storefront_price_only_refresh()` ([#1068](https://github.com/aokcuoglu/getirbakim/issues/1068)).
- **Dinamik price-list-only codes as an enrichment tier:** spareto and parts2world give a configurable share of their pending pass (`--price-only-share` / `ENRICHMENT_PRICE_ONLY_SHARE`, default 0) to unlinked Dinamik codes without a stock-list row: spareto for brands enabled in `enrichment_price_only_brands`, parts2world for every brand matched to an archived article. New `enrichment:price-only` CLI (`enqueue`, `enable`, `disable`, `status`) and a progress card on `/yonetim/urun-verileri` → Kaynaklar ([#1075](https://github.com/aokcuoglu/getirbakim/issues/1075)).
- **Sticky phone header** with a compact search row ([#1109](https://github.com/aokcuoglu/getirbakim/pull/1109)).
- **Home hero** with a value proposition, trust line and static cards ([#1106](https://github.com/aokcuoglu/getirbakim/pull/1106)).
- **Compact cookie consent bar** that keeps the first screen visible ([#1092](https://github.com/aokcuoglu/getirbakim/pull/1092)).

### Changed
- **Storefront button scale:** one `storeButton({intent, size})` scale (44px minimum touch targets, one primary blue, visible focus outline, `--control-border` token) and larger footer controls ([#1101](https://github.com/aokcuoglu/getirbakim/pull/1101)).
- **Partner rate limit:** requests with a valid partner key are limited per partner (products 600/min, orders 300/min per task); the per-address limit (120 / 60) now counts failed key checks only, and an address over it gets 429 before the key check. BakımX sends every workshop's requests from one address ([#1100](https://github.com/aokcuoglu/getirbakim/pull/1100)).
- **`db:setup` lock window shorter:** `ANALYZE` and `refresh_search_vocabulary()` run after COMMIT (`scripts/setup-maintenance.ts`, ~40 s), per-file timing / lock-window log line, `--dry-run` ([#1112](https://github.com/aokcuoglu/getirbakim/pull/1112)).
- Price-only cards are searched through their own indexes (columns/indexes, view split; search fields filled on refresh) ([#1104](https://github.com/aokcuoglu/getirbakim/pull/1104)).
- Second parts2world collect worker through the egress proxy ([#1083](https://github.com/aokcuoglu/getirbakim/pull/1083)); explicit agent tool lists and English agent prompts ([#1080](https://github.com/aokcuoglu/getirbakim/pull/1080), [#1087](https://github.com/aokcuoglu/getirbakim/pull/1087)).

### Fixed
- spareto product photos served as `images_webp` are read ([#1078](https://github.com/aokcuoglu/getirbakim/pull/1078)); parts2world workers skip each other's tried rows ([#1095](https://github.com/aokcuoglu/getirbakim/pull/1095)).

### Deploy and operations
- **`db:setup` is required and runs first** (`release-aws` does it); the view replacements follow the outermost-first lock order of #1046.
- `db:setup` creates `storefront_price_only_items` and `storefront_price_only_runs` (first run only: `SHARE ROW EXCLUSIVE` on `supplier_items` for its foreign key until setup commits, as for earlier tables referencing it), replaces `commerce_unavailable_items`, `storefront_catalog_entries` and `storefront_catalog` (new `price_only` column at the end) and fills the list once; the app keeps it current afterwards ([#1068](https://github.com/aokcuoglu/getirbakim/issues/1068)).
- `db:setup` adds the price-only search columns and indexes and splits the price-only view ([#1104](https://github.com/aokcuoglu/getirbakim/pull/1104)); local dev search needs `db:setup` right after merging.
- `db:setup` adds `enrichment_price_only_brands` and the `price_only` value of `enrichment_source_attempts.queue` (guarded; a second run takes no lock). The tier stays off until `enrichment:price-only -- enqueue`, `enrichment:parts2world -- match`, `enable <brands>` and a non-zero share on the local workers (#1075).
- BakımX: `PARTNER_API_KEYS` holds BakımX's key since 2026-11-20 (set in the app secret, tasks restarted); BakımX accepts contract 1.3 (bakimx#756). On key rotation, 120 bad-key calls/min from BakımX's address lock out its valid traffic for that minute.
- Local only: spareto image fill ([#1078](https://github.com/aokcuoglu/getirbakim/pull/1078)), parts2world LaunchAgents restart / proxy worker ([#1083](https://github.com/aokcuoglu/getirbakim/pull/1083), [#1095](https://github.com/aokcuoglu/getirbakim/pull/1095)). Vehicle oil specs are unchanged.

## v0.33.0 — 2026-11-20

Release of `dev` since v0.32.1 (6 pull requests): saved addresses at checkout, order email through Amazon SES, two supplier-sync fixes that kept the Dinamik alarm open and delayed the nightly import, and removal of the unused `vehicle_brands.popular` column. The privacy text update (#1014) is held back (reverted in #1074) until its legal placeholders are filled.

### Added
- **Saved addresses at checkout:** approved service and admin accounts pick a saved delivery or invoice address on `/siparis-olustur` and can save a new one to their address book after a successful order (duplicates and a full book of 10 are skipped; saving never blocks the order) ([#1015](https://github.com/aokcuoglu/getirbakim/pull/1015), [#999](https://github.com/aokcuoglu/getirbakim/issues/999)).
- **Amazon SES mail transport:** `MAIL_TRANSPORT=ses` sends order emails through the SES v2 API with the ECS task role (no SMTP credentials); region from `SES_REGION` / `AWS_REGION` ([#1064](https://github.com/aokcuoglu/getirbakim/pull/1064), [#1062](https://github.com/aokcuoglu/getirbakim/issues/1062)).

### Fixed
- **Supplier quality guard on small lists:** a rise of more than 10 points in missing stock/price now also needs at least 5 products to lose that data; 27-product Dinamik lists losing 3 stock rows were rejected every night and kept the supplier-sync alarm open ([#1067](https://github.com/aokcuoglu/getirbakim/pull/1067), [#1066](https://github.com/aokcuoglu/getirbakim/issues/1066)).
- **Dinamik circuit breaker per brand:** one brand's HTTP 5xx or timeout (HELLA `getStockList` 500) no longer skips every remaining Dinamik brand in the tick; the breaker opens after 3 consecutive upstream failures, or immediately on 401/403, config or busy ([#1072](https://github.com/aokcuoglu/getirbakim/pull/1072), [#1071](https://github.com/aokcuoglu/getirbakim/issues/1071)).
- Signed-in accounts without a service discount are no longer told to order without signing up at checkout ([#1070](https://github.com/aokcuoglu/getirbakim/pull/1070)).

### Changed
- `vehicle_brands.popular` dropped (unused since #949; guarded `DO` block, runs once) ([#1026](https://github.com/aokcuoglu/getirbakim/pull/1026), [#944](https://github.com/aokcuoglu/getirbakim/issues/944)). Safe because v0.32.x, live on AWS, no longer reads the column.

### Deploy and operations
- `db:setup` drops `vehicle_brands.popular` once; no other schema change. Vehicle oil specs are unchanged.
- SES: `MAIL_TRANSPORT`, `MAIL_FROM`, `MAIL_REPLY_TO` app secret keys are wired by getirbakim-infra#7 and present in the app secret.
- Geliver sync is enabled with this release (`PRODUCTION_GELIVER_SYNC_ENABLED=true` in the GitHub variables and the operator `.env`).
- Release with `gh workflow run release-aws.yml --ref main -f version=0.33.0`.

## v0.32.1 — 2026-11-20

Patch release of `dev` since v0.32.0 (1 pull request): CI runner selection and an AWS release without the GitHub `production` environment, so the repository can go private on GitHub Free. Application code is unchanged. Not deployed by this release; AWS production is released separately through `release-aws.yml`.

### Changed
- **CI runner selectable** with the repository variable `CI_RUNS_ON` (unset: GitHub-hosted `ubuntu-24.04`); Postgres starts with `docker run` on a free localhost port and is always removed; Mac runner setup in `scripts/ci/mac-runner-setup.sh` and `docs/ci-mac-runner.md` ([#1053](https://github.com/aokcuoglu/getirbakim/pull/1053), [#1047](https://github.com/aokcuoglu/getirbakim/issues/1047)).
- **`release-aws.yml` without the `production` environment:** started with `-f version=<package.json version>`; a guard job (main, owner as actor and triggering actor, matching version) and the same branch/actor check as the first step of the release job stop everything before AWS ([#1053](https://github.com/aokcuoglu/getirbakim/pull/1053)).

### Deploy and operations
- Done before this release: getirbakim-infra#6 (release role trusts `release-aws.yml` on main via `job_workflow_ref`), repository OIDC subject template (`repo`, `context`, `job_workflow_ref`), release variables and `INFRA_DEPLOY_KEY` at repository level.
- Release with `gh workflow run release-aws.yml --ref main -f version=0.32.1`. After it succeeds: the repository can go private, then register the Mac runner and set `CI_RUNS_ON` (`docs/ci-mac-runner.md`); afterwards drop the environment subjects from the release role trust.
- No schema change; `db:setup` is a no-op. Vehicle oil specs are unchanged.

## v0.32.0 — 2026-11-20

Release of `dev` since v0.31.0 (13 pull requests). Unblocks the AWS release: v0.31.0's `db:setup` deadlocked with live storefront reads, so v0.31.0 never reached production and ships to AWS with this version. Also: order confirmation email, partner invoiced-mark correction, multi-window Turkish type-name search, single-row supplier currency anomalies kept out of pricing.

### Added
- **Order confirmation email** after payment, logged per order ([#1033](https://github.com/aokcuoglu/getirbakim/pull/1033)); sent only once SMTP is configured (see below).
- **Partner invoices:** correct or undo an invoiced mark from `/yonetim` ([#1031](https://github.com/aokcuoglu/getirbakim/pull/1031)); server reasons shown in the invoice dialogs ([#1044](https://github.com/aokcuoglu/getirbakim/pull/1044)).
- **Search:** several Turkish type-name windows translated together, with their first-page share recorded ([#1032](https://github.com/aokcuoglu/getirbakim/pull/1032)).
- **Suppliers:** single-row currency anomalies kept out of pricing ([#1052](https://github.com/aokcuoglu/getirbakim/pull/1052)).
- **Platform:** the production DB tunnel defaults to a read-only role ([#1041](https://github.com/aokcuoglu/getirbakim/pull/1041)); it exits 0 when its task is stopped ([#1051](https://github.com/aokcuoglu/getirbakim/pull/1051)).

### Changed
- **Performance:** header sheets, account panel and cookie settings load on first intent ([#1040](https://github.com/aokcuoglu/getirbakim/pull/1040)).
- Legacy unconfirmed stock label removed ([#1025](https://github.com/aokcuoglu/getirbakim/pull/1025)); GA4 purchase value excludes the installment fee (docs, [#1024](https://github.com/aokcuoglu/getirbakim/pull/1024)).

### Fixed
- - **`db:setup` no longer deadlocks with storefront reads when nested views change** ([#1046](https://github.com/aokcuoglu/getirbakim/issues/1046)): v0.31.0's `release-aws` failed all 6 attempts with 40P01 because setup replaced `commerce_catalog_entries` before `storefront_catalog_entries` while storefront queries lock them outer first. A view replace or an ALTER TABLE now first locks the views that read it, outermost first (`setup_lock_dependent_views`, base tables untouched); a no-op run still takes no locks. Dependent views the setup role cannot alter are skipped with a NOTICE instead of failing. `supplier_items_brand_label_idx` is built `CONCURRENTLY` before the schema transaction (an INVALID leftover is rebuilt; 40P01/55P03 retried 3 times, progress logged); the build waits for every open transaction that could still see `supplier_items`, so a long-running transaction delays `db:setup` (it does not block reads or writes). ([#1055](https://github.com/aokcuoglu/getirbakim/pull/1055))
- Mobile category sheet footer shows the session ([#1045](https://github.com/aokcuoglu/getirbakim/pull/1045)).

### Deploy and operations
- **Includes v0.31.0's deploy steps** (v0.31.0 was never released to AWS): `db:setup` before the new code, environment keys and CloudFront changes. The 12 new app secret keys (Geliver, partner orders, tags), the `geliver-sync` schedule (off) and CloudFront viewer headers are in getirbakim-infra#4; Geliver token, mode `live`, webhook secret, partner quote secret and the 100 TL default partner limit are set; the Geliver webhook is registered.
- `db:setup` builds `supplier_items_brand_label_idx` `CONCURRENTLY` before its transaction; watch the `release-aws` log for "Built index" and no "hit a lock conflict" retries. Follow-up: #1054.
- **After deploy:** refresh Başbuğ (or the BMW group) once from the panel so the new currency-anomaly table is filled ([#1052](https://github.com/aokcuoglu/getirbakim/pull/1052)); run the Geliver webhook test; enable `PRODUCTION_GELIVER_SYNC_ENABLED` once Geliver is live.
- **Order email ([#1033](https://github.com/aokcuoglu/getirbakim/pull/1033)):** until `MAIL_TRANSPORT=smtp`, `MAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` reach the task (SES domain verification, port 587 egress), each order logs a `skipped` row.
- Read-only tunnel role: create once on production per `docs/aws-db-tunnel.md` ([#1041](https://github.com/aokcuoglu/getirbakim/pull/1041)).
- Vehicle oil specs are unchanged. Local: `npm run db:setup` after merging.

## v0.31.0 — 2026-11-19

Release of `dev` since v0.30.0 (43 pull requests): separate invoice address and account address book, Turkish names and Turkish search for English-named supplier products, Yurtiçi labels through Geliver, partner orders, Google Ads / Meta Pixel behind consent, faster brand and listing pages, lighter storefront and lock-free `db:setup`. Not deployed by this release; AWS production is released separately through `release-aws.yml`.

### Added
- **Checkout:** separate invoice address ([#982](https://github.com/aokcuoglu/getirbakim/pull/982)); VKN check digit validation ([#936](https://github.com/aokcuoglu/getirbakim/pull/936)); the order line and agreement carry the product name the cart shows ([#996](https://github.com/aokcuoglu/getirbakim/pull/996)).
- **Account address book** under `/hesap/adresler` for approved service and admin accounts (max 10, default delivery/invoice), prefilling checkout ([#1005](https://github.com/aokcuoglu/getirbakim/pull/1005)).
- **Turkish names for English supplier type names** on cards, product pages, cart and feeds; slugs follow, old URLs 308 + IndexNow ([#958](https://github.com/aokcuoglu/getirbakim/pull/958)).
- **Search:** Turkish queries find English-named supplier products ([#970](https://github.com/aokcuoglu/getirbakim/pull/970)), exact single-word type names ([#976](https://github.com/aokcuoglu/getirbakim/pull/976)), Turkish-name ranking and suffixed forms ([#998](https://github.com/aokcuoglu/getirbakim/pull/998)), Turkish type-ahead suggestions ([#1016](https://github.com/aokcuoglu/getirbakim/pull/1016)).
- **Shipping:** Yurtiçi labels through Geliver with webhook tracking ([#980](https://github.com/aokcuoglu/getirbakim/pull/980), [#984](https://github.com/aokcuoglu/getirbakim/pull/984)) and a periodic sync for missed webhooks ([#1003](https://github.com/aokcuoglu/getirbakim/pull/1003)).
- **Partner (BakımX) orders:** quotes and on-account orders ([#1004](https://github.com/aokcuoglu/getirbakim/pull/1004)), cancellation and admin cancel requests ([#1013](https://github.com/aokcuoglu/getirbakim/pull/1013)), credit limits, exposure and invoiced marks ([#1019](https://github.com/aokcuoglu/getirbakim/pull/1019)).
- **Google Ads conversion and Meta Pixel** behind the marketing consent ([#972](https://github.com/aokcuoglu/getirbakim/pull/972)).
- **Platform:** Session Manager tunnel to the production database ([#938](https://github.com/aokcuoglu/getirbakim/pull/938)); parts2world type dictionary through the egress proxy ([#948](https://github.com/aokcuoglu/getirbakim/pull/948)).

### Changed
- **Performance:** manufacturer/brand listings through a brand label index ([#961](https://github.com/aokcuoglu/getirbakim/pull/961)); property facet driven from small listing scopes ([#997](https://github.com/aokcuoglu/getirbakim/pull/997)); enrichment queue, run selection, requeue and status read `enrichment_product_states` ([#941](https://github.com/aokcuoglu/getirbakim/pull/941), [#947](https://github.com/aokcuoglu/getirbakim/pull/947)).
- **Storefront weight:** product fitment capped at 20 groups with the rest loaded on demand from a compressed, cacheable API ([#973](https://github.com/aokcuoglu/getirbakim/pull/973), [#1000](https://github.com/aokcuoglu/getirbakim/pull/1000), [#1012](https://github.com/aokcuoglu/getirbakim/pull/1012)); home classes moved to the stylesheet ([#995](https://github.com/aokcuoglu/getirbakim/pull/995)); zod kept out of the storefront bundle and the listing card CSS folded into the main stylesheet ([#1020](https://github.com/aokcuoglu/getirbakim/pull/1020)).
- **`db:setup` takes no blocking locks on a second run:** unchanged constraints, columns, views, indexes and triggers are skipped ([#959](https://github.com/aokcuoglu/getirbakim/pull/959), [#971](https://github.com/aokcuoglu/getirbakim/pull/971), [#992](https://github.com/aokcuoglu/getirbakim/pull/992), [#1011](https://github.com/aokcuoglu/getirbakim/pull/1011)); scripts and the bundle import check the schema instead of applying DDL ([#937](https://github.com/aokcuoglu/getirbakim/pull/937), [#943](https://github.com/aokcuoglu/getirbakim/pull/943)).
- Popular vehicle makes from a single source ([#945](https://github.com/aokcuoglu/getirbakim/pull/945)); `vehicle_brands.popular` no longer read or written ([#949](https://github.com/aokcuoglu/getirbakim/pull/949)); safe-area insets with `viewport-fit=cover` ([#942](https://github.com/aokcuoglu/getirbakim/pull/942)); dead listing CSS removed ([#935](https://github.com/aokcuoglu/getirbakim/pull/935)); VPS storefront sync target removed ([#991](https://github.com/aokcuoglu/getirbakim/pull/991)).

### Fixed
- Header search type selector visible between 600 and 850px ([#983](https://github.com/aokcuoglu/getirbakim/pull/983)); catalog toolbar no longer overflows at 768px ([#990](https://github.com/aokcuoglu/getirbakim/pull/990)); home hero flush under the header ([#978](https://github.com/aokcuoglu/getirbakim/pull/978)).
- Tests: `pg_trgm` created in `public` before isolated schemas ([#988](https://github.com/aokcuoglu/getirbakim/pull/988)); Geliver webhook verification notes ([#1001](https://github.com/aokcuoglu/getirbakim/pull/1001)).

### Deploy and operations
- **`db:setup` is required and must run before the new code:** invoice address columns ([#982](https://github.com/aokcuoglu/getirbakim/pull/982)), `account_addresses` ([#1005](https://github.com/aokcuoglu/getirbakim/pull/1005)), `brand_label` view column and indexes ([#961](https://github.com/aokcuoglu/getirbakim/pull/961)), Geliver shipments ([#980](https://github.com/aokcuoglu/getirbakim/pull/980)), partner order columns ([#1004](https://github.com/aokcuoglu/getirbakim/pull/1004), [#1013](https://github.com/aokcuoglu/getirbakim/pull/1013), [#1019](https://github.com/aokcuoglu/getirbakim/pull/1019)); `release-aws` runs it first. First run takes short locks on `commerce_orders` and `accounts` (partner columns, address book FK); later runs are lock-free.
- **Brand label index ([#961](https://github.com/aokcuoglu/getirbakim/pull/961)):** created inside `db:setup` it holds a SHARE lock on `supplier_items` while catalog views change in the same transaction (est. 20–60 s on RDS). Recommended before deploy: `CREATE INDEX CONCURRENTLY IF NOT EXISTS supplier_items_brand_label_idx ON supplier_items(supplier_item_brand(supplier,product_data)); ANALYZE supplier_items;`
- **Environment (partner infra):** Geliver — `GELIVER_API_TOKEN`, `GELIVER_MODE=live`, `GELIVER_WEBHOOK_SECRET`, balance top-up, register the webhook once after go-live, schedule `npm run geliver:sync` every 2–4 h ([#980](https://github.com/aokcuoglu/getirbakim/pull/980), [#1003](https://github.com/aokcuoglu/getirbakim/pull/1003); secret rotation #975). Partner orders — `PARTNER_QUOTE_SIGNING_SECRET`, `PARTNER_ORDER_LIMIT_KURUS`, CloudFront forwards `cloudfront-viewer-address`; send contract v2.0 to BakımX; mark already delivered partner orders "Faturalandı" ([#1004](https://github.com/aokcuoglu/getirbakim/pull/1004), [#1019](https://github.com/aokcuoglu/getirbakim/pull/1019)). Ads/Pixel — `GOOGLE_ADS_ID`, `GOOGLE_ADS_PURCHASE_LABEL`, `META_PIXEL_ID` with this release (consent version 3), Enhanced conversions / Automatic Advanced Matching off ([#972](https://github.com/aokcuoglu/getirbakim/pull/972)).
- **CloudFront:** `/api/product-fitments/*` and `/api/categories` are compressed by the app; forward `Accept-Encoding`; if caching is enabled later, key on the query string and normalized encoding, not cookies (partner note `data/partner/cloudfront-product-fitments-1008.pdf`).
- **Turkish names ([#958](https://github.com/aokcuoglu/getirbakim/pull/958)):** ~4.1k product URLs change; old URLs 308 and IndexNow reports both.
- **Privacy texts:** checkout now stores invoice addresses and the address book stores third-party addresses; the updated privacy/KVKK texts are pending legal review (#1010, not in this release).
- `vehicle_brands.popular` can be dropped in the next release (#944). Vehicle oil specs are unchanged.
- Local only: after `db:setup`, restart the enrichment workers from the current checkout.

## v0.30.0 — 2026-11-17

Release of `dev` since v0.29.0 (41 pull requests): mobile storefront, structured checkout address and TAMI installments, product feed, hidden-OEM data rules, enrichment tombstones and admin tooling. Not deployed by this release; AWS production is released separately through `release-aws.yml`.

### Added
- **Mobile storefront:** consistent header with 44px controls and clean search suggestions ([#895](https://github.com/aokcuoglu/getirbakim/pull/895)); listing with products first, compact grid cards and honest stock/fitment badges ([#901](https://github.com/aokcuoglu/getirbakim/pull/901)); product page sticky purchase bar ([#892](https://github.com/aokcuoglu/getirbakim/pull/892)); cart and checkout with sticky total bar ([#887](https://github.com/aokcuoglu/getirbakim/pull/887)); home and vehicle picker polish ([#906](https://github.com/aokcuoglu/getirbakim/pull/906)); filter bottom sheet with result count and removable chips ([#920](https://github.com/aokcuoglu/getirbakim/pull/920)).
- **Garage-vehicle fits first** on listings and search ([#927](https://github.com/aokcuoglu/getirbakim/pull/927)).
- **Checkout:** structured delivery address (il/ilçe) and invoice details ([#907](https://github.com/aokcuoglu/getirbakim/pull/907)); payment options with installment fee on the TAMI hosted page, off until enabled in the panel ([#897](https://github.com/aokcuoglu/getirbakim/pull/897)); installment payments flagged ([#875](https://github.com/aokcuoglu/getirbakim/pull/875)).
- **Google Merchant / Meta product feed** ([#904](https://github.com/aokcuoglu/getirbakim/pull/904)).
- **Content:** guide section, real FAQ and expanded about page ([#863](https://github.com/aokcuoglu/getirbakim/pull/863)); founding year on the about page and Organization JSON-LD ([#872](https://github.com/aokcuoglu/getirbakim/pull/872)).
- **Hidden supplier OEM:** no longer forms OEM equivalents ([#868](https://github.com/aokcuoglu/getirbakim/pull/868)) and OEM-matched enrichment (fitments, specs, images, category placement) is ignored while hidden ([#903](https://github.com/aokcuoglu/getirbakim/pull/903), [#930](https://github.com/aokcuoglu/getirbakim/pull/930)).
- **Enrichment tombstones:** locally deleted enrichments are removed on AWS by the storefront sync ([#889](https://github.com/aokcuoglu/getirbakim/pull/889)).
- **Categories:** spareto via the Trodo tree ([#853](https://github.com/aokcuoglu/getirbakim/pull/853)), parts2world via TecDoc part type ([#854](https://github.com/aokcuoglu/getirbakim/pull/854)), held backfills released in one batch ([#856](https://github.com/aokcuoglu/getirbakim/pull/856)), curated part-type aliases and manual mappings ([#867](https://github.com/aokcuoglu/getirbakim/pull/867)).
- **Admin:** manual product list price, discount and stock editing ([#891](https://github.com/aokcuoglu/getirbakim/pull/891)); all manual lists in one bulk CSV ([#905](https://github.com/aokcuoglu/getirbakim/pull/905)); paginated bulk CSV drafts ([#874](https://github.com/aokcuoglu/getirbakim/pull/874)); list price and discount columns in the xlsx template ([#864](https://github.com/aokcuoglu/getirbakim/pull/864)); partial fitment copy by model/brand with a 1000 decision limit ([#890](https://github.com/aokcuoglu/getirbakim/pull/890)); grouped/paged fitment history with one-step undo of a bulk add or copy ([#870](https://github.com/aokcuoglu/getirbakim/pull/870)); price ratio and pack hints on suffix candidates ([#919](https://github.com/aokcuoglu/getirbakim/pull/919)).

### Changed
- Listing pages show 24 products ([#862](https://github.com/aokcuoglu/getirbakim/pull/862)).
- Live checkout check: refuses sold-out or repriced lines, bounded Dinamik check, judged by sale price with a shared sale-price formula ([#866](https://github.com/aokcuoglu/getirbakim/pull/866), [#885](https://github.com/aokcuoglu/getirbakim/pull/885), [#926](https://github.com/aokcuoglu/getirbakim/pull/926)).
- Supplier sync: a list that only adds products without stock/price rows is no longer rejected ([#858](https://github.com/aokcuoglu/getirbakim/pull/858)); a daily list's quality rejection waits for its next daily run and alarms once ([#917](https://github.com/aokcuoglu/getirbakim/pull/917)).
- Enrichment worker startup and pending selection no longer block `/yonetim/urun-verileri` ([#928](https://github.com/aokcuoglu/getirbakim/pull/928)); matcher locks scoped per schema ([#859](https://github.com/aokcuoglu/getirbakim/pull/859)).

### Fixed
- Storefront export retries media reads on local MinIO clock skew ([#909](https://github.com/aokcuoglu/getirbakim/pull/909)).
- Model years in the fitment copy picker; brand named once in product titles ([#896](https://github.com/aokcuoglu/getirbakim/pull/896)).
- Tests and docs: Dinamik budget test clock ([#922](https://github.com/aokcuoglu/getirbakim/pull/922)), TopluMalzemeAra findings ([#918](https://github.com/aokcuoglu/getirbakim/pull/918)), suffix second-signal measurement ([#900](https://github.com/aokcuoglu/getirbakim/pull/900)).

### Deploy and operations
- **`db:setup` is required and must run before the new code** (columns for [#907](https://github.com/aokcuoglu/getirbakim/pull/907) / [#897](https://github.com/aokcuoglu/getirbakim/pull/897), views for [#901](https://github.com/aokcuoglu/getirbakim/pull/901) / [#903](https://github.com/aokcuoglu/getirbakim/pull/903) / [#930](https://github.com/aokcuoglu/getirbakim/pull/930), tombstone table and triggers for [#889](https://github.com/aokcuoglu/getirbakim/pull/889)); `release-aws` runs it first. Vehicle oil specs are unchanged.
- **Hidden OEM ([#903](https://github.com/aokcuoglu/getirbakim/pull/903)) applies retroactively:** products whose supplier OEM is already hidden on AWS lose OEM-matched fitments/specs/images/category placement unless another valid source exists.
- **Tombstones ([#889](https://github.com/aokcuoglu/getirbakim/pull/889)):** deletions sent before this release are applied by the first storefront sync after it. Check `npm run storefront:sync -- --dry-run` (`tombstones`); the cap is 1000 (`--max-deletions`).
- **Installments ([#897](https://github.com/aokcuoglu/getirbakim/pull/897)):** stay off until enabled in the panel; finish the legal text (#893) first.
- **Product feed ([#904](https://github.com/aokcuoglu/getirbakim/pull/904)):** needs operations env (`APP_ENV`, `SITE_URL`, `S3_BUCKET`, `S3_REGION`), IAM on `feeds/*`, CloudFront `/feeds/*`, WAF allowance for Merchant Center / `facebookexternalhit`, and a 4×/day schedule; first run with `--dry-run`. Merchant Center domain claim, shipping and return policy at account level.
- Local only: after `db:setup`, restart the enrichment workers from the current checkout (they re-apply `db/enrichment-products.sql`); category backfills of [#853](https://github.com/aokcuoglu/getirbakim/pull/853) / [#854](https://github.com/aokcuoglu/getirbakim/pull/854) / [#856](https://github.com/aokcuoglu/getirbakim/pull/856) are released locally on a chosen night and reach AWS through `storefront:sync`.

## v0.29.0 — 2026-11-16

Release of `dev` since v0.28.0 (31 pull requests): search synonyms and analytics, manual bulk CSV and admin tooling. Not deployed by this release; AWS production is released separately through `release-aws.yml`.

### Added
- **Search synonyms:** auto-parts synonym groups and multi-word synonyms ([#820](https://github.com/aokcuoglu/getirbakim/pull/820)); search analytics and admin-managed synonyms at `/yonetim/arama` ([#827](https://github.com/aokcuoglu/getirbakim/pull/827)); AI-suggested synonyms with an approval queue ([#835](https://github.com/aokcuoglu/getirbakim/pull/835)); reviewed AI synonym groups and Turkish consonant softening ([#847](https://github.com/aokcuoglu/getirbakim/pull/847)).
- **Manual supplier bulk CSV:** export/import of manual product prices, discounts, margins and stock ([#837](https://github.com/aokcuoglu/getirbakim/pull/837)).
- **Admin tooling:** master brand logos on the product matching page ([#836](https://github.com/aokcuoglu/getirbakim/pull/836)); select a whole model and copy fitments from another product ([#813](https://github.com/aokcuoglu/getirbakim/pull/813)); convert an automatic image into an upload and drag to reorder ([#804](https://github.com/aokcuoglu/getirbakim/pull/804)); hide unlinked source vehicle rows and model-level fitments per product ([#806](https://github.com/aokcuoglu/getirbakim/pull/806)).
- Sticky listing filter sidebar ([#807](https://github.com/aokcuoglu/getirbakim/pull/807)); admin edits and description fitments move sitemap `lastmod` and the IndexNow fingerprint ([#801](https://github.com/aokcuoglu/getirbakim/pull/801)); GA4 `refund` event once for cancelled paid orders ([#799](https://github.com/aokcuoglu/getirbakim/pull/799)).

### Changed
- Checkout: `submitOrder` no longer waits on supplier rows a list import holds ([#828](https://github.com/aokcuoglu/getirbakim/pull/828)); model sitemap caches warmed in the app process ([#797](https://github.com/aokcuoglu/getirbakim/pull/797)).
- Database tests no longer depend on try-locks or the dev server's matcher lock ([#793](https://github.com/aokcuoglu/getirbakim/pull/793), [#830](https://github.com/aokcuoglu/getirbakim/pull/830)).

### Fixed
- Vehicle oil filters read the manual supplier's oil specifications (`Viskozite`, `Onaylar ve normlar`), so approvals such as Renault RN17 match ([#845](https://github.com/aokcuoglu/getirbakim/pull/845)).
- Codes like 5W-40 / 5W40 / 5w 40 match with any separator ([#814](https://github.com/aokcuoglu/getirbakim/pull/814)); synonym suggestions skip what the parser already matches by prefix ([#839](https://github.com/aokcuoglu/getirbakim/pull/839)).
- Master brand name shown instead of the supplier's raw label ([#824](https://github.com/aokcuoglu/getirbakim/pull/824)); Dinamik cost applies dealer discounts and the campaign rate ([#810](https://github.com/aokcuoglu/getirbakim/pull/810)).
- Checkout live-check follow-ups: dropped codes refused, shorter lock wait, per-row Dinamik fallback ([#800](https://github.com/aokcuoglu/getirbakim/pull/800)); GA4 `item_id` is the listing id ([#796](https://github.com/aokcuoglu/getirbakim/pull/796)).
- Storefront header and 600px breakpoint overflows ([#821](https://github.com/aokcuoglu/getirbakim/pull/821), [#833](https://github.com/aokcuoglu/getirbakim/pull/833)); Bakım Robotu link hidden on the phone home header ([#794](https://github.com/aokcuoglu/getirbakim/pull/794)); supplier-neutral note on the admin order page ([#791](https://github.com/aokcuoglu/getirbakim/pull/791)); description fitments keep `derived_at` when unchanged ([#831](https://github.com/aokcuoglu/getirbakim/pull/831)).
- Docs: SEO/GEO playbook and AWS requirements ([#826](https://github.com/aokcuoglu/getirbakim/pull/826)), cookie policy mentions purchase measurement ([#823](https://github.com/aokcuoglu/getirbakim/pull/823)), Dinamik AWS egress IP ([#803](https://github.com/aokcuoglu/getirbakim/pull/803)).

### Deploy and operations
- `db/*.sql`: new idempotent tables and functions (search analytics, synonyms and AI suggestions, manual supplier bulk CSV, fitment/commerce columns); `db:setup` runs as part of the AWS release. Search ranking changed only in functions, no REINDEX. Vehicle oil specs are unchanged.
- **AI synonym suggestions (#835):** add an `ANTHROPIC_API_KEY` (or `OPENAI_API_KEY`) secret to the AWS app; without it the tab shows an info notice.
- **IndexNow (#801):** if live, run `npm run seo:indexnow -- --dry-run --limit=0` as an operations task after the release; if `changed` is large, run `--seed` once.
- v0.28.0's operations notes still apply if both are released together (writable `.next/cache`, `verify:fitment --drift-only`, cookie policy before GA4).

## v0.28.0 — 2026-11-16

Release of `dev` since v0.27.0 (22 pull requests): manufacturer and model × category pages, links from products to model pages, and a faster storefront. Not deployed by this release; AWS production is released separately through `release-aws.yml`.

### Added
- **Manufacturer pages** at `/marka/<slug>` listing every supplier label of a master brand; indexable from 10 products, non-manufacturer groups (orijinal, taiwan, korea…) `noindex`; `manufacturers.xml` sitemap; `/katalog?brand=` 301s to the manufacturer page ([#776](https://github.com/aokcuoglu/getirbakim/pull/776)).
- **Model × category pages** (`/kategori/<kategori>/<marka>/<model>`), a thin-content gate for model, model × category and make × category listings (1–9 products `noindex`, 0 products 404), only non-empty categories on make and model pages, `models.xml` and `model-categories.xml` sitemaps ([#781](https://github.com/aokcuoglu/getirbakim/pull/781)).
- **Links from fitments to model pages**, model summary with image, body types and engine codes, a motorcycle section on make pages, Turkish market names (Egea, Symbol, Clio Symbol, Accent Era, Accent Blue); make listings now include description fitments ([#779](https://github.com/aokcuoglu/getirbakim/pull/779)).
- **Product short description** under the product title, editable in the admin, used in the meta description ([#765](https://github.com/aokcuoglu/getirbakim/pull/765)).
- Admin-entered content (name, description, short description, images, specs, references, added vehicles) counts as an indexing signal ([#768](https://github.com/aokcuoglu/getirbakim/pull/768)).
- Engine-oil filter honours admin specification overrides ([#761](https://github.com/aokcuoglu/getirbakim/pull/761)); equivalent search also matches enrichment OEM numbers ([#753](https://github.com/aokcuoglu/getirbakim/pull/753)); warning before leaving a product tab with unsaved input ([#748](https://github.com/aokcuoglu/getirbakim/pull/748)).
- Cart and checkout funnel events with an exactly-once GA4 `purchase` ([#754](https://github.com/aokcuoglu/getirbakim/pull/754)); per-code Başbuğ checkout check with a marked fallback when a supplier API fails ([#769](https://github.com/aokcuoglu/getirbakim/pull/769)); clearer order detail and payment screens ([#746](https://github.com/aokcuoglu/getirbakim/pull/746)).

### Changed
- Performance: mobile LCP 6.4 s → 1.8 s on the home page and 1.5–1.8 s on category pages (Inter subsets, sized and preloaded hero images, cookie banner rendered on the server) ([#783](https://github.com/aokcuoglu/getirbakim/pull/783)); product and category images through Next image optimization (home images 4.9 MB → 0.14–0.35 MB) ([#772](https://github.com/aokcuoglu/getirbakim/pull/772)); catalog card and header/footer classes moved to component CSS (listings −121 to −144 KB HTML) ([#780](https://github.com/aokcuoglu/getirbakim/pull/780)); price-sorted listings cache their first pages' order ([#779](https://github.com/aokcuoglu/getirbakim/pull/779)).
- Storefront sync rebuilds fitments only for the products in the bundle plus outdated matcher versions; `verify:fitment --drift-only` added ([#762](https://github.com/aokcuoglu/getirbakim/pull/762)).
- Database tests no longer depend on the shared-links try-lock ([#760](https://github.com/aokcuoglu/getirbakim/pull/760)).

### Fixed
- Font-swap layout shift on catalog and category pages; Android Roboto fallback metrics; `/kategori/yag` mobile filter-panel shift ([#756](https://github.com/aokcuoglu/getirbakim/pull/756), [#777](https://github.com/aokcuoglu/getirbakim/pull/777)).
- Cart dialog suggestions no longer offer parts of the same type ([#747](https://github.com/aokcuoglu/getirbakim/pull/747)); TAMI popup returns on local dev ([#745](https://github.com/aokcuoglu/getirbakim/pull/745)).
- Spareto checkpoint streamed so it no longer runs out of memory ([#758](https://github.com/aokcuoglu/getirbakim/pull/758)); deterministic purchase-event test ([#775](https://github.com/aokcuoglu/getirbakim/pull/775)).

### Deploy and operations
- `db/*.sql`: two idempotent nullable columns (`product_overrides.short_description`, #754's commerce column); `db:setup` runs as part of the AWS release as usual. Vehicle oil specs are unchanged.
- **Image optimization (#772):** the app task must have a writable `.next/cache` (no `readonlyRootFilesystem`, or a writable volume/tmpfs); otherwise every image is re-encoded on each request. Watch app CPU/RSS after the release; CloudFront `/_next/image*` behaviour is tracked in #633.
- **Scoped fitment rebuild (#762):** before the first storefront import after this release, run `scripts/verify-product-fitments.ts --drift-only` as an operations task; if it reports drift, run `scripts/rebuild-product-fitments.ts` once without arguments.
- **GA4 (#754):** update the cookie policy (#749) before enabling `GA4_MEASUREMENT_ID` in production.
- New sitemap files `manufacturers.xml`, `models.xml`, `model-categories.xml`; the model sitemaps take seconds on a cold cache — measure on RDS and warm them (#778). Large make/manufacturer pages are slow on a cold cache (#771).
- The cookie banner HTML now depends on the `gb_consent` cookie; if CloudFront ever caches anonymous HTML it must vary on it.

## v0.27.0 — 2026-11-15

Release of `dev` since v0.26.0 (21 pull requests): admin product page tabs, cart suggestions, and a faster storefront, cart and checkout. Not deployed by this release; AWS production is released separately through `release-aws.yml`.

### Added
- **Admin product page in tabs** with equivalent search by part number, supplier code or OEM number ([#710](https://github.com/aokcuoglu/getirbakim/pull/710)).
- **Add a product image from a URL** on the admin product page ([#728](https://github.com/aokcuoglu/getirbakim/pull/728)).
- **Related suggestions in the add-to-cart dialog** and **engine oil suggestions ranked by the vehicle's oil specification** ([#727](https://github.com/aokcuoglu/getirbakim/pull/727), [#732](https://github.com/aokcuoglu/getirbakim/pull/732)).
- Catalog card specifications translated on the server with the product page dictionary ([#726](https://github.com/aokcuoglu/getirbakim/pull/726)).

### Changed
- Performance: cart lines looked up per product with cart/checkout skeletons, order line fitment levels resolved in bulk before the order transaction, order page and checkout no longer wait on TAMI and serial supplier refreshes, cart badge updated on the client, session cookie slid at most every 5 minutes, loading skeletons for orders and garage, category tree loaded on demand with lighter storefront markup ([#720](https://github.com/aokcuoglu/getirbakim/pull/720), [#718](https://github.com/aokcuoglu/getirbakim/pull/718), [#721](https://github.com/aokcuoglu/getirbakim/pull/721), [#731](https://github.com/aokcuoglu/getirbakim/pull/731), [#724](https://github.com/aokcuoglu/getirbakim/pull/724), [#714](https://github.com/aokcuoglu/getirbakim/pull/714), [#734](https://github.com/aokcuoglu/getirbakim/pull/734)).
- Valkey TTL follows `unstable_cache` revalidate ([#695](https://github.com/aokcuoglu/getirbakim/pull/695)).
- One shared enrichment validity gate ([#723](https://github.com/aokcuoglu/getirbakim/pull/723)).
- `release-aws.yml` reads the AWS release configuration from the `production` environment variables ([#730](https://github.com/aokcuoglu/getirbakim/pull/730)).

### Fixed
- Product page: brand and product code shown separately and dropped from the title; specification labels and values translated; one row per label ([#713](https://github.com/aokcuoglu/getirbakim/pull/713), [#701](https://github.com/aokcuoglu/getirbakim/pull/701), [#722](https://github.com/aokcuoglu/getirbakim/pull/722)).
- Catalog sidebar facet values translated and merged ([#717](https://github.com/aokcuoglu/getirbakim/pull/717)).
- Home category rails and card labels follow the admin's category ([#696](https://github.com/aokcuoglu/getirbakim/pull/696)).
- Picking a vehicle keeps the previous one in the garage ([#706](https://github.com/aokcuoglu/getirbakim/pull/706)).

### Deploy and operations
- No `db/*.sql` change since v0.26.0; `db:setup` runs as part of the AWS release as usual. Vehicle oil specs are unchanged.
- Adding an image from a URL (#725) needs HTTP(S) egress from the app task to the internet; without it the admin sees "Adrese ulaşılamadı".
- New required cookie `gb_session_at` (#716, cookie policy updated). During a rolling deploy a user idle for 25–30 minutes may be signed out about 5 minutes early.
- New public `GET /api/categories` (`Cache-Control: public, s-maxage=3600`); `/api/categories` and `/api/*-media` no longer set the session cookie. If CloudFront caches app responses, responses with `Set-Cookie` must never be cached.
- No new secrets or environment variables for the app; the release workflow's configuration lives in the GitHub `production` environment (#730).

## v0.26.0 — 2026-11-15

Release of `dev` since v0.25.0 (52 pull requests): storefront SEO and GEO, per-product editing in the admin, and payments and order handling. Not deployed by this release; AWS production is released separately through `release-aws.yml`.

### Added
- **SEO and GEO foundation**: site-wide metadata (title template, canonicals, icons, site JSON-LD), robots policy with AI crawler rules, `llms.txt` and `noindex` on private pages, Product/Offer, BreadcrumbList and ItemList structured data, indexing supplier products only with minimum content, primary product image as the share image ([#651](https://github.com/aokcuoglu/getirbakim/pull/651), [#648](https://github.com/aokcuoglu/getirbakim/pull/648), [#657](https://github.com/aokcuoglu/getirbakim/pull/657), [#665](https://github.com/aokcuoglu/getirbakim/pull/665), [#624](https://github.com/aokcuoglu/getirbakim/pull/624)).
- **Readable addresses and names**: Turkish path URLs for category and make pages with 301s; readable product names with search title/description templates; product URLs with a slug before the id (old addresses 308 to the new one) ([#669](https://github.com/aokcuoglu/getirbakim/pull/669), [#679](https://github.com/aokcuoglu/getirbakim/pull/679), [#682](https://github.com/aokcuoglu/getirbakim/pull/682)).
- **Vehicle model landing pages** at `/yedek-parca/<make>/<model>` backed by the `storefront_model_fits` summary table ([#683](https://github.com/aokcuoglu/getirbakim/pull/683)).
- **IndexNow** notifications for changed product URLs and **consent-gated GA4** with catalog e-commerce events ([#671](https://github.com/aokcuoglu/getirbakim/pull/671), [#672](https://github.com/aokcuoglu/getirbakim/pull/672)).
- **Per-product editing in `/yonetim/urunler`**: store name, description, category, visibility and SEO; images (upload, order, hide); OEM, cross-reference and EAN numbers; technical specifications; store brand and part number; hiding the supplier OEM field; vehicle fitments (add/remove); fixed and campaign prices over the supplier formula ([#593](https://github.com/aokcuoglu/getirbakim/pull/593), [#599](https://github.com/aokcuoglu/getirbakim/pull/599), [#613](https://github.com/aokcuoglu/getirbakim/pull/613), [#626](https://github.com/aokcuoglu/getirbakim/pull/626), [#618](https://github.com/aokcuoglu/getirbakim/pull/618), [#652](https://github.com/aokcuoglu/getirbakim/pull/652), [#678](https://github.com/aokcuoglu/getirbakim/pull/678), [#600](https://github.com/aokcuoglu/getirbakim/pull/600)).
- **Payments and orders**: refund and void TAMI payments from the admin, checkout consent with an order-specific contract copy, carrier and tracking on shipment, customer cancellation of unpaid and unconfirmed orders, supplier/warehouse/cost and procurement state per order line ([#629](https://github.com/aokcuoglu/getirbakim/pull/629), [#612](https://github.com/aokcuoglu/getirbakim/pull/612), [#621](https://github.com/aokcuoglu/getirbakim/pull/621), [#670](https://github.com/aokcuoglu/getirbakim/pull/670), [#663](https://github.com/aokcuoglu/getirbakim/pull/663)).
- **Product matching**: bulk merge for reviewed safe suffix patterns, who decided and kind filter in manual decisions, hand-linked offers flagged and filterable in matched groups ([#592](https://github.com/aokcuoglu/getirbakim/pull/592), [#594](https://github.com/aokcuoglu/getirbakim/pull/594), [#610](https://github.com/aokcuoglu/getirbakim/pull/610), [#614](https://github.com/aokcuoglu/getirbakim/pull/614)).
- **Platform**: incremental storefront sync to AWS from the 13 Nov baseline; app version in the footer and admin sidebar and build release/commit in `/api/health`; garbage collection of unreferenced product media ([#572](https://github.com/aokcuoglu/getirbakim/pull/572), [#630](https://github.com/aokcuoglu/getirbakim/pull/630), [#658](https://github.com/aokcuoglu/getirbakim/pull/658), [#632](https://github.com/aokcuoglu/getirbakim/pull/632)).

### Changed
- Performance: indexed enrichment OEM numbers for storefront code search, `/yonetim/urun-verileri` search through indexed id sets, paged vehicle matches in the enrichment dialog, per-offer fitment donor lookups ([#616](https://github.com/aokcuoglu/getirbakim/pull/616), [#625](https://github.com/aokcuoglu/getirbakim/pull/625), [#579](https://github.com/aokcuoglu/getirbakim/pull/579), [#588](https://github.com/aokcuoglu/getirbakim/pull/588)).
- Admin product edits invalidate listing caches across tasks; home rails count admin-uploaded images ([#627](https://github.com/aokcuoglu/getirbakim/pull/627), [#668](https://github.com/aokcuoglu/getirbakim/pull/668)).
- Vehicle make and model names are readable on listing pages, the model page H1 carries the year range, and the garage, vehicle picker and fitment table use the same labels; an admin's product name is shown as written ([#687](https://github.com/aokcuoglu/getirbakim/pull/687), [#688](https://github.com/aokcuoglu/getirbakim/pull/688), [#690](https://github.com/aokcuoglu/getirbakim/pull/690)).

### Fixed
- Sitemap built as a chunked index from the live catalog; admin-hidden products skipped in home rails ([#654](https://github.com/aokcuoglu/getirbakim/pull/654), [#655](https://github.com/aokcuoglu/getirbakim/pull/655)).
- `/bakim-robotu` failing for visitors with a garage vehicle ([#684](https://github.com/aokcuoglu/getirbakim/pull/684)).
- Garage button and fitment messaging follow the selected vehicle ([#681](https://github.com/aokcuoglu/getirbakim/pull/681)).
- Matching: `different` recorded on undo without a prior decision; known different-part patterns skipped in suffix candidates ([#576](https://github.com/aokcuoglu/getirbakim/pull/576), [#590](https://github.com/aokcuoglu/getirbakim/pull/590)).
- Admin: recent fetches table on narrow screens; selected tab and filters kept after refreshing matches ([#577](https://github.com/aokcuoglu/getirbakim/pull/577), [#578](https://github.com/aokcuoglu/getirbakim/pull/578)).

### Maintenance
- Local `db:setup` refuses to run from a branch behind `origin/dev`; reminder to import vehicle oil specs on AWS when the CSV changes; TAMI reconcile schedule and live payment checklist documented ([#601](https://github.com/aokcuoglu/getirbakim/pull/601), [#573](https://github.com/aokcuoglu/getirbakim/pull/573), [#620](https://github.com/aokcuoglu/getirbakim/pull/620)).

### Deploy and operations
- `scripts/setup.ts` (`db:setup`, run by the AWS release) applies every `db/*.sql` idempotently. New this release: product override tables (`product_overrides` with prices and their history, images, references, specifications, fitments), `storefront_model_fits`, `indexnow_urls`, order/payment columns and the `name_overridden` column on the catalog views. The first run creates `storefront_model_fits` and queues one full make/model fitment refresh (~1.8M rows); run it outside a supplier-sync window.
- New optional secrets: `GA4_MEASUREMENT_ID` (empty = no tag), `INDEXNOW_KEY` / `INDEXNOW_MAX_URLS` (empty = IndexNow off). If IndexNow goes live before the product URL change reaches production, run `npm run seo:indexnow -- --seed` once after it does (`docs/indexnow.md`).
- Live TAMI payments need the steps in the payment checklist (#608): reconcile schedule, CloudFront viewer address header, `PAYMENT_RECONCILIATION_SECRET`, `TAMI_CHECKOUT_ENABLED=true`, real shipping fee and free-shipping threshold.
- Vehicle oil specs (`data/vehicle_type_oil_specs.csv`) are unchanged in this release.

## v0.25.0 — 2026-11-14

Release of `dev` since v0.24.0 (63 pull requests): the AWS production runtime, supplier operations in the admin, and review tools for product matching. Not deployed by this release; AWS production is released separately through `release-aws.yml`.

### Added
- **AWS production runtime** and release to AWS from GitHub Actions (`release-aws.yml`, manual `workflow_dispatch` with the `production` environment approval) ([#439](https://github.com/aokcuoglu/getirbakim/pull/439), [#466](https://github.com/aokcuoglu/getirbakim/pull/466)).
- **BakımX partner products API** restored ([#425](https://github.com/aokcuoglu/getirbakim/pull/425)).
- **Supplier operations**: refresh supplier data manually from the supplier pages; supplier feeds judged by data freshness rather than scheduler health ([#463](https://github.com/aokcuoglu/getirbakim/pull/463), [#482](https://github.com/aokcuoglu/getirbakim/pull/482)).
- **Product matching**: automatic matching refresh, merge suggestion for new brands and a pending-brand warning ([#470](https://github.com/aokcuoglu/getirbakim/pull/470)); split a single offer out of a matched group, stale-form guard, and a paged, word-searchable "Elle kararlar" view of manual decisions ([#557](https://github.com/aokcuoglu/getirbakim/pull/557)).
- **Storefront**: admin-decided equivalents on the product page; products without a supplier offer stay visible with a notify-me request ([#477](https://github.com/aokcuoglu/getirbakim/pull/477), [#478](https://github.com/aokcuoglu/getirbakim/pull/478)).
- **Enrichment**: parts2world articles reached through the supplier's OE numbers; Trodo leaves long vehicle lists and parts2world products for last ([#419](https://github.com/aokcuoglu/getirbakim/pull/419), [#428](https://github.com/aokcuoglu/getirbakim/pull/428)).

### Changed
- Bulk "Tümünü birleştir" in product matching accepts only prefix and leading-zero candidates and skips name conflicts, shared and multi-code candidates; suffix candidates need a decision one by one ([#545](https://github.com/aokcuoglu/getirbakim/pull/545)).
- `/yonetim`: one shared layout and route body for supplier pages, breadcrumb in the shell top bar with one page-header pattern, consistent states/badges/formatters, actionable items first on the dashboard, read-first supplier overview, enrichment page in tabs ([#493](https://github.com/aokcuoglu/getirbakim/pull/493), [#525](https://github.com/aokcuoglu/getirbakim/pull/525), [#544](https://github.com/aokcuoglu/getirbakim/pull/544), [#546](https://github.com/aokcuoglu/getirbakim/pull/546), [#552](https://github.com/aokcuoglu/getirbakim/pull/552), [#554](https://github.com/aokcuoglu/getirbakim/pull/554), [#555](https://github.com/aokcuoglu/getirbakim/pull/555)).
- Performance: materialized storefront enrichment links, precomputed make fitments, warm-up of the most visited pages, response compression, lighter admin layout/dashboard/supplier/enrichment/product queries and payloads, storefront chrome only on store routes, and new matching indexes ([#433](https://github.com/aokcuoglu/getirbakim/pull/433), [#447](https://github.com/aokcuoglu/getirbakim/pull/447), [#449](https://github.com/aokcuoglu/getirbakim/pull/449), [#454](https://github.com/aokcuoglu/getirbakim/pull/454), [#456](https://github.com/aokcuoglu/getirbakim/pull/456), [#501](https://github.com/aokcuoglu/getirbakim/pull/501), [#505](https://github.com/aokcuoglu/getirbakim/pull/505), [#506](https://github.com/aokcuoglu/getirbakim/pull/506), [#510](https://github.com/aokcuoglu/getirbakim/pull/510), [#511](https://github.com/aokcuoglu/getirbakim/pull/511), [#513](https://github.com/aokcuoglu/getirbakim/pull/513), [#514](https://github.com/aokcuoglu/getirbakim/pull/514), [#518](https://github.com/aokcuoglu/getirbakim/pull/518), [#522](https://github.com/aokcuoglu/getirbakim/pull/522), [#548](https://github.com/aokcuoglu/getirbakim/pull/548)).

### Fixed
- Sessions are extended while in use ([#468](https://github.com/aokcuoglu/getirbakim/pull/468)).
- Supplier sync: Dinamik duplicate and padded rows, retired Dinamik brands, Başbuğ rows that only fill empty fields, manual item saves no longer wait for a matching run ([#474](https://github.com/aokcuoglu/getirbakim/pull/474), [#492](https://github.com/aokcuoglu/getirbakim/pull/492), [#495](https://github.com/aokcuoglu/getirbakim/pull/495), [#508](https://github.com/aokcuoglu/getirbakim/pull/508), [#528](https://github.com/aokcuoglu/getirbakim/pull/528)).
- Admin: supplier page labels, errors and filters aligned; page-level auth on vehicle oils and prototype-key rejection in list filters; Turkish screen-reader labels; order list state kept after actions and only reserved stock restored on cancel; pricing card actions on narrow screens ([#481](https://github.com/aokcuoglu/getirbakim/pull/481), [#487](https://github.com/aokcuoglu/getirbakim/pull/487), [#488](https://github.com/aokcuoglu/getirbakim/pull/488), [#498](https://github.com/aokcuoglu/getirbakim/pull/498), [#527](https://github.com/aokcuoglu/getirbakim/pull/527), [#519](https://github.com/aokcuoglu/getirbakim/pull/519), [#556](https://github.com/aokcuoglu/getirbakim/pull/556)).
- Matching: a new brand is suggested to the new brand its key extends ([#472](https://github.com/aokcuoglu/getirbakim/pull/472)).
- Enrichment: streamed parts2world checkpoint; OE-matched parts2world products keep vehicles and image only ([#421](https://github.com/aokcuoglu/getirbakim/pull/421), [#423](https://github.com/aokcuoglu/getirbakim/pull/423)).
- Storefront and cutover: bundle products matched by supplier key; warm-up through the listening address; AWS starts with empty transactional tables ([#444](https://github.com/aokcuoglu/getirbakim/pull/444), [#450](https://github.com/aokcuoglu/getirbakim/pull/450), [#458](https://github.com/aokcuoglu/getirbakim/pull/458)).

### Maintenance
- Claude Code agent harness (agents, skills, hooks), Fable planner/reviewer and a strict CI gate before `/ship` merges, deterministic checks once per change; catalog CLI worker test independent of CI speed ([#491](https://github.com/aokcuoglu/getirbakim/pull/491), [#531](https://github.com/aokcuoglu/getirbakim/pull/531), [#533](https://github.com/aokcuoglu/getirbakim/pull/533), [#536](https://github.com/aokcuoglu/getirbakim/pull/536), [#569](https://github.com/aokcuoglu/getirbakim/pull/569)).
- Edge nginx config in the repo with a maintenance mode; cutover runbook and export scripts; workflow docs requiring explicit approval for `main` and manual AWS releases ([#441](https://github.com/aokcuoglu/getirbakim/pull/441), [#445](https://github.com/aokcuoglu/getirbakim/pull/445), [#452](https://github.com/aokcuoglu/getirbakim/pull/452), [#460](https://github.com/aokcuoglu/getirbakim/pull/460), [#464](https://github.com/aokcuoglu/getirbakim/pull/464)).

### Deploy and operations
- `scripts/setup.ts` (`db:setup`, run by the AWS release) applies every `db/*.sql` idempotently, including the new matching functions (`product_split_offer`) and indexes (`product_match_candidates_b_idx`, `product_sources_manual_idx`).
- Supplier sync scheduling on AWS is currently disabled (`SUPPLIER_SCHEDULER=manual`); after the release refresh suppliers manually (one group at a time), then the matching refresh runs with it.
- Pending data decisions kept locally (KORJAP approval, KORJAP↔WAGENBURG equivalents) are to be recreated in production after the release.
- The supplier egress proxy (`SUPPLIER_EGRESS_PROXY`) must be set in AWS Secrets Manager for the Dinamik API.

## v0.24.0 — 2026-11-09

Full release of `dev` (130 pull requests since the v0.22 line forked). It contains the hotfixes of v0.22.1–v0.23.0 in their `dev` form. This is the release for the AWS migration; it was not deployed to Contabo.

### Added
- **Dinamik** as a supplier: brand-scoped stock and price lists, daily brand discovery, nightly full run (Dinamik last in each tick, 10-minute budget), sale at cost × (1 + margin) × (1 + VAT), and a live `getStock` refresh of the cart's Dinamik lines at checkout ([#141](https://github.com/aokcuoglu/getirbakim/pull/141), [#149](https://github.com/aokcuoglu/getirbakim/pull/149), [#157](https://github.com/aokcuoglu/getirbakim/pull/157), [#162](https://github.com/aokcuoglu/getirbakim/pull/162), [#163](https://github.com/aokcuoglu/getirbakim/pull/163)).
- **SETA** as a supplier: scheduled sync, admin page and storefront sale; inactive without `SETA_API_KEY` ([#140](https://github.com/aokcuoglu/getirbakim/pull/140), [#154](https://github.com/aokcuoglu/getirbakim/pull/154), [#171](https://github.com/aokcuoglu/getirbakim/pull/171), [#272](https://github.com/aokcuoglu/getirbakim/pull/272)).
- **Supplier egress proxy**: `SUPPLIER_EGRESS_PROXY` / `SUPPLIER_EGRESS_PROXY_FOR` tunnel the Dinamik API (or other listed suppliers) through the allow-listed VPS proxy over HTTP CONNECT; TLS verification stays end to end, payments never use it. Squid configuration in `infra/squid/` ([#412](https://github.com/aokcuoglu/getirbakim/pull/412), [#414](https://github.com/aokcuoglu/getirbakim/pull/414)).
- **Manual supplier lists**: xlsx template upload for non-API suppliers (lubricants) ([#347](https://github.com/aokcuoglu/getirbakim/pull/347)).
- **Master catalog**: master products with their supplier sources, canonical brands (`brands` + `supplier_brands`), OEM/barcode equivalents, cheapest offer per product, candidate review with manual merge and manual equivalents, name-conflict guard ([#148](https://github.com/aokcuoglu/getirbakim/pull/148), [#161](https://github.com/aokcuoglu/getirbakim/pull/161), [#167](https://github.com/aokcuoglu/getirbakim/pull/167), [#183](https://github.com/aokcuoglu/getirbakim/pull/183), [#191](https://github.com/aokcuoglu/getirbakim/pull/191), [#196](https://github.com/aokcuoglu/getirbakim/pull/196), [#202](https://github.com/aokcuoglu/getirbakim/pull/202), [#203](https://github.com/aokcuoglu/getirbakim/pull/203), [#205](https://github.com/aokcuoglu/getirbakim/pull/205), [#209](https://github.com/aokcuoglu/getirbakim/pull/209), [#219](https://github.com/aokcuoglu/getirbakim/pull/219), [#221](https://github.com/aokcuoglu/getirbakim/pull/221)).
- **Product enrichment** sources and tooling: otoparcasan, spareto and parts2world (TecDoc) next to Trodo, OE-number reach for OE-coded and private-label brands, partial-data recovery and image fill, model-level fitment from supplier descriptions, admin dashboard with per-source progress ([#138](https://github.com/aokcuoglu/getirbakim/pull/138), [#139](https://github.com/aokcuoglu/getirbakim/pull/139), [#197](https://github.com/aokcuoglu/getirbakim/pull/197), [#199](https://github.com/aokcuoglu/getirbakim/pull/199), [#208](https://github.com/aokcuoglu/getirbakim/pull/208), [#213](https://github.com/aokcuoglu/getirbakim/pull/213), [#216](https://github.com/aokcuoglu/getirbakim/pull/216), [#223](https://github.com/aokcuoglu/getirbakim/pull/223), [#225](https://github.com/aokcuoglu/getirbakim/pull/225), [#228](https://github.com/aokcuoglu/getirbakim/pull/228), [#233](https://github.com/aokcuoglu/getirbakim/pull/233), [#237](https://github.com/aokcuoglu/getirbakim/pull/237), [#239](https://github.com/aokcuoglu/getirbakim/pull/239), [#243](https://github.com/aokcuoglu/getirbakim/pull/243), [#246](https://github.com/aokcuoglu/getirbakim/pull/246), [#265](https://github.com/aokcuoglu/getirbakim/pull/265), [#266](https://github.com/aokcuoglu/getirbakim/pull/266), [#273](https://github.com/aokcuoglu/getirbakim/pull/273), [#285](https://github.com/aokcuoglu/getirbakim/pull/285), [#287](https://github.com/aokcuoglu/getirbakim/pull/287), [#297](https://github.com/aokcuoglu/getirbakim/pull/297), [#305](https://github.com/aokcuoglu/getirbakim/pull/305), [#309](https://github.com/aokcuoglu/getirbakim/pull/309), [#312](https://github.com/aokcuoglu/getirbakim/pull/312), [#342](https://github.com/aokcuoglu/getirbakim/pull/342), [#358](https://github.com/aokcuoglu/getirbakim/pull/358), [#360](https://github.com/aokcuoglu/getirbakim/pull/360), [#362](https://github.com/aokcuoglu/getirbakim/pull/362), [#364](https://github.com/aokcuoglu/getirbakim/pull/364), [#366](https://github.com/aokcuoglu/getirbakim/pull/366), [#368](https://github.com/aokcuoglu/getirbakim/pull/368), [#370](https://github.com/aokcuoglu/getirbakim/pull/370), [#372](https://github.com/aokcuoglu/getirbakim/pull/372), [#374](https://github.com/aokcuoglu/getirbakim/pull/374), [#375](https://github.com/aokcuoglu/getirbakim/pull/375), [#377](https://github.com/aokcuoglu/getirbakim/pull/377), [#381](https://github.com/aokcuoglu/getirbakim/pull/381), [#383](https://github.com/aokcuoglu/getirbakim/pull/383), [#385](https://github.com/aokcuoglu/getirbakim/pull/385), [#387](https://github.com/aokcuoglu/getirbakim/pull/387), [#389](https://github.com/aokcuoglu/getirbakim/pull/389), [#391](https://github.com/aokcuoglu/getirbakim/pull/391), [#393](https://github.com/aokcuoglu/getirbakim/pull/393), [#395](https://github.com/aokcuoglu/getirbakim/pull/395), [#397](https://github.com/aokcuoglu/getirbakim/pull/397), [#400](https://github.com/aokcuoglu/getirbakim/pull/400), [#402](https://github.com/aokcuoglu/getirbakim/pull/402), [#404](https://github.com/aokcuoglu/getirbakim/pull/404), [#406](https://github.com/aokcuoglu/getirbakim/pull/406), [#408](https://github.com/aokcuoglu/getirbakim/pull/408), [#410](https://github.com/aokcuoglu/getirbakim/pull/410)).
- **Vehicles**: REPXPERT type specs and transparent type images in the garage sheet, model families in the vehicle picker, engine-oil specs from Trodo/TecRMI with oil filters on oil listings ([#252](https://github.com/aokcuoglu/getirbakim/pull/252), [#260](https://github.com/aokcuoglu/getirbakim/pull/260), [#293](https://github.com/aokcuoglu/getirbakim/pull/293), [#301](https://github.com/aokcuoglu/getirbakim/pull/301), [#310](https://github.com/aokcuoglu/getirbakim/pull/310), [#314](https://github.com/aokcuoglu/getirbakim/pull/314), [#317](https://github.com/aokcuoglu/getirbakim/pull/317), [#318](https://github.com/aokcuoglu/getirbakim/pull/318), [#320](https://github.com/aokcuoglu/getirbakim/pull/320), [#323](https://github.com/aokcuoglu/getirbakim/pull/323), [#324](https://github.com/aokcuoglu/getirbakim/pull/324), [#328](https://github.com/aokcuoglu/getirbakim/pull/328), [#332](https://github.com/aokcuoglu/getirbakim/pull/332), [#334](https://github.com/aokcuoglu/getirbakim/pull/334), [#336](https://github.com/aokcuoglu/getirbakim/pull/336), [#338](https://github.com/aokcuoglu/getirbakim/pull/338), [#340](https://github.com/aokcuoglu/getirbakim/pull/340), [#354](https://github.com/aokcuoglu/getirbakim/pull/354)).
- **Bakım Robotu** maintenance-kit builder with a composed set image and a home carousel banner ([#298](https://github.com/aokcuoglu/getirbakim/pull/298), [#304](https://github.com/aokcuoglu/getirbakim/pull/304), [#306](https://github.com/aokcuoglu/getirbakim/pull/306)).
- **Admin**: `/yonetim` rebuilt on stock shadcn/ui with the IBM Carbon palette; sortable, header-filterable, searchable tables; per-product margin/VAT; brand and category filters on products; supplier detail and pricing modals ([#143](https://github.com/aokcuoglu/getirbakim/pull/143), [#150](https://github.com/aokcuoglu/getirbakim/pull/150), [#153](https://github.com/aokcuoglu/getirbakim/pull/153), [#158](https://github.com/aokcuoglu/getirbakim/pull/158), [#168](https://github.com/aokcuoglu/getirbakim/pull/168), [#169](https://github.com/aokcuoglu/getirbakim/pull/169), [#175](https://github.com/aokcuoglu/getirbakim/pull/175), [#177](https://github.com/aokcuoglu/getirbakim/pull/177), [#181](https://github.com/aokcuoglu/getirbakim/pull/181), [#186](https://github.com/aokcuoglu/getirbakim/pull/186), [#187](https://github.com/aokcuoglu/getirbakim/pull/187), [#189](https://github.com/aokcuoglu/getirbakim/pull/189), [#211](https://github.com/aokcuoglu/getirbakim/pull/211), [#217](https://github.com/aokcuoglu/getirbakim/pull/217), [#292](https://github.com/aokcuoglu/getirbakim/pull/292), [#295](https://github.com/aokcuoglu/getirbakim/pull/295), [#327](https://github.com/aokcuoglu/getirbakim/pull/327), [#330](https://github.com/aokcuoglu/getirbakim/pull/330)).

### Changed
- Engine-oil listings show the viscosity/approval filter buttons (v0.23.0 showed the banner for information only) ([#293](https://github.com/aokcuoglu/getirbakim/pull/293)).
- Listing, category and search pages show 30 products; lighter listing HTML; category filter resolved to ids; part-number indexes for product reference links; cached home picks ([#247](https://github.com/aokcuoglu/getirbakim/pull/247), [#261](https://github.com/aokcuoglu/getirbakim/pull/261), [#267](https://github.com/aokcuoglu/getirbakim/pull/267), [#274](https://github.com/aokcuoglu/getirbakim/pull/274), [#281](https://github.com/aokcuoglu/getirbakim/pull/281)).
- Supplier sync loads snapshots in 2,000-item chunks; operations container 2 GB with a 1.5 GB heap; production Postgres 2 GB / `shared_buffers` 512 MB ([#248](https://github.com/aokcuoglu/getirbakim/pull/248), [#254](https://github.com/aokcuoglu/getirbakim/pull/254), [#278](https://github.com/aokcuoglu/getirbakim/pull/278)).
- Storefront bundles are split into parts that fit production memory ([#379](https://github.com/aokcuoglu/getirbakim/pull/379)).

### Fixed
- Catalog 500s from database pool exhaustion (pool 15 / 10 s, idle-client error listener) ([#235](https://github.com/aokcuoglu/getirbakim/pull/235)).
- Site assets served under `/media/site`; storefront copy presents the site as live with hey@getirbakim.com; unconnected plate lookup removed; return to the original page after re-login ([#229](https://github.com/aokcuoglu/getirbakim/pull/229), [#289](https://github.com/aokcuoglu/getirbakim/pull/289), [#345](https://github.com/aokcuoglu/getirbakim/pull/345), [#351](https://github.com/aokcuoglu/getirbakim/pull/351)).

### Maintenance
- Development, versioning and release policy; deploy workflows run only on explicit request ([#146](https://github.com/aokcuoglu/getirbakim/pull/146)). Lockfile root spec synced for the pinned exceljs ([#349](https://github.com/aokcuoglu/getirbakim/pull/349)).

### Deploy and migration
- `scripts/setup.ts` (run by `deploy-production.sh` before the app starts) applies every `db/*.sql` idempotently, including the rename of the legacy `products` table to `store_products` and the master-catalog, matching, enrichment, vehicle and supplier tables. Run it against the restored v0.23.0 database, then `ANALYZE`.
- After the first supplier runs, build the master catalog once: `node --import tsx scripts/match-products.ts` in the operations container (`refresh_product_matches()`, ~1–2 min). It is not scheduled; re-run it after large supplier changes.
- Dinamik starts with the first scheduler tick (brand list, then brands in 10-minute slices; a full pass takes about two hours of ticks). Outside the VPS set `SUPPLIER_EGRESS_PROXY` (see `infra/squid/README.md`); Başbuğ and TAMI have no IP restriction.
- New optional settings: `SUPPLIER_EGRESS_PROXY`, `SUPPLIER_EGRESS_PROXY_FOR`, `SETA_API_KEY`, `SETA_BASE_URL`, `DINAMIK_TICK_MINUTES`.
- Enrichment data reaches production through `npm run storefront:sync`, which currently ships bundles to the VPS over SSH; it needs a new target after the migration.

## v0.23.0 — 2026-10-21

Scoped port from `dev`; the rest of `dev` is not included.

### Added
- Engine-oil listings (the oil categories, a search for engine oil or an SAE grade) show the garage vehicle's recommended oil: capacity, SAE grades, ACEA/API classes and manufacturer approvals, for 23,251 vehicle types from TecRMI (via Trodo) and the earlier oil-capacity sheet ([#290](https://github.com/aokcuoglu/getirbakim/issues/290), [#315](https://github.com/aokcuoglu/getirbakim/issues/315), [#353](https://github.com/aokcuoglu/getirbakim/issues/353), [#355](https://github.com/aokcuoglu/getirbakim/issues/355)).
- The engine-oil category also lists oils recognised by the grade in their name ([#290](https://github.com/aokcuoglu/getirbakim/issues/290)).
- `db/vehicle-oil-specs.sql` (applied by `db:setup`) and `npm run db:vehicle-oils` load `data/vehicle_type_oil_specs.csv`.

### Notes
- The banner only informs in this release: the viscosity/approval filter buttons are hidden because the storefront lists 12 graded Başbuğ oils and none meets a vehicle's grade and approval together. The `?oil=` filter itself is in place.
- Production's `vehicle_type_oil_specs` was loaded on 2026-10-21 (23,251 rows); no migration step is needed at deploy.

## v0.22.11 — 2026-10-19

Hotfix from `main`; the rest of `dev` is not included.

### Fixed
- The garage sheet no longer shows a licence-plate search that was not connected to any service ([#350](https://github.com/aokcuoglu/getirbakim/issues/350)).

## v0.22.10 — 2026-10-19

Hotfix from `main`; the rest of `dev` is not included.

### Fixed
- Storefront copy no longer describes the site as in development, unpublished or running locally (about, help, compatibility, services, legal pages, auth and empty states); the "Satış Hizmetinin Durumu" alert is removed ([#344](https://github.com/aokcuoglu/getirbakim/issues/344)).
- `hey@getirbakim.com` is published on /iletisim, every legal page's company card, the footer, help, services and the Organization JSON-LD; the seller company details are unchanged ([#344](https://github.com/aokcuoglu/getirbakim/issues/344)).
- Hashed CSS/JS of earlier releases stay served for 14 days from a `next-static` volume, so a page opened just before a deploy no longer renders unstyled ([#344](https://github.com/aokcuoglu/getirbakim/issues/344)).

## v0.22.9 — 2026-10-17

Hotfix from `main`; the rest of `dev` is not included. Deployed together with v0.22.8.

### Changed
- Category, make and search pages show 30 products per page instead of 60; a category page drops from ~1.15 MB to ~0.6–0.8 MB of HTML ([#244](https://github.com/aokcuoglu/getirbakim/issues/244), [#281](https://github.com/aokcuoglu/getirbakim/pull/281)).

## v0.22.8 — 2026-10-17

Hotfix from `main`; the rest of `dev` is not included.

### Performance
- Supplier sync loads each snapshot into the database in 2,000-item chunks instead of one JSON parameter. On a 150,000-item test the old path needed +786 MB RSS and failed under a 256 MB heap (the production crash of #253); the chunked path completes with about +120 MB ([#277](https://github.com/aokcuoglu/getirbakim/issues/277), [#278](https://github.com/aokcuoglu/getirbakim/pull/278)).
- Sync log lines include the run's peak memory (`peakRssMB`).

## v0.22.7 — 2026-10-17

Hotfix from `main`; the rest of `dev` is not included.

### Performance
- Home page: the four "newest products" picks (latest + three collections) cache their product ids for 10 minutes; price and stock are still read on every request. Each pick read every enrichment (~0.4 s) ([#244](https://github.com/aokcuoglu/getirbakim/issues/244), [#274](https://github.com/aokcuoglu/getirbakim/pull/274)).

## v0.22.6 — 2026-10-17

Hotfix from `main`; the rest of `dev` is not included.

### Performance
- Product pages: cross-reference and OEM link lookups read new expression indexes (`part_number_key()`, `supplier_items_part_key_idx`, `supplier_items_oem_key_idx`) instead of normalising every catalog item; ~2 s each in production, ~5 ms locally with the same results ([#244](https://github.com/aokcuoglu/getirbakim/issues/244), [#267](https://github.com/aokcuoglu/getirbakim/pull/267)).

### Operations
- Deploy builds two indexes on `supplier_items` (a few seconds; writes to the table wait meanwhile).

## v0.22.5 — 2026-10-17

Hotfix from `main`; the rest of `dev` is not included.

### Performance
- Listing pages: quantity selects render 10 options until hovered or focused; a 60-card category page carried ~6,000 `<option>`s (~190 kB of HTML) ([#244](https://github.com/aokcuoglu/getirbakim/issues/244), [#261](https://github.com/aokcuoglu/getirbakim/pull/261)).
- The app no longer gzips responses (`compress: false`); edge nginx and Cloudflare compress. Production app container: 2 CPUs.

## v0.22.4 — 2026-10-16

Hotfix from `main`; the rest of `dev` is not included.

### Fixed
- No product showed a price or stock since 2026-10-15: the production supplier sync crashed every run with a JavaScript heap out-of-memory (~256 MB heap in a 512 MB container), so supplier data aged past the 36 h freshness limit and the storefront hid all prices ([#253](https://github.com/aokcuoglu/getirbakim/issues/253), [#254](https://github.com/aokcuoglu/getirbakim/pull/254)). The `operations` container now has 2 GB and `NODE_OPTIONS=--max-old-space-size=1536`.

## v0.22.3 — 2026-10-16

Hotfix from `main`; the rest of `dev` is not included.

### Performance
- Category pages: the category filter is resolved to product ids before listing instead of an `OR` that forced a full scan of supplier items in each of the four listing queries (6–8 s each in production) ([#244](https://github.com/aokcuoglu/getirbakim/issues/244), [#247](https://github.com/aokcuoglu/getirbakim/pull/247)). New partial index `supplier_items_legacy_category_idx`.
- Production Postgres: 2 GB memory, `shared_buffers=512MB`, `effective_cache_size=1536MB`, `work_mem=16MB`, `random_page_cost=1.1`, `pg_stat_statements` preloaded ([#248](https://github.com/aokcuoglu/getirbakim/pull/248)).

### Operations
- Deploy recreates the production Postgres container once (a few seconds) to apply the new settings.
- Cloudflare Cache Rule "Cache storefront media API" caches `/api/product-media/`, `/api/category-media/`, `/api/manufacturer-logos/` (configured in the dashboard).

## v0.22.2 — 2026-10-16

Hotfix from `main`; the rest of `dev` is not included.

### Fixed
- Catalog and product pages intermittently returned HTTP 500 (`timeout exceeded when trying to connect`) when a few visitors loaded pages at once ([#234](https://github.com/aokcuoglu/getirbakim/issues/234), [#235](https://github.com/aokcuoglu/getirbakim/pull/235)):
  - DB pool raised from 5 clients / 3 s acquire timeout to 15 / 10 s, overridable with `DATABASE_POOL_MAX` and `DATABASE_POOL_ACQUIRE_TIMEOUT_MS`.
  - Idle database client errors are logged instead of crashing the app process.

## v0.22.1 — 2026-10-15

Hotfix from `main`; the rest of `dev` is not included.

### Fixed
- Storefront logos and brand prefetches returned HTTP 429 under the edge rate limit on large brand grids ([#226](https://github.com/aokcuoglu/getirbakim/issues/226), [#229](https://github.com/aokcuoglu/getirbakim/pull/229)):
  - CDN cache headers for `/media/*` and `/brand/*` (public files defaulted to `max-age=0`).
  - No viewport prefetch on brand grids (home, `/automakers`, catalog popular makes).
- Site images and fonts are served from `/media/site/` instead of a third-party-named path.

### Operations
- Edge nginx: `/media/`, `/brand/` and the image API routes are exempt from the general rate/connection limits (`/opt/edge`, applied manually).
