import Link from "next/link";
import { Bot, Check, CircleAlert, CircleCheck, ExternalLink, Gauge, MousePointerClick, Plus, Search, SearchX, Sparkles, Trash2, TriangleAlert, X } from "lucide-react";
import { normalizeSearchParams, type SearchParams } from "@/lib/search-params";
import { requireAdmin } from "@/modules/auth/session";
import { loadCustomSynonyms, loadNoClickSearches, loadSearchStats, loadSearchTotals, searchStatsLimit, searchStatsPeriods, type SearchStatsPeriod, type SearchStatsTab } from "@/modules/search/analytics";
import { addSynonymGroupAction, decideSuggestionAction, deleteSynonymGroupAction, generateSynonymSuggestionsAction } from "@/modules/search/analytics-actions";
import { aiSuggestionsEnabled, loadPendingSuggestions, pendingSuggestionCount, suggestionListLimit, suggestionModel } from "@/modules/search/synonym-suggestions";
import { builtInSynonymGroups } from "@/modules/search/query";
import { assistantAccountRetentionDays, assistantDailyLimit, assistantGlobalRetentionDays, assistantEnabled, assistantModel, estimatedCostUsd } from "@/modules/search/assistant";
import { loadAssistantUsage } from "@/modules/search/assistant-usage";
import type { SearchMode } from "@/modules/search/sql";
import { formatDateTime, formatDay, formatNumber } from "@/modules/admin/format";
import { searchPath } from "@/modules/seo/paths";
import { StatusBadge } from "@/components/admin/status-badge";
import { SubmitButton } from "@/components/admin/submit-button";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EditDialog } from "@/components/admin/edit-dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHelp } from "@/components/admin/page-help";
import { PeriodSwitch } from "@/components/admin/period-switch";

export const metadata = { title: "Arama" };
type Tab = SearchStatsTab | "noclick" | "suggestions" | "synonyms" | "assistant";
const tabs: { key: Tab; label: string }[] = [
  { key: "zero", label: "Sonuçsuz aramalar" }, { key: "noclick", label: "Tıklanmayan aramalar" }, { key: "top", label: "En çok arananlar" }, { key: "suggestions", label: "Öneriler" }, { key: "synonyms", label: "Eş anlamlılar" }, { key: "assistant", label: "Asistan" },
];
const href = (tab: Tab, days: SearchStatsPeriod, extra: Record<string, string> = {}) =>
  `/yonetim/arama?${new URLSearchParams({ ...(tab === "zero" ? {} : { tab }), ...(days === 30 ? {} : { days: String(days) }), ...extra })}`;

const percent = (value: number) => value.toLocaleString("tr-TR", { maximumFractionDigits: 1 });
const usd = (value: number | null) => value === null ? "—" : `${value.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: value < 1 ? 4 : 2 })} $`;

/** A day's questions against today's site-wide daily limit (#1904). */
function DailyCapBadge({ requests, limit }: { requests: number; limit: number }) {
  const share = (requests / limit) * 100;
  if (share >= 100) return <StatusBadge tone="error" icon={CircleAlert}>Sınır doldu</StatusBadge>;
  if (share >= 80) return <StatusBadge tone="warning" icon={TriangleAlert}>%{percent(share)} · sınıra yakın</StatusBadge>;
  return <StatusBadge tone="neutral" icon={Gauge}>%{percent(share)}</StatusBadge>;
}

function QueryCell({ query, mode }: { query: string; mode: SearchMode }) {
  return <TableCell className="min-w-48 whitespace-normal">
    <span className="font-medium">{query}</span>
    {mode === "code" && <span className="text-muted-foreground"> · kod araması</span>}
  </TableCell>;
}

function StoreSearchButton({ query, mode }: { query: string; mode: SearchMode }) {
  return <Button size="sm" variant="ghost" nativeButton={false} render={<Link href={searchPath({ q: query, ...(mode === "code" ? { searchBy: "code" as const } : {}) })} target="_blank"/>}>
    <ExternalLink data-icon="inline-start" aria-hidden="true"/>Mağazada ara
  </Button>;
}

