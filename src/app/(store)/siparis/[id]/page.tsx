import type { Metadata } from "next";
import { privatePageRobots } from "@/modules/seo/crawlers";
import { orderRefundedKurus, viewableOrder } from "@/modules/store/order-read";
import { deliverOrderEmailsSafely } from "@/modules/store/order-email";
import Link from "next/link";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { normalizeSearchParams, type SearchParams } from "@/lib/search-params";
import { money } from "@/modules/store/catalog";
import { orderStatus, paymentStatus } from "@/modules/store/orders";
import { INTERACTIVE_RECONCILE_MS, paymentsEnabled, reconcileOrderPayments } from "@/modules/payments/checkout";
import { PaymentWatcher } from "@/components/payment-watcher";
import { PayButton } from "@/components/pay-button";
import { CancelOrderButton } from "@/components/cancel-order-button";
import { PAYMENT_NOTICE, paymentErrors } from "@/modules/payments/messages";
import { NO_FEE_LABEL, installmentHint, isNoFeeInstallment } from "@/modules/payments/installment-plan";
import { currentAccount } from "@/modules/auth/session";
import { orderPendingReturns, orderReturns } from "@/modules/admin/data";
import { supplierNames } from "@/modules/admin/products";
import { snapshotNotes } from "@/modules/admin/order-supplier-note";
import { recordReturn } from "@/modules/admin/commerce-actions";
import { garageVehicleLabel, parseGarageVehicle } from "@/modules/store/garage";
import { fitmentLevelLabels } from "@/modules/store/fitment-level";
import { Alert } from "@/components/ui/alert";
import { storeErrorBox } from "@/components/store-alert-classes";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { StoreIcon } from "@/components/site/store-icon";
import { OrderProgress } from "@/components/order-progress";
import { TrackPurchase } from "@/components/privacy/track-commerce";
import { TrackRefund } from "@/components/privacy/track-refund";
import { refundEventPending } from "@/modules/store/refund-event";
import { purchaseEventOpen } from "@/modules/analytics/purchase";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { returnReasonLabels, returnReasons, returnRoom, type ReturnReason } from "@/modules/store/returns";
import { carrierLabel } from "@/modules/store/shipment";
import { reviewableOrder, reviewStatusLabel } from "@/modules/store/review-rules";
import { orderReviewLines } from "@/modules/store/reviews";
import { invoiceAddressText, invoiceSummary, invoiceTypes } from "@/modules/store/tr-address";
import { catalogPath } from "@/modules/seo/paths";
import {storeButton} from "@/components/store-button";
import { contactEmail, contactPhone } from "@/lib/site";
import { aboutContact } from "@/content/about";

const eyebrow="mb-2 block text-[11px] leading-[18px] font-medium tracking-[1.2px] text-muted-foreground max-[600px]:text-[10px]";
const noticeBox="rounded-md border-0 bg-accent p-[15px] text-sm leading-5 text-muted-foreground";
const muted="text-sm leading-[22px] text-muted-foreground";
const panel="rounded-2xl border border-border bg-white p-[25px] text-sm max-[600px]:p-5";
const panelTitle="text-[23px] leading-[34px] font-semibold";
const panelText="text-[13px] leading-[1.7]";
const contactLink="font-medium underline underline-offset-2 wrap-anywhere";
const panelMuted="text-[13px] leading-[1.7] text-muted-foreground";

// Outcomes of the customer cancel action (#607); "tamam" needs none, the order's own notice says it.
const cancelMessages:Record<string,{text:string;error:boolean}>={
  odendi:{text:"Ödemen bu sırada alındı, bu yüzden sipariş iptal edilmedi. Yine de vazgeçmek istersen aşağıdan iptal edebilirsin; ödemen iade edilir.",error:false},
  dogrulanamadi:{text:"Ödeme durumunu şu anda doğrulayamadık; sipariş iptal edilmedi. Birkaç dakika sonra yeniden dene.",error:true},
  kapali:{text:"Bu sipariş artık buradan iptal edilemiyor. Onaylanmış ya da kargoya verilmiş siparişler için bizimle iletişime geç.",error:true},
  hata:{text:"İptal işlemi tamamlanamadı. Yeniden dene.",error:true},
};

