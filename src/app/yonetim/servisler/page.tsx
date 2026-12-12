import { adminCustomerAccounts, adminServiceAccounts } from "@/modules/admin/data";
import { normalizeSearchParams, type SearchParams } from "@/lib/search-params";
import { requireAdmin } from '@/modules/auth/session';
import { formatDate, formatNumber } from "@/modules/admin/format";
import { saveService } from '@/modules/admin/commerce-actions';
import { createService } from '@/modules/admin/actions';
import Link from "next/link";
import { Building2, CircleAlert, CircleCheck, Info, UserRound, UsersRound } from "lucide-react";
import { StatusBadge } from "@/components/admin/status-badge";
import { SubmitButton } from "@/components/admin/submit-button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHelp } from "@/components/admin/page-help";
import { EditDialog } from "@/components/admin/edit-dialog";

export default async function Services({searchParams}:{searchParams:Promise<SearchParams>}) {
  await requireAdmin();const params=normalizeSearchParams(await searchParams);
  const [accounts,customers]=await Promise.all([adminServiceAccounts(),adminCustomerAccounts()]);
  // One table at a time (#1832): service accounts, or the individual customers under ?tab=musteriler.
  const tab=params.tab==="musteriler"?"musteriler":"servisler";
  const waiting=accounts.filter(a=>!a.approved).length;
  return <div className="flex flex-col gap-6">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 max-w-3xl flex-col gap-1">
        <div className="flex items-center gap-2"><h1 className="font-display text-3xl font-extrabold tracking-tight italic">Servisler</h1><PageHelp><p>Her onaylı servis için satış fiyatına uygulanacak indirim oranını belirle. Değişiklik katalog ve sepete hemen yansır; geçmiş sipariş fiyatları korunur.</p></PageHelp></div>
        <p className="text-muted-foreground">Onaylı servislerin indirim oranları.</p>
      </div>
      <EditDialog title="Yeni servis hesabı" description="Hesap onaylı başlar; fiyat ve sepet erişimi hemen açılır." label="Yeni servis" create closeOnSubmit>
        <form action={createService} className="flex flex-col gap-6">
          <FieldGroup className="grid gap-4 md:grid-cols-2">
            <Field><FieldLabel htmlFor="service-name">Servis adı</FieldLabel><Input id="service-name" name="name" minLength={2} maxLength={150} required/></Field>
            <Field><FieldLabel htmlFor="service-email">E-posta</FieldLabel><Input id="service-email" type="email" name="email" maxLength={200} required/></Field>
            <Field><FieldLabel htmlFor="service-password">İlk şifre</FieldLabel><Input id="service-password" type="password" name="password" minLength={12} maxLength={72} autoComplete="new-password" required/>
              <FieldDescription>En az 12 karakter.</FieldDescription></Field>
            <Field><FieldLabel htmlFor="service-discount">Özel indirim</FieldLabel><InputGroup>
              <InputGroupInput className="text-right tabular-nums" id="service-discount" name="discount" type="number" min={0} max={50} defaultValue={0} required/>
              <InputGroupAddon align="inline-end"><InputGroupText>%</InputGroupText></InputGroupAddon>
            </InputGroup></Field>
          </FieldGroup>
          <div className="flex justify-end"><SubmitButton>Onaylı servis oluştur</SubmitButton></div>
        </form>
      </EditDialog>
    </div>
    {params.created && <Alert variant="success" role="status"><CircleCheck aria-hidden="true"/><AlertDescription>Servis hesabı oluşturuldu.</AlertDescription></Alert>}
    {params.saved && <Alert variant="success" role="status"><CircleCheck aria-hidden="true"/><AlertDescription>Servis hesabı kaydedildi.</AlertDescription></Alert>}
    {params.error && <Alert variant="destructive" role="alert"><CircleAlert aria-hidden="true"/><AlertDescription>{params.error === "duplicate" ? "Bu e-posta zaten kayıtlı." : "Bilgileri kontrol et. İndirim %0–50 olmalı; şifre en az 12 karakter ve en fazla 72 UTF-8 bayt olmalı."}</AlertDescription></Alert>}
    {customers.upgrades > 0 && <Alert variant="info"><Info aria-hidden="true"/><AlertDescription>{formatNumber(customers.upgrades)} bireysel müşteri servis hesabına başvurdu. Onay ve ret işlemleri panel ana sayfasında.</AlertDescription>
      <div className="col-start-2 mt-2"><Button variant="outline" size="sm" nativeButton={false} render={<Link href="/yonetim"/>}>Başvuruları görüntüle</Button></div></Alert>}
    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Özet">
      <Card size="sm"><CardHeader><CardDescription>Servis hesabı</CardDescription><CardTitle className="text-2xl font-semibold tabular-nums">{formatNumber(accounts.length)}</CardTitle></CardHeader></Card>
      <Card size="sm"><CardHeader><CardDescription>Onay bekleyen servis</CardDescription><CardTitle className="text-2xl font-semibold tabular-nums">{formatNumber(waiting)}</CardTitle>
        {waiting>0&&<CardAction><StatusBadge tone="warning">Bekliyor</StatusBadge></CardAction>}</CardHeader></Card>
      <Card size="sm"><CardHeader><CardDescription>Bireysel müşteri</CardDescription><CardTitle className="text-2xl font-semibold tabular-nums">{formatNumber(customers.total)}</CardTitle></CardHeader></Card>
      <Card size="sm"><CardHeader><CardDescription>Doğrulanmamış</CardDescription><CardTitle className="text-2xl font-semibold tabular-nums">{formatNumber(customers.unverified)}</CardTitle></CardHeader></Card>
    </section>
    <Tabs value={tab}><TabsList variant="line" aria-label="Hesap türleri" activateOnFocus={false}>
      <TabsTrigger value="servisler" nativeButton={false} render={<Link href="/yonetim/servisler" scroll={false}/>}>Servis hesapları</TabsTrigger>
      <TabsTrigger value="musteriler" nativeButton={false} render={<Link href="/yonetim/servisler?tab=musteriler" scroll={false}/>}>Bireysel müşteriler</TabsTrigger>
    </TabsList></Tabs>
    {tab==="servisler"&&<Card>
      <CardHeader>
        <CardTitle>Servis hesapları</CardTitle>
        <CardDescription>{formatNumber(accounts.length)} hesap · {formatNumber(waiting)} onay bekliyor</CardDescription>
      </CardHeader>
      <CardContent>
        {accounts.length ? <Table><TableHeader><TableRow><TableHead>Servis</TableHead><TableHead>İletişim</TableHead><TableHead>Durum</TableHead><TableHead className="text-right">Özel indirim</TableHead><TableHead><span className="sr-only">İşlem</span></TableHead></TableRow></TableHeader><TableBody>
          {accounts.map(a=>{const form=`service-${a.id}`;return <TableRow key={a.id}>
            <TableCell><div className="font-medium">{a.name}</div><div className="text-muted-foreground">{a.email}</div></TableCell>
            <TableCell>{a.contact_name ? <><div>{a.contact_name}</div><div className="text-muted-foreground">{a.phone} · {a.city}</div></> : <span className="text-muted-foreground">—</span>}</TableCell>
            <TableCell>{a.approved ? <StatusBadge tone="success">Onaylı</StatusBadge> : <StatusBadge tone="warning">Onay bekliyor</StatusBadge>}</TableCell>
            <TableCell className="text-right tabular-nums">%{a.discount_percent}</TableCell>
            <TableCell className="text-right"><EditDialog title={a.name} description={a.email} size="md" closeOnSubmit>
              <form action={saveService} className="flex flex-col gap-6"><input type="hidden" name="id" value={a.id}/>
                <FieldGroup>
                  <Field><FieldLabel htmlFor={`${form}-discount`}>Özel indirim</FieldLabel><InputGroup>
                    <InputGroupInput className="text-right tabular-nums" id={`${form}-discount`} name="discount" type="number" min={0} max={50} defaultValue={a.discount_percent} required/>
                    <InputGroupAddon align="inline-end"><InputGroupText>%</InputGroupText></InputGroupAddon>
                  </InputGroup><FieldDescription>Satış fiyatından düşülür (%0–50); geçmiş siparişler değişmez.</FieldDescription></Field>
                  <Field><FieldLabel htmlFor={`${form}-approved`}>Hesap durumu</FieldLabel>
                    <NativeSelect id={`${form}-approved`} name="approved" defaultValue={String(a.approved)}><NativeSelectOption value="true">Onaylı</NativeSelectOption><NativeSelectOption value="false">Pasif / Onay bekliyor</NativeSelectOption></NativeSelect></Field>
                </FieldGroup>
                <div className="flex justify-end"><SubmitButton>Kaydet</SubmitButton></div>
              </form>
            </EditDialog></TableCell>
          </TableRow>;})}
        </TableBody></Table> : <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><Building2/></EmptyMedia>
            <EmptyTitle>Henüz servis hesabı yok</EmptyTitle>
            <EmptyDescription>“Yeni servis” ile ilk hesabı oluştur.</EmptyDescription>
          </EmptyHeader>
        </Empty>}
      </CardContent>
    </Card>}
    {tab==="musteriler"&&<Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">Bireysel müşteriler <Badge variant="outline"><UserRound data-icon="inline-start"/>Bireysel</Badge></CardTitle>
        <CardDescription>Toplam {formatNumber(customers.total)} hesap{customers.unverified > 0 && ` (${formatNumber(customers.unverified)} doğrulanmamış)`} · son 50 kayıt</CardDescription>
      </CardHeader>
      <CardContent>
        {customers.accounts.length ? <Table><TableHeader><TableRow><TableHead>Ad</TableHead><TableHead>E-posta</TableHead><TableHead>Kayıt tarihi</TableHead><TableHead>Durum</TableHead></TableRow></TableHeader><TableBody>
          {customers.accounts.map(c=><TableRow key={c.id}>
            <TableCell className="font-medium">{c.name}</TableCell>
            <TableCell className="max-w-xs truncate text-muted-foreground" title={c.email}>{c.email}</TableCell>
            <TableCell className="tabular-nums" value={c.applied_at?.toISOString() ?? ""}>{formatDate(c.applied_at)}</TableCell>
            <TableCell>{!c.verified ? <StatusBadge tone="warning">Doğrulanmadı</StatusBadge> : c.upgrade_pending ? <StatusBadge tone="warning">Servis başvurusu bekliyor</StatusBadge> : <span className="text-muted-foreground">—</span>}</TableCell>
          </TableRow>)}
        </TableBody></Table> : <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon"><UsersRound/></EmptyMedia>
            <EmptyTitle>Henüz bireysel müşteri yok</EmptyTitle>
            <EmptyDescription>Mağazadan kayıt olan müşteriler burada listelenir.</EmptyDescription>
          </EmptyHeader>
        </Empty>}
      </CardContent>
    </Card>}
  </div>;
}