// Storefront search analytics and admin synonym groups (#822).
export default async function SearchAnalytics({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireAdmin();
  const params = normalizeSearchParams(await searchParams);
  const tab: Tab = params.tab === "top" || params.tab === "noclick" || params.tab === "synonyms" || params.tab === "suggestions" || params.tab === "assistant" ? params.tab : "zero";
  const days = searchStatsPeriods.find(period => String(period) === params.days) ?? 30;
  const [totals, rows, noClick, custom, pending, suggestions, assistant] = await Promise.all([
    tab === "assistant" ? null : loadSearchTotals(days),
    tab === "zero" || tab === "top" ? loadSearchStats(tab, days) : [],
    tab === "noclick" ? loadNoClickSearches(days) : [],
    tab === "synonyms" ? loadCustomSynonyms() : [],
    pendingSuggestionCount(),
    tab === "suggestions" ? loadPendingSuggestions() : [],
    tab === "assistant" ? loadAssistantUsage(days) : null,
  ]);
  const aiEnabled = aiSuggestionsEnabled();
  const savedMessage: Record<string, string> = {
    added: "Eş anlamlı grubu eklendi; aramalar birkaç saniye içinde yeni grubu kullanır.", deleted: "Eş anlamlı grubu silindi.",
    generated: `${formatNumber(Number(params.added ?? 0))} yeni öneri eklendi.`, approved: "Öneri onaylandı; eş anlamlı grubu olarak aramada.",
    rejected: "Öneri reddedildi; bir daha önerilmez.",
  };
  const errorMessage: Record<string, string> = {
    words: "En az iki farklı yazılış girin (virgülle ayırarak).", delete: "Grup silinemedi. Listeyi yenileyin.",
    decide: "Öneri güncellenemedi; başka biri karar vermiş olabilir. Listeyi yenileyin.",
    ai: `Yapay zekâ servisine ulaşılamadı veya yanıt işlenemedi${params.added ? ` (hatadan önce ${params.added} öneri eklendi)` : ""}. API anahtarını ve bakiyeyi kontrol edin; ayrıntı sunucu günlüğünde.`,
  };
  const zeroShare = totals?.searches ? (totals.zero_results / totals.searches) * 100 : 0;
  const noClickShare = totals?.result_searches ? ((totals.result_searches - totals.clicked) / totals.result_searches) * 100 : null;
  const model = assistantModel();
  const dailyLimit = assistantDailyLimit();
  const usage = assistant?.rows.reduce((sum, row) => ({
    requests: sum.requests + row.requests, answered: sum.answered + row.answered,
    ended: sum.ended + row.answered + row.clarified + row.off_topic + row.no_match + row.failed,
    input: sum.input + row.input_tokens, output: sum.output + row.output_tokens,
  }), { requests: 0, answered: 0, ended: 0, input: 0, output: 0 });

  return <div className="flex flex-col gap-6">
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex items-center gap-2"><h1 className="font-display text-3xl font-extrabold tracking-tight italic">Arama</h1><PageHelp><p>Mağazada yapılan aramalar (yalnız sorgu metni ve sayılar tutulur; kişisel veri yok, 180 gün saklanır). Sonuçsuz kalan sorgular için eş anlamlı ekleyerek aynı parçanın farklı yazılışlarını birbirine bağla.</p><p>Sonuçsuz aramalar: yalnız son aramasında hâlâ sonuç bulunamayan sorgular; eş anlamlı eklenip sorgu yeniden aranınca listeden düşer.</p><p>Tıklanmayan aramalar: sonuç bulan ama hiçbir ürünün açılmadığı aramalar. Bir aramada en çok bir tıklama sayılır; yalnız sayı tutulur, kişi ya da cihaz bilgisi tutulmaz. Sayım özelliğin yayına alındığı günden başlar. Tıklamayı tarayıcı bildirir ve doğrulanmaz; oran yaklaşık bir göstergedir.</p><p>“İlk sayfada çeviri adlı”: tür adı içeren sorgularda ilk sayfada (24 kart) İngilizce tedarikçi adı Türkçeye çevrilerek gösterilen ürün sayısı. Yaklaşık bir ölçüdür; tür adı içermeyen sorgularda ve kod aramalarında “—” görünür.</p><p>Asistan: Parça Asistanı&apos;na sorulan sorular gün gün. Soru metni ve kimin sorduğu tutulmaz; günlük sayılar, sonuçlar ve token toplamları {formatNumber(assistantGlobalRetentionDays)} gün, kullanıcı sayımı için özetlenmiş hesap anahtarları {formatNumber(assistantAccountRetentionDays)} gün saklanır; daha eski günlerde kullanıcı sayısı “—” görünür. Günlük sınır yüzdesi bugünkü sınıra (günde {formatNumber(dailyLimit)} soru) göre hesaplanır. Sonuç sayımları (ürün bulundu, netleştirme, konu dışı, sonuç yok, sınıra takılan, hata) özelliğin yayına alındığı günden başlar. Tahmini maliyet token sayısı × liste fiyatıdır (USD); fatura değildir.</p></PageHelp></div>
      </div>
      <PeriodSwitch periods={searchStatsPeriods} value={days} hrefFor={period => href(tab, period)}/>
    </div>

    {params.saved && savedMessage[params.saved] && <Alert variant="success" role="status"><CircleCheck aria-hidden="true"/><AlertDescription>{savedMessage[params.saved]}</AlertDescription></Alert>}
    {params.error && <Alert variant="destructive" role="alert"><CircleAlert aria-hidden="true"/><AlertDescription>{errorMessage[params.error] ?? errorMessage.delete}</AlertDescription></Alert>}

    {usage && assistant ? <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Özet">
      <Card size="sm"><CardHeader>
        <CardDescription>Soru · son {days} gün</CardDescription>
        <CardTitle className="text-2xl font-semibold tabular-nums">{formatNumber(usage.requests)}</CardTitle>
        {usage.ended > 0 && <CardDescription>%{percent((usage.answered / usage.ended) * 100)} ürün bulundu</CardDescription>}
      </CardHeader></Card>
      <Card size="sm"><CardHeader>
        <CardDescription>Farklı kullanıcı</CardDescription>
        <CardTitle className="text-2xl font-semibold tabular-nums">{formatNumber(assistant.users)}</CardTitle>
        {days > assistantAccountRetentionDays && <CardDescription>Son {assistantAccountRetentionDays} gün</CardDescription>}
      </CardHeader></Card>
      <Card size="sm"><CardHeader>
        <CardDescription>Token</CardDescription>
        <CardTitle className="text-2xl font-semibold tabular-nums">{formatNumber(usage.input + usage.output)}</CardTitle>
        <CardDescription>{formatNumber(usage.input)} girdi · {formatNumber(usage.output)} çıktı</CardDescription>
      </CardHeader></Card>
      <Card size="sm"><CardHeader>
        <CardDescription>Tahmini maliyet</CardDescription>
        <CardTitle className="text-2xl font-semibold tabular-nums">{usd(estimatedCostUsd(model, usage.input, usage.output))}</CardTitle>
        <CardDescription>{model} liste fiyatıyla</CardDescription>
      </CardHeader></Card>
    </section> : <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-label="Özet">
      <Card size="sm"><CardHeader>
        <CardDescription>Arama · son {days} gün</CardDescription>
        <CardTitle className="text-2xl font-semibold tabular-nums">{formatNumber(totals?.searches)}</CardTitle>
      </CardHeader></Card>
      <Card size="sm"><CardHeader>
        <CardDescription>Farklı sorgu</CardDescription>
        <CardTitle className="text-2xl font-semibold tabular-nums">{formatNumber(totals?.queries)}</CardTitle>
      </CardHeader></Card>
      <Card size="sm"><CardHeader>
        <CardDescription>Sonuçsuz arama oranı</CardDescription>
        <CardTitle className="text-2xl font-semibold tabular-nums">%{percent(zeroShare)}</CardTitle>
      </CardHeader></Card>
      <Card size="sm"><CardHeader>
        <CardDescription>Tıklanmayan arama oranı</CardDescription>
        <CardTitle className="text-2xl font-semibold tabular-nums">{noClickShare === null ? "—" : `%${percent(noClickShare)}`}</CardTitle>
        <CardDescription>Sonuç bulan aramalarda</CardDescription>
      </CardHeader></Card>
    </section>}

    <Tabs value={tab}><ScrollArea className="pb-2">
      <TabsList variant="line" aria-label="Arama görünümleri" activateOnFocus={false}>
        {tabs.map(({ key, label }) => <TabsTrigger key={key} value={key} nativeButton={false} render={<Link href={href(key, days)} scroll={false}/>}>
          {label}{key === "suggestions" && pending > 0 && <Badge variant="secondary" className="tabular-nums">{formatNumber(pending)}</Badge>}
        </TabsTrigger>)}
      </TabsList>
      <ScrollBar orientation="horizontal"/>
    </ScrollArea></Tabs>

    {assistant ? <>
      {!assistantEnabled() && <Alert variant="warning"><TriangleAlert aria-hidden="true"/><AlertDescription>Parça Asistanı kapalı: sunucuda AI_SEARCH=1 ve ANTHROPIC_API_KEY tanımlı değil.</AlertDescription></Alert>}
      <Card>
        <CardContent>
          {assistant.rows.length ? <Table>
            <TableHeader><TableRow>
              <TableHead>Gün</TableHead><TableHead className="text-right">Soru</TableHead><TableHead>Günlük sınır</TableHead><TableHead className="text-right">Kullanıcı</TableHead>
              <TableHead className="text-right">Ürün bulundu</TableHead><TableHead className="text-right">Netleştirme</TableHead><TableHead className="text-right">Konu dışı</TableHead>
              <TableHead className="text-right">Sonuç yok</TableHead><TableHead className="text-right">Sınıra takılan</TableHead><TableHead className="text-right">Hata</TableHead>
              <TableHead className="text-right">Girdi token</TableHead><TableHead className="text-right">Çıktı token</TableHead><TableHead className="text-right">Tahmini maliyet</TableHead>
            </TableRow></TableHeader>
            <TableBody>{assistant.rows.map(row => {
              const cost = estimatedCostUsd(model, row.input_tokens, row.output_tokens);
              return <TableRow key={row.day}>
                <TableCell className="tabular-nums">{formatDay(row.day)}</TableCell>
                <TableCell className="text-right tabular-nums" value={String(row.requests)}>{formatNumber(row.requests)}</TableCell>
                <TableCell value={String(row.requests)}><DailyCapBadge requests={row.requests} limit={dailyLimit}/></TableCell>
                <TableCell className="text-right tabular-nums" value={row.users === null ? "" : String(row.users)}>{row.users === null ? "—" : formatNumber(row.users)}</TableCell>
                {([row.answered, row.clarified, row.off_topic, row.no_match, row.limited, row.failed, row.input_tokens, row.output_tokens] as const).map((value, index) =>
                  <TableCell key={index} className="text-right tabular-nums" value={String(value)}>{formatNumber(value)}</TableCell>)}
                <TableCell className="text-right tabular-nums" value={cost === null ? "" : String(Math.round(cost * 1e6))}>{usd(cost)}</TableCell>
              </TableRow>;
            })}</TableBody>
          </Table> : <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><Bot/></EmptyMedia>
              <EmptyTitle>Bu dönemde asistan sorusu yok</EmptyTitle>
              <EmptyDescription>Parça Asistanı&apos;na sorulan sorular burada gün gün sayılır.</EmptyDescription>
            </EmptyHeader>
          </Empty>}
        </CardContent>
      </Card>
    </> : tab === "suggestions" ? <>
      {!aiEnabled && <Alert variant="warning"><TriangleAlert aria-hidden="true"/><AlertDescription>Öneri üretmek için sunucuda ANTHROPIC_API_KEY ya da OPENAI_API_KEY tanımlı olmalı.</AlertDescription></Alert>}
      <Card>
        <CardHeader>
          <CardTitle>Onay bekleyen öneriler</CardTitle>
          <CardDescription>{formatNumber(pending)} öneri · en çok ürün kazandıran önce</CardDescription>
          <CardAction className="flex items-center gap-2">
            <PageHelp><p>Model ({suggestionModel()}), son 30 günün sonuçsuz aramalarını ve katalogda yazılışı birbirine yakın kelimeleri inceleyip eş anlamlı grubu önerir. Yalnız katalogda geçen ve ürün bulan yazılışlar önerilir; onaylamadığın hiçbir öneri aramaya girmez. Üretim yaklaşık bir dakika sürer.</p><p>Gönderilen veri: arama metni (uzun sayı, e-posta içerenler hariç) ve katalog kelimeleri.</p></PageHelp>
            {aiEnabled && <form action={generateSynonymSuggestionsAction}><SubmitButton icon={<Sparkles data-icon="inline-start" aria-hidden="true"/>} pendingLabel="Öneriler üretiliyor…">Öneri üret</SubmitButton></form>}
          </CardAction>
        </CardHeader>
        <CardContent>
          {suggestions.length ? <Table>
            <TableHeader><TableRow><TableHead>Önerilen grup</TableHead><TableHead>Kaynak</TableHead><TableHead>Gerekçe</TableHead><TableHead className="text-right">Ürün</TableHead><TableHead className="text-right">İşlem</TableHead></TableRow></TableHeader>
            <TableBody>{suggestions.map(suggestion => <TableRow key={suggestion.id} className="align-top">
              <TableCell className="min-w-48 whitespace-normal"><div className="flex flex-wrap gap-1">{suggestion.words.map(word => <Badge key={word} variant="secondary">{word}</Badge>)}</div></TableCell>
              <TableCell>{suggestion.source === "zero_result" ? <StatusBadge tone="info" icon={SearchX}>Sonuçsuz arama</StatusBadge> : <StatusBadge tone="neutral" icon={Search}>Katalog yazılışı</StatusBadge>}</TableCell>
              <TableCell className="min-w-64 whitespace-normal text-muted-foreground">{suggestion.reason || "—"}</TableCell>
              <TableCell className="text-right tabular-nums" value={String(suggestion.hits)}>{formatNumber(suggestion.hits)}</TableCell>
              <TableCell><div className="flex justify-end gap-2">
                <form action={decideSuggestionAction}>
                  <input type="hidden" name="id" value={suggestion.id}/><input type="hidden" name="decision" value="approve"/>
                  <SubmitButton size="sm" icon={<Check data-icon="inline-start" aria-hidden="true"/>} aria-label={`${suggestion.words.join(", ")} önerisini onayla`}>Onayla</SubmitButton>
                </form>
                <form action={decideSuggestionAction}>
                  <input type="hidden" name="id" value={suggestion.id}/><input type="hidden" name="decision" value="reject"/>
                  <SubmitButton size="sm" variant="ghost" icon={<X data-icon="inline-start" aria-hidden="true"/>} aria-label={`${suggestion.words.join(", ")} önerisini reddet`}>Reddet</SubmitButton>
                </form>
              </div></TableCell>
            </TableRow>)}</TableBody>
          </Table> : <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><Sparkles/></EmptyMedia>
              <EmptyTitle>Onay bekleyen öneri yok</EmptyTitle>
              <EmptyDescription>{aiEnabled ? "\"Öneri üret\" ile yeni öneriler isteyebilirsin." : "API anahtarı tanımlanınca öneri üretilebilir."}</EmptyDescription>
            </EmptyHeader>
          </Empty>}
          {suggestions.length >= suggestionListLimit && <p className="mt-4 text-muted-foreground">İlk {formatNumber(suggestionListLimit)} öneri gösteriliyor.</p>}
        </CardContent>
      </Card>
    </> : tab === "synonyms" ? <>
      <Card>
        <CardHeader>
          <CardTitle>Panelden eklenen gruplar</CardTitle>
          <CardDescription>{formatNumber(custom.length)} grup</CardDescription>
          <CardAction><EditDialog title="Eş anlamlı grubu" label="Yeni grup" create size="md" closeOnSubmit defaultOpen={params.words !== undefined}
            description="Gruptaki her yazılış diğerlerini de bulur; bir yazılış en çok dört kelime olabilir.">
            <form action={addSynonymGroupAction} className="flex flex-col gap-6">
              <Field>
                <FieldLabel htmlFor="synonym-words">Yazılışlar</FieldLabel>
                <Input id="synonym-words" name="words" defaultValue={params.words ?? ""} placeholder="ör. antifriz, soğutma sıvısı" maxLength={500} required aria-describedby="synonym-words-help"/>
                <FieldDescription id="synonym-words-help">Virgülle ayırın, en az iki yazılış.</FieldDescription>
              </Field>
              <div className="flex justify-end"><SubmitButton icon={<Plus data-icon="inline-start" aria-hidden="true"/>}>Ekle</SubmitButton></div>
            </form>
          </EditDialog></CardAction>
        </CardHeader>
        <CardContent>
          {custom.length ? <Table>
            <TableHeader><TableRow><TableHead>Yazılışlar</TableHead><TableHead>Ekleyen</TableHead><TableHead>Tarih</TableHead><TableHead className="text-right">İşlem</TableHead></TableRow></TableHeader>
            <TableBody>{custom.map(group => <TableRow key={group.id}>
              <TableCell className="whitespace-normal"><div className="flex flex-wrap gap-1">{group.words.map(word => <Badge key={word} variant="secondary">{word}</Badge>)}</div></TableCell>
              <TableCell>{group.created_by_name ?? "—"}</TableCell>
              <TableCell className="tabular-nums" value={new Date(group.created_at).toISOString()}>{formatDateTime(group.created_at, { year: true })}</TableCell>
              <TableCell><div className="flex justify-end">
                <form action={deleteSynonymGroupAction}>
                  <input type="hidden" name="id" value={group.id}/>
                  <SubmitButton variant="ghost" icon={<Trash2 data-icon="inline-start" aria-hidden="true"/>} aria-label={`${group.words.join(", ")} grubunu sil`}>Sil</SubmitButton>
                </form>
              </div></TableCell>
            </TableRow>)}</TableBody>
          </Table> : <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon"><Search/></EmptyMedia>
              <EmptyTitle>Henüz grup eklenmedi</EmptyTitle>
              <EmptyDescription>Sonuçsuz bir sorgudan &quot;Eş anlamlı ekle&quot; ile başla.</EmptyDescription>
            </EmptyHeader>
          </Empty>}
        </CardContent>
      </Card>

      <Card size="sm" className="py-0"><CardContent><Accordion><AccordionItem value="built-in">
        <AccordionTrigger>Yerleşik gruplar ({formatNumber(builtInSynonymGroups.length)})</AccordionTrigger>
        <AccordionContent>
          <p className="mb-3 text-muted-foreground">Kodla gelen gruplar; buradan değiştirilemez.</p>
          <div className="flex flex-col gap-2">{builtInSynonymGroups.map(group => <div key={group.join("|")} className="flex flex-wrap gap-1">
            {group.map(word => <Badge key={word} variant="outline">{word}</Badge>)}
          </div>)}</div>
        </AccordionContent>
      </AccordionItem></Accordion></CardContent></Card>
    </> : tab === "noclick" ? <Card>
      <CardContent>
        {noClick.length ? <Table>
          <TableHeader><TableRow>
            <TableHead>Sorgu</TableHead><TableHead className="text-right">Sonuçlu arama</TableHead><TableHead className="text-right">Tıklanan</TableHead>
            <TableHead className="text-right">Tıklanmayan</TableHead><TableHead>Tıklama oranı</TableHead><TableHead className="text-right">Son sonuç</TableHead>
            <TableHead>Son arama</TableHead><TableHead className="text-right">İşlem</TableHead>
          </TableRow></TableHeader>
          <TableBody>{noClick.map(row => {
            const rate = (row.clicked / row.result_searches) * 100;
            return <TableRow key={`${row.mode}|${row.query}`}>
              <QueryCell query={row.query} mode={row.mode}/>
              <TableCell className="text-right tabular-nums" value={String(row.result_searches)}>{formatNumber(row.result_searches)}</TableCell>
              <TableCell className="text-right tabular-nums" value={String(row.clicked)}>{formatNumber(row.clicked)}</TableCell>
              <TableCell className="text-right tabular-nums" value={String(row.unclicked)}>{formatNumber(row.unclicked)}</TableCell>
              <TableCell value={String(rate)}>
                {row.clicked === 0 ? <StatusBadge tone="error" icon={MousePointerClick}>Hiç tıklanmadı</StatusBadge>
                  : <StatusBadge tone={rate < 50 ? "warning" : "neutral"}>%{percent(rate)} tıklandı</StatusBadge>}
              </TableCell>
              <TableCell className="text-right tabular-nums" value={String(row.last_total)}>{formatNumber(row.last_total)}</TableCell>
              <TableCell className="tabular-nums" value={new Date(row.last_searched_at).toISOString()}>{formatDateTime(row.last_searched_at, { year: true })}</TableCell>
              <TableCell><div className="flex justify-end gap-2"><StoreSearchButton query={row.query} mode={row.mode}/></div></TableCell>
            </TableRow>;
          })}</TableBody>
        </Table> : <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><MousePointerClick/></EmptyMedia>
            <EmptyTitle>Tıklanmayan arama yok</EmptyTitle>
            <EmptyDescription>Tıklamalar özelliğin yayına alındığı günden itibaren sayılır.</EmptyDescription>
          </EmptyHeader>
        </Empty>}
        {noClick.length >= searchStatsLimit && <p className="mt-4 text-muted-foreground">İlk {formatNumber(searchStatsLimit)} sorgu gösteriliyor.</p>}
      </CardContent>
    </Card> : <Card>
      <CardContent>
        {rows.length ? <Table>
          <TableHeader><TableRow>
            <TableHead>Sorgu</TableHead><TableHead className="text-right">Arama</TableHead>
            {tab === "top" && <TableHead className="text-right">Son sonuç</TableHead>}
            {tab === "top" && <TableHead className="text-right">İlk sayfada çeviri adlı</TableHead>}
            <TableHead>Durum</TableHead><TableHead>Son arama</TableHead><TableHead className="text-right">İşlem</TableHead>
          </TableRow></TableHeader>
          <TableBody>{rows.map(row => <TableRow key={`${row.mode}|${row.query}`}>
            <QueryCell query={row.query} mode={row.mode}/>
            <TableCell className="text-right tabular-nums" value={String(row.searches)}>{formatNumber(row.searches)}</TableCell>
            {tab === "top" && <TableCell className="text-right tabular-nums" value={String(row.last_total)}>{formatNumber(row.last_total)}</TableCell>}
            {tab === "top" && <TableCell className="text-right tabular-nums" value={String(row.type_name_first_page ?? -1)}>{row.type_name_first_page === null ? "—" : formatNumber(row.type_name_first_page)}</TableCell>}
            <TableCell>
              {row.last_total === 0 ? <StatusBadge tone="error" icon={SearchX}>Sonuç yok</StatusBadge>
                : row.corrected_query ? <StatusBadge tone="warning" title={`"${row.corrected_query}" olarak düzeltildi`}>Düzeltmeyle: {row.corrected_query}</StatusBadge>
                : <StatusBadge tone="success">Sonuç var</StatusBadge>}
            </TableCell>
            <TableCell className="tabular-nums" value={new Date(row.last_searched_at).toISOString()}>{formatDateTime(row.last_searched_at, { year: true })}</TableCell>
            <TableCell><div className="flex justify-end gap-2">
              <StoreSearchButton query={row.query} mode={row.mode}/>
              {row.mode === "all" && <Button size="sm" variant="outline" nativeButton={false} render={<Link href={href("synonyms", days, { words: `${row.query}, ` })}/>}>
                <Plus data-icon="inline-start" aria-hidden="true"/>Eş anlamlı ekle
              </Button>}
            </div></TableCell>
          </TableRow>)}</TableBody>
        </Table> : <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">{tab === "zero" ? <SearchX/> : <Search/>}</EmptyMedia>
            <EmptyTitle>{tab === "zero" ? "Sonuçsuz arama yok" : "Bu dönemde arama yok"}</EmptyTitle>
            <EmptyDescription>Mağazadaki aramalar ilk sonuç sayfası açıldığında sayılır.</EmptyDescription>
          </EmptyHeader>
        </Empty>}
        {rows.length >= searchStatsLimit && <p className="mt-4 text-muted-foreground">İlk {formatNumber(searchStatsLimit)} sorgu gösteriliyor.</p>}
      </CardContent>
    </Card>}
  </div>;
}