// Outcomes of the admin's manual return form (#1151).
const returnMessages:Record<string,{text:string;error:boolean}>={
  kaydedildi:{text:"İade kaydedildi.",error:false},
  kapali:{text:"İade kaydedilemedi: sipariş kargoya verilmemiş ya da teslim edilmemiş, veya ürün bu siparişte yok.",error:true},
  adet:{text:"İade kaydedilemedi: adet, bu satırda iade edilebilecek kalan adetten fazla.",error:true},
  talep:{text:"İade kaydedilemedi: kalan adedi bekleyen bir partner iade talebi tutuyor. Önce talebi onayla ya da reddet.",error:true},
  hata:{text:"İade kaydedilemedi: form bilgileri geçersiz. Adedi ve nedeni kontrol edip yeniden dene.",error:true},
};

const time=(value:Date)=>new Date(value).toLocaleString("tr-TR",{timeZone:"Europe/Istanbul"});

export const metadata: Metadata = { robots: privatePageRobots };

type ReturnRow={id:string;quantity:number;reason:string;note:string;created_at:Date};
type PendingRow={request_id:string;quantity:number;reason:ReturnReason;note:string;requested_at:Date};
/** An order line's accepted returns, pending partner return requests and the manual return form, capped at the room left (#1151). */
function ReturnBlock({orderId,productId,ordered,shipment,returns,pending}:{orderId:string;productId:string;ordered:number;shipment:boolean;returns:ReturnRow[];pending:PendingRow[]}) {
  const accepted=returns.reduce((sum,r)=>sum+r.quantity,0);
  const held=pending.reduce((sum,r)=>sum+r.quantity,0);
  const room=returnRoom(ordered,accepted,held);
  const hintId=`iade-kalan-${productId}`;
  return <>
    {returns.map(r=><p key={r.id} className={panelMuted}>İade: {r.quantity} adet · {returnReasonLabels[r.reason as ReturnReason] ?? r.reason}{r.note ? ` · ${r.note}` : ""} · {time(r.created_at)}</p>)}
    {pending.length>0 && <div className="flex flex-col">
      {pending.map(r=><p key={r.request_id} className={cn(panelMuted,"flex items-start gap-1.5")}><StoreIcon name="clock" className="mt-0.5 size-4 shrink-0"/><span><span className="font-medium text-foreground">Bekleyen partner iade talebi:</span> {r.quantity} adet · {returnReasonLabels[r.reason]}{r.note ? ` · ${r.note}` : ""} · {time(r.requested_at)}</span></p>)}
      <Link href="/yonetim/siparisler?status=return_request" className="-mt-2 inline-flex min-h-11 items-center gap-1.5 self-start text-sm leading-5 font-medium text-primary hover:underline">Talebi yönetimde incele<span aria-hidden>→</span></Link>
    </div>}
    {shipment && room>0 && <>
      {room<ordered && <p id={hintId} className={cn(panelMuted,"mt-3")}>İade edilebilir: {room} adet ({[`sipariş ${ordered}`,accepted>0 && `iade edilen ${accepted}`,held>0 && `talepte bekleyen ${held}`].filter(Boolean).join(", ")})</p>}
      <form action={recordReturn} className="mt-3 flex flex-wrap items-end gap-2.5"><input type="hidden" name="orderId" value={orderId}/><input type="hidden" name="productId" value={productId}/>
        <Input className="h-11 w-[85px] bg-white" name="quantity" type="number" min={1} max={room} defaultValue={1} aria-label="İade adedi" aria-describedby={room<ordered ? hintId : undefined} required/>
        <NativeSelect className="[&>select]:h-11 [&>select]:bg-white" name="reason" aria-label="İade nedeni" defaultValue="not_fit">{returnReasons.map(reason=><NativeSelectOption key={reason} value={reason}>{returnReasonLabels[reason]}</NativeSelectOption>)}</NativeSelect>
        <Input className="h-11 min-w-[140px] flex-1 bg-white" name="note" maxLength={500} placeholder="Not (isteğe bağlı)" aria-label="İade notu"/><Button type="submit" className={storeButton({intent:"primary",size:"md"})}>İade kaydet</Button></form>
    </>}
    {shipment && room===0 && <p className={cn(panelMuted,"mt-3")}>{held>0 ? "Kalan adet bekleyen partner talebinde; talep karara bağlanınca iade kaydedilebilir." : "Bu satırın tamamı iade edildi."}</p>}
  </>;
}
/** A partner order line's VAT is computed per line (#426): its stored line total, not the rounded unit price × quantity. */
function lineTotal(line:{unit_price_kurus:string;quantity:number;pricing_snapshot:Record<string,unknown>|null}) {
  const partner=line.pricing_snapshot?.partner as {line_gross_kurus?:unknown}|undefined;
  return typeof partner?.line_gross_kurus==="number" ? partner.line_gross_kurus : Number(line.unit_price_kurus)*line.quantity;
}
export default async function Order({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<SearchParams>}) {
  const [{id},query]=await Promise.all([params,searchParams.then(normalizeSearchParams)]);
  let result=await viewableOrder(id);
  if(!result) notFound();
  // A signed email link only reads the order (#1034): payment checks, paying and cancelling stay with its own browser.
  const linkView=result.access==="link";
  if(!linkView && result.order.payment_status==="awaiting" && query.odeme==="sonuc") {
    // Back from TAMI: the callback has normally reconciled already; this bounded check covers a slow callback.
    // Other views never wait on TAMI while rendering; PaymentWatcher checks once after the page is shown (#711).
    try { await reconcileOrderPayments(id,{minIntervalSeconds:5,deadlineMs:INTERACTIVE_RECONCILE_MS}); result=await viewableOrder(id) ?? result; }
    catch(error) { console.error("Order page payment reconciliation failed",{id,error:error instanceof Error ? error.message : error}); }
    // A payment settled here queued the confirmation email (#951); it is sent after the page.
    after(()=>deliverOrderEmailsSafely({orderId:id}));
  }
  const {order,items,agreement,mine}=result;
  // Verified-purchase reviews (#1716): the order's own browser/account or its e-mail link may review delivered lines.
  const canReview=(result.access==="owner" || result.access==="link") && reviewableOrder(order);
  const lineReviews=canReview ? new Map((await orderReviewLines(order.id)).map(line=>[line.product_id,line.review])) : null;
  const allReviewed=Boolean(lineReviews?.size) && [...(lineReviews?.values() ?? [])].every(review=>review!==null);
  const account=await currentAccount();
  const admin=Boolean(account?.approved && account.role==="admin");
  const [returns,pendingReturns]=admin ? await Promise.all([orderReturns(order.id),order.owner_kind==="partner" ? orderPendingReturns(order.id) : []]) : [[],[]];
  const refundedKurus=order.payment_status==="refunded" && order.refunded_at ? await orderRefundedKurus(order.id) ?? Number(order.total_kurus) : 0;
  // A cancelled paid order's full refund, once, after its purchase was measured (#750).
  const refundPending=mine && !admin && order.status==="cancelled" && ["refund_required","refunded"].includes(order.payment_status) && await refundEventPending(order.id);
  const snapshotNoteTexts=admin ? snapshotNotes(items.map(item=>({code:item.code,supplierLabel:item.supplier ? supplierNames[item.supplier] ?? item.supplier : null,snapshot:item.pricing_snapshot}))) : [];
  const awaiting=order.status==="awaiting_payment" && order.payment_status==="awaiting";
  // Only the order's own customer cancels, and only before operations confirm it (#607). Partner orders on account
  // (#426) are not a visitor's own (only admins open them here) and are cancelled through the partner API, so the
  // customer cancel keeps its own paid/offline rule rather than isHandledPayment.
  const pendingCancel=mine && order.status==="pending" && ["paid","none"].includes(order.payment_status);
  const awaitingCancel=mine && awaiting;
  const total=money(Number(order.total_kurus));
  const invoice=invoiceSummary(order);
  const invoiceAddress=invoiceAddressText(order);
  const cancelButton=(expected:"awaiting_payment"|"pending")=><CancelOrderButton orderId={order.id} number={order.number} expected={expected} total={total} paid={order.payment_status==="paid"}/>;
  const returned=query.odeme==="sonuc",created=query.odeme==="yeni";
  const shipment=order.status==="shipped" || order.status==="delivered";
  // Shipment outranks the payment notes: shipped and delivered orders are paid (or legacy offline) orders.
  const notice=order.status==="delivered" ? "Siparişin teslim edildi."
    : order.status==="shipped" ? `Siparişin kargoya verildi.${order.tracking_no ? " Kargo takibi bölümünden izleyebilirsin." : ""}`
    : order.payment_status==="on_account" ? `Cari hesap: ödeme alınmaz, tutar sonradan faturalanır. Sipariş durumu: ${orderStatus[order.status]}.`
    : order.payment_status==="paid"
    ? (order.status==="pending" ? "Ödemen alındı. Stok ve fiyat teyidi bitince siparişini hazırlayacağız. Teyit edilemezse ödemenin tamamı iade edilir." : `Ödemen alındı. Sipariş durumu: ${orderStatus[order.status]}.`)
    : awaiting && linkView ? "Siparişin oluşturuldu, ödemeni bekliyoruz. Ödemeyi siparişi verdiğin tarayıcıdan tamamlayabilirsin."
    : awaiting ? (returned ? "Ödemeni henüz doğrulayamadık. İşlemi tamamladıysan birkaç dakika içinde güncellenir; tamamlamadıysan yeniden deneyebilirsin."
      : created ? "Siparişin oluşturuldu. Ödemeyi kartla tamamla; güvenli ödeme penceresi bu sayfanın üzerinde açılır." : "Siparişin oluşturuldu, ödemeni bekliyoruz.")
    : order.payment_status==="expired" ? "Ödeme süresi içinde tamamlanmadığı için sipariş iptal edildi. Kartından tahsilat yapılmadı."
    : order.payment_status==="refund_required" && order.cancelled_by==="customer" ? "Siparişini iptal ettin. Ödemenin iadesini ekibimiz başlatacak; tamamlandığında bu sayfada görünür."
    : order.payment_status==="cancelled" ? "Siparişini iptal ettin. Kartından tahsilat yapılmadı."
    : order.payment_status==="refund_required" ? "Sipariş iptal edildi. Ödemenin iadesi başlatılacak."
    : order.payment_status==="refunded" ? (order.refunded_at
      ? `Sipariş iptal edildi; ${money(refundedKurus)} tutarındaki ödemen ${new Date(order.refunded_at).toLocaleDateString("tr-TR",{timeZone:"Europe/Istanbul"})} tarihinde iade edildi. Kartına yansıması bankana göre birkaç iş günü sürebilir.`
      : "Sipariş iptal edildi ve ödemen iade edildi. İadenin kartına yansıması bankana göre birkaç iş günü sürebilir.")
    : order.status==="pending" ? "Siparişin alındı. Fiyat, stok ve sevkiyat için seninle iletişime geçeceğiz. Henüz ödeme alınmadı." : `Sipariş durumu: ${orderStatus[order.status]}.`;
  const payNow=!linkView && awaiting && paymentsEnabled();
  const error=query.odeme ? paymentErrors[query.odeme] ?? null : null;
  // An order already cancelled (expiry, operations) needs no "cannot cancel" message: its notice explains it.
  // "odendi" invites a cancel from the button below, so it shows only while that button does.
  const hiddenCancelMessage=(query.iptal==="kapali" && order.status==="cancelled") || (query.iptal==="odendi" && !pendingCancel && !awaitingCancel);
  const cancelMessage=query.iptal && !hiddenCancelMessage ? cancelMessages[query.iptal] ?? null : null;
  const returnMessage=admin && query.iade && Object.hasOwn(returnMessages,query.iade) ? returnMessages[query.iade] : null;
  const date=new Date(order.created_at);
  const metaDate=`${date.toLocaleDateString("tr-TR",{day:"numeric",month:"long",year:"numeric",timeZone:"Europe/Istanbul"})}, ${date.toLocaleTimeString("tr-TR",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Istanbul"})}`;
  const paymentIcon=order.payment_status==="paid" ? "circle-check" : order.payment_status==="on_account" ? "info" : order.payment_status==="awaiting" ? "clock" : order.payment_status==="refunded" || order.payment_status==="refund_required" ? "undo-2" : "circle-alert";
  const row="flex items-baseline justify-between gap-4";
  const value="m-0 text-right tabular-nums";
  const trackUrl=shipment && order.tracking_url;
  const cancelAction=pendingCancel ? cancelButton("pending") : awaitingCancel ? cancelButton("awaiting_payment") : null;
  return <section className="mx-auto min-h-[55vh] w-full max-w-[1280px] px-8 pt-7 pb-14 max-[600px]:px-5 max-[600px]:pt-6 max-[600px]:pb-10"><p className={eyebrow}>SİPARİŞ #{order.number}</p><h1 className="mb-2 text-[32px] leading-[42px] font-semibold tracking-[-0.7px] wrap-anywhere max-[600px]:text-[27px] max-[600px]:leading-[35px]">{orderStatus[order.status]}</h1>
    <p className={cn(muted,"mb-5")}><time dateTime={date.toISOString()}>{metaDate}</time>{order.discount_percent>0 && ` · %${order.discount_percent} servis indirimi`}</p>
    <OrderProgress order={order}/>{mine && !admin && order.payment_status==="paid" && purchaseEventOpen(order.paid_at,new Date()) && <TrackPurchase orderId={order.id}/>}{refundPending && <TrackRefund orderId={order.id}/>}
    {error && <Alert className={cn(storeErrorBox,"mb-3")}>{error}</Alert>}
    {returnMessage && <Alert role={returnMessage.error ? "alert" : "status"} className={cn(returnMessage.error ? storeErrorBox : noticeBox,"mb-3")}>{returnMessage.text}</Alert>}
    {linkView && <Alert role="note" className={cn(noticeBox,"mb-3")}><p>Bu sayfayı e-postandaki bağlantıyla görüntülüyorsun. {awaiting ? "Ödeme, iptal ya da değişiklik" : "İptal ya da değişiklik"} için siparişi verdiğin tarayıcıyı kullan.{canReview && " Teslim edilen ürünleri bu bağlantıdan değerlendirebilirsin."}</p><p>Bu tarayıcıya erişemiyorsan bize ulaş: <a href={`mailto:${contactEmail}`} className={contactLink}>{contactEmail}</a> · <a href={`tel:${contactPhone}`} className={cn(contactLink,"whitespace-nowrap")}>{aboutContact.phone}</a></p></Alert>}
    {cancelMessage && <Alert role={cancelMessage.error ? "alert" : "status"} className={cn(cancelMessage.error ? storeErrorBox : noticeBox,"mb-3")}>{cancelMessage.text}</Alert>}
    <Card className={cn(panel,"mb-6 gap-3 ring-0")}>
      <p role="status" className="m-0 text-[15px] leading-6">{order.payment_status==="on_account" && <StoreIcon name="info" className="mr-1.5 inline-block size-4 align-text-bottom"/>}{notice}</p>
      {payNow && order.installment_count>1 && <Alert role="note" className={noticeBox}>Siparişin {order.installment_count} taksitli{Number(order.installment_fee_kurus)>0 ? " (vade farkı dahil)" : `, ${NO_FEE_LABEL}`} toplamla oluşturuldu. {installmentHint(order.installment_count)}.</Alert>}
      {payNow && <PayButton orderId={order.id} total={total} installments={order.installment_count}/>}
      {payNow && <p className={panelMuted}>{PAYMENT_NOTICE}{order.payment_due_at && <><br/>Son ödeme zamanı: <time dateTime={new Date(order.payment_due_at).toISOString()}>{time(order.payment_due_at)}</time></>}</p>}
      {canReview && <Button nativeButton={false} className={cn(storeButton({ intent: allReviewed ? "secondary" : "primary", size: "lg" }), "w-full")} render={<Link href={`/siparis/${order.id}/degerlendirme`}/>}>{allReviewed ? "Değerlendirmelerini gör" : "Ürünlerini değerlendir"}</Button>}
      {trackUrl && <Button nativeButton={false} className={cn(storeButton({ intent: "primary", size: "lg" }), "w-full")} render={<a href={order.tracking_url ?? undefined} target="_blank" rel="noopener noreferrer"/>}>Kargoyu takip et<span className="sr-only"> (yeni sekmede açılır)</span></Button>}
      {cancelAction && <div className="flex flex-wrap items-center gap-x-3 border-t border-border pt-3">{pendingCancel && <p className={cn(muted,"m-0")}>Teyitten önce siparişini iptal edebilirsin.</p>}{cancelAction}</div>}
    </Card>
    {!linkView && order.payment_status==="awaiting" && <PaymentWatcher orderId={order.id} state={`${order.status}:${order.payment_status}`}/>}
    <div className="mb-8 flex flex-col gap-6 min-[600px]:grid min-[600px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] min-[600px]:items-start">
      <div className="min-w-0 max-[600px]:contents"><Card className={cn(panel,"min-w-0 gap-0 ring-0 max-[600px]:order-2")}><h2 className={panelTitle}>Sipariş ürünleri</h2>{items.map(p=><div key={p.product_id} className="flex items-start justify-between gap-6 border-b border-border py-4 last:border-b-0 wrap-anywhere max-[600px]:flex-col max-[600px]:gap-2"><div className="min-w-0"><strong className="font-semibold">{p.name}</strong><p className={panelMuted}>{p.code} · {p.quantity} adet × {money(Number(p.unit_price_kurus))}</p>
        {admin && p.pricing_snapshot?.checkout_mode==="snapshot" && typeof p.pricing_snapshot.observed_at==="string" && <small className="text-sm leading-[22px] text-muted-foreground">Tedarikçi anlık görüntüsü: {time(new Date(p.pricing_snapshot.observed_at))}</small>}
        {(()=>{ const vehicle=parseGarageVehicle(p.vehicle); return vehicle && <p className={panelMuted}>Araç: {garageVehicleLabel(vehicle)}</p>; })()}
        {lineReviews && <p className={panelMuted}>{(()=>{ const review=lineReviews.get(p.product_id); return review ? `Değerlendirildi · ${reviewStatusLabel[review.status]}` : "Henüz değerlendirmedin"; })()}</p>}
        {admin && p.fitment_level && <p className={panelMuted}>Uyumluluk (sipariş anında): {fitmentLevelLabels[p.fitment_level]}</p>}
        {admin && <ReturnBlock orderId={order.id} productId={p.product_id} ordered={p.quantity} shipment={shipment} returns={returns.filter(r=>r.product_id===p.product_id)} pending={pendingReturns.filter(r=>r.product_id===p.product_id)}/>}
      </div><strong className="shrink-0 font-semibold tabular-nums">{money(lineTotal(p))}</strong></div>)}
      {snapshotNoteTexts.map(text=><p key={text} className={cn(muted,"mt-3")}>{text}</p>)}
      </Card></div>
      <div className="flex min-w-0 flex-col gap-6 max-[600px]:contents">
        <Card className={cn(panel,"min-w-0 gap-3 ring-0 max-[600px]:order-1")}><h2 className={panelTitle}>Ödeme özeti</h2>
          <dl className="m-0 grid gap-2.5 text-sm leading-5">
            <div className={row}><dt>Ürün toplamı</dt><dd className={value}>{money(Number(order.subtotal_kurus))}</dd></div>
            {order.discount_percent>0 && <div className={row}><dt>Servis indirimi</dt><dd className={value}>%{order.discount_percent} uygulandı</dd></div>}
            <div className={row}><dt>Kargo</dt><dd className={value}>{Number(order.shipping_kurus) ? money(Number(order.shipping_kurus)) : order.payment_status==="none" ? "Teyitte belirlenir" : "Ücretsiz"}</dd></div>
            {Number(order.installment_fee_kurus)>0 ? <div className={row}><dt>Vade farkı ({order.installment_count} taksit)</dt><dd className={value}>{money(Number(order.installment_fee_kurus))}</dd></div>
              : isNoFeeInstallment({count:order.installment_count,feeKurus:0}) && <div className={row}><dt>Ödeme</dt><dd className={value}>{order.installment_count} taksit · {NO_FEE_LABEL}</dd></div>}
            <div className={cn(row,"text-base font-semibold")}><dt>Toplam <small className="font-normal text-muted-foreground">(KDV dahil)</small></dt><dd className={cn(value,"text-lg")}>{total}</dd></div>
          </dl>
          <Separator/>
          <dl className="m-0 grid gap-2.5 text-sm leading-5">
            <div className={row}><dt>Ödeme durumu</dt><dd className="m-0 flex items-center gap-1.5 text-right"><StoreIcon name={paymentIcon} className="size-4 shrink-0"/>{paymentStatus[order.payment_status]}</dd></div>
            {order.paid_at && <div className={row}><dt>Ödeme zamanı</dt><dd className={value}>{time(order.paid_at)}</dd></div>}
            {order.payment_status==="refunded" && order.refunded_at && <div className={row}><dt>İade</dt><dd className={value}>İade edilen: {money(refundedKurus)}, {new Date(order.refunded_at).toLocaleDateString("tr-TR",{timeZone:"Europe/Istanbul"})}</dd></div>}
          </dl>
          {order.payment_status==="paid" && <p className={cn(panelMuted,"m-0")}>Ödeme TAMI güvenli ödeme sayfasında kartla alındı.</p>}
        </Card>
        <Card className={cn(panel,"min-w-0 gap-1 ring-0 max-[600px]:order-3")}><h2 className={panelTitle}>Teslimat bilgileri</h2><p className={panelText}>{order.customer_name}</p><p className={panelText}>{order.email} · {order.phone}</p><p className={cn(panelText,"whitespace-pre-wrap wrap-anywhere")}>{order.address}</p>{order.note && <p className={panelText}>Not: {order.note}</p>}{invoice && <p className={cn(panelText,"wrap-anywhere")}>Fatura: {invoiceTypes.corporate} · {invoice}</p>}{invoiceAddress && <p className={cn(panelText,"whitespace-pre-wrap wrap-anywhere")}>Fatura adresi: {invoiceAddress}</p>}</Card>
        {shipment && <Card className={cn(panel,"min-w-0 gap-1 ring-0 max-[600px]:order-4")}><h2 className={panelTitle}>Kargo takibi</h2>
          {order.carrier ? <><p className={panelText}>{carrierLabel(order.carrier,order.carrier_name)}</p>{order.tracking_no && <p className={cn(panelText,"wrap-anywhere")}>Takip no: <strong className="font-semibold">{order.tracking_no}</strong></p>}
            {!order.tracking_url && <p className={panelMuted}>Takip numarasıyla kargo firmasının sitesinden sorgulayabilirsin.</p>}</>
            : <p className={panelMuted}>{order.status==="delivered" ? "Bu sipariş için kargo bilgisi kayıtlı değil." : "Kargo bilgisi henüz eklenmedi."}</p>}
          {order.shipped_at && <p className={panelMuted}>Kargoya veriliş: {time(order.shipped_at)}</p>}
          {order.delivered_at && <p className={panelMuted}>Teslim: {time(order.delivered_at)}</p>}</Card>}
        {agreement && <Card className={cn(panel,"min-w-0 gap-1 ring-0 max-[600px]:order-5")}><h2 className={panelTitle}>Sözleşmeler</h2><p className={panelText}>Ön bilgilendirme formunu ve mesafeli satış sözleşmesini {time(agreement.accepted_at)} tarihinde onayladın.</p><Link href={`/siparis/${order.id}/sozlesme`} className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-sm leading-5 font-medium text-primary hover:underline">Sözleşme kopyasını görüntüle<span aria-hidden>→</span></Link></Card>}
      </div>
    </div>
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 max-[600px]:flex-col-reverse max-[600px]:items-stretch">{mine && <Link href="/siparisler" className="inline-flex min-h-11 items-center text-sm leading-5 font-medium text-primary hover:underline">← Siparişlerime dön</Link>}<Button variant="outline" nativeButton={false} className={storeButton({ intent: "outline", size: "lg" })} render={<Link href={catalogPath}/>}>Alışverişe devam et</Button></div>
  </section>;
}
