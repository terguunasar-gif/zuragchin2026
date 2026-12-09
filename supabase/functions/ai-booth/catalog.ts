// AI каталогийн селфи: төлбөрийн өмнө зөвхөн тамгатай жишээ.
// HD файл хувийн саванд үлдэнэ. Клиент рүү төлсний дараа л гарна.
//
//   POST /catalog/preview          селфи + загвар → жишээ (төлбөргүй)
//   POST /catalog/status           төлөв. preview зөвхөн тамгатай. HD байхгүй.
//   POST /catalog/invoice          нэвтэрсэн, зөвшөөрсөн → QPay
//   POST /catalog/qpay-callback    QPay
//   POST /catalog/download         төлсний дараа HD-ийн богино холбоос

import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2";
import { buildPrompt, imageSizeFor } from "./prompt.ts";
import { GeminiError, generateImage, InlineImage } from "./gemini.ts";
import { PREVIEW_JPEG_QUALITY, PREVIEW_LONG_SIDE, PREVIEW_MAX_BYTES, stampPreview } from "./stamp.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY") ?? "";
const GEMINI_MODEL = Deno.env.get("GEMINI_IMAGE_MODEL") ?? "gemini-3.1-flash-image";

const QPAY_BASE = (Deno.env.get("QPAY_BASE_URL") || "https://merchant.qpay.mn/v2").replace(/\/+$/, "");
const QPAY_USERNAME = Deno.env.get("QPAY_USERNAME") ?? "";
const QPAY_PASSWORD = Deno.env.get("QPAY_PASSWORD") ?? "";
const QPAY_INVOICE_CODE = Deno.env.get("QPAY_INVOICE_CODE") ?? "";

const BUCKET = "ai-booth";
const CATALOG_PRICE_MNT = 5000;
const MAX_INPUT_BYTES = 8 * 1024 * 1024;
const PREVIEW_TTL_MS = 2 * 24 * 60 * 60 * 1000;
const RATE_PER_IP_HOUR = 8;
const RATE_GLOBAL_HOUR = 120;
const HD_URL_SECONDS = 180;

const db: SupabaseClient = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false },
});

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

interface CatalogOrder {
  id: string;
  template_id: string;
  access_key: string;
  status: string;
  amount_mnt: number;
  buyer_id: string | null;
  buyer_email: string;
  qpay_invoice_id: string;
  qpay_payment_id: string;
  qpay_qr_image: string;
  qpay_qr_text: string;
  qpay_urls: unknown;
  paid_at: string | null;
  input_path: string;
  hd_path: string;
  preview_path: string;
  error: string;
  expires_at: string;
}

interface TemplateRow {
  id: string;
  name: string;
  scene_prompt: string;
  composition_overrides: Record<string, string> | null;
  style_ref_url: string;
  aspect_ratio: string;
  allow_text: boolean | null;
  is_active: boolean;
}

export async function routeCatalog(req: Request, path: string): Promise<Response> {
  try {
    if (req.method === "POST" && path === "/catalog/preview") return json(await createPreview(req));
    if (req.method === "POST" && path === "/catalog/status") return json(await catalogStatus(req));
    if (req.method === "POST" && path === "/catalog/invoice") return json(await createInvoice(req));
    if (req.method === "POST" && path === "/catalog/qpay-callback") {
      const url = new URL(req.url);
      await qpayCallback(url.searchParams.get("order") ?? "", await req.json().catch(() => ({})));
      return json({ ok: true });
    }
    if (req.method === "POST" && path === "/catalog/download") return json(await downloadHd(req));
    return json({ error: "Not found", path }, 404);
  } catch (err) {
    if (err instanceof HttpError) return json({ error: err.message }, err.status);
    throw err;
  }
}

async function createPreview(req: Request) {
  if (!GEMINI_API_KEY) {
    throw new HttpError(503, "AI түр ажиллахгүй байна. GEMINI_API_KEY тохируулаагүй.");
  }
  const body = await readJson(req);
  const templateId = str(body.templateId);
  if (!isUuid(templateId)) throw new HttpError(400, "Загвар олдсонгүй");

  const ip = clientIp(req);
  await assertRateLimit(ip);
  cleanupExpired().catch((e) => console.error("catalog cleanup failed:", e));

  const { data: tpl } = await db.from("ai_templates").select("*").eq("id", templateId).maybeSingle<TemplateRow>();
  if (!tpl || !tpl.is_active) throw new HttpError(400, "Загвар олдсонгүй");

  const input = decodeImage(body.image, MAX_INPUT_BYTES, "Зураг");
  const id = crypto.randomUUID();
  const accessKey = crypto.randomUUID().replace(/-/g, "");
  const inputPath = `catalog/${id}/input.${extFor(input.mimeType)}`;
  let previewPath = "";

  try {
    await upload(inputPath, input.bytes, input.mimeType);

    const images: InlineImage[] = [{ mimeType: input.mimeType, data: input.base64 }];
    let hasStyleRef = false;
    if (tpl.style_ref_url) {
      const ref = await fetchAsInline(tpl.style_ref_url).catch(() => null);
      if (ref) {
        images.push(ref);
        hasStyleRef = true;
      }
    }

    // Нэг зураг дээрх бүх хүнийг (1–4) үлдээнэ. Хүний тоог тусад нь асуухгүй.
    const prompt = buildPrompt({
      scenePrompt: tpl.scene_prompt,
      peopleCount: null,
      compositionOverrides: tpl.composition_overrides,
      hasStyleRef,
      allowText: tpl.allow_text === true,
    });

    let result;
    try {
      result = await generateImage({
        apiKey: GEMINI_API_KEY,
        model: GEMINI_MODEL,
        prompt,
        images,
        aspectRatio: tpl.aspect_ratio || "3:4",
        imageSize: imageSizeFor(null),
      });
    } catch (e) {
      if (e instanceof GeminiError && !e.retryable) throw e;
      result = await generateImage({
        apiKey: GEMINI_API_KEY,
        model: GEMINI_MODEL,
        prompt,
        images,
        aspectRatio: tpl.aspect_ratio || "3:4",
        imageSize: imageSizeFor(null),
      });
    }

    const hdBytes = base64ToBytes(result.image.data);
    const hdMime = result.image.mimeType || "image/jpeg";
    const storedHd = `catalog/${id}/hd.${extFor(hdMime)}`;
    await upload(storedHd, hdBytes, hdMime);

    const previewBytes = await makeStampedPreview(hdBytes);
    previewPath = `catalog/${id}/preview.jpg`;
    await upload(previewPath, previewBytes, "image/jpeg");

    const { error } = await db.from("ai_catalog_orders").insert({
      id,
      template_id: tpl.id,
      access_key: accessKey,
      status: "preview_ready",
      amount_mnt: CATALOG_PRICE_MNT,
      input_path: inputPath,
      hd_path: storedHd,
      preview_path: previewPath,
      client_ip: ip,
      expires_at: new Date(Date.now() + PREVIEW_TTL_MS).toISOString(),
    });
    if (error) throw new Error(`order insert failed: ${error.message}`);

    return {
      orderId: id,
      key: accessKey,
      status: "preview_ready",
      amount: CATALOG_PRICE_MNT,
      templateId: tpl.id,
      templateName: tpl.name,
      preview: `data:image/jpeg;base64,${bytesToBase64(previewBytes)}`,
    };
  } catch (e) {
    await db.storage.from(BUCKET).remove([inputPath, `catalog/${id}/hd.jpg`, `catalog/${id}/hd.png`, `catalog/${id}/hd.webp`, previewPath].filter(Boolean));
    const msg = e instanceof Error ? e.message : String(e);
    console.error("catalog preview failed:", msg);
    if (e instanceof HttpError) throw e;
    throw new HttpError(502, friendlyError(msg));
  }
}

/** HD-г хэзээ ч буцаахгүй. Зөвхөн аль хэдийн тамгатай preview.jpg. */
async function makeStampedPreview(hdBytes: Uint8Array): Promise<Uint8Array> {
  // Зөвхөн каталогийн жишээнд. Амжилтгүй бол арга хэмжээний бүүт хэвээр ажиллана.
  const { Image } = await import("npm:imagescript@1.2.17");
  const img = await Image.decode(hdBytes);
  const long = Math.max(img.width, img.height);
  const scale = Math.min(1, PREVIEW_LONG_SIDE / long);
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  if (scale < 1) img.resize(w, h);
  if (Math.max(img.width, img.height) > PREVIEW_LONG_SIDE + 2) {
    throw new HttpError(500, "Жишээ зураг үүсгэж чадсангүй");
  }
  stampPreview(img.bitmap, img.width, img.height);
  let quality = PREVIEW_JPEG_QUALITY;
  let jpeg = await img.encodeJPEG(quality);
  while (jpeg.byteLength > PREVIEW_MAX_BYTES && quality > 18) {
    quality -= 6;
    jpeg = await img.encodeJPEG(quality);
  }
  if (jpeg.byteLength > PREVIEW_MAX_BYTES) {
    throw new HttpError(500, "Жишээ зураг үүсгэж чадсангүй");
  }
  return jpeg;
}

async function catalogStatus(req: Request) {
  const body = await readJson(req);
  const order = await loadAuthorized(str(body.orderId), str(body.key), req, false);
  const fresh = await settleExpiry(await refreshPayment(order));
  const includePreview = body.includePreview !== false;
  const out: Record<string, unknown> = {
    orderId: fresh.id,
    status: fresh.status,
    amount: fresh.amount_mnt,
    templateId: fresh.template_id,
    templateName: await templateName(fresh.template_id),
    expiresAt: fresh.expires_at,
    invoiceId: fresh.qpay_invoice_id || '',
  };
  if (fresh.status === "pending_payment") {
    out.qrImage = fresh.qpay_qr_image;
    out.qrText = fresh.qpay_qr_text;
    out.urls = Array.isArray(fresh.qpay_urls) ? fresh.qpay_urls : [];
  }
  if (includePreview && fresh.preview_path && fresh.status !== "expired") {
    out.preview = await previewDataUrl(fresh.preview_path);
  }
  if (fresh.status === "failed" && fresh.error) out.error = friendlyError(fresh.error);
  return out;
}

async function createInvoice(req: Request) {
  const body = await readJson(req);
  if (body.licenseAccepted !== true) throw new HttpError(400, "Нөхцөлийг зөвшөөрч тэмдэглэнэ үү");
  const user = await userFromRequest(req);
  if (!user) throw new HttpError(401, "Нэвтэрнэ үү");
  const { data: profile } = await db.from("users").select("id").eq("id", user.id).maybeSingle();
  if (!profile) throw new HttpError(400, "Бүртгэл дутуу байна. Дахин нэвтэрнэ үү.");

  let order = await loadAuthorized(str(body.orderId), str(body.key), req, true);
  order = await settleExpiry(await refreshPayment(order));
  if (order.status === "expired") throw new HttpError(410, "Жишээ зургийн хугацаа дууссан. Дахин селфи авна уу.");
  if (order.status === "paid") return { status: "paid", amount: order.amount_mnt, invoiceId: order.qpay_invoice_id };
  if (order.status !== "preview_ready" && order.status !== "pending_payment") {
    throw new HttpError(409, "Энэ зургийг төлөх боломжгүй");
  }
  if (new Date(order.expires_at).getTime() < Date.now() && order.status !== "pending_payment") {
    throw new HttpError(410, "Жишээ зургийн хугацаа дууссан. Дахин селфи авна уу.");
  }

  if (order.status === "pending_payment" && order.qpay_invoice_id && order.qpay_qr_image) {
    await db.from("ai_catalog_orders").update({
      buyer_id: user.id,
      buyer_email: user.email,
      license_accepted_at: now(),
      updated_at: now(),
    }).eq("id", order.id);
    return invoicePayload(order);
  }

  const name = await templateName(order.template_id);
  let invoice;
  try {
    const token = await qpayToken();
    invoice = await qpayCreateInvoice(token, {
      amount: order.amount_mnt,
      description: `Zuragchin.mn AI зураг — ${name.slice(0, 40)}`,
      callbackUrl: `${SUPABASE_URL}/functions/v1/ai-booth/catalog/qpay-callback?order=${order.id}`,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("catalog QPay invoice error:", msg);
    throw new HttpError(502, "QPay нэхэмжлэх үүсгэж чадсангүй. Дахин оролдоно уу.");
  }

  const patch = {
    status: "pending_payment",
    buyer_id: user.id,
    buyer_email: user.email,
    license_accepted_at: now(),
    expires_at: new Date(Date.now() + PREVIEW_TTL_MS).toISOString(),
    qpay_invoice_id: String(invoice.invoice_id ?? ""),
    qpay_qr_image: String(invoice.qr_image ?? ""),
    qpay_qr_text: String(invoice.qr_text ?? ""),
    qpay_urls: invoice.urls ?? [],
    updated_at: now(),
  };
  const { error } = await db.from("ai_catalog_orders").update(patch).eq("id", order.id).in("status", ["preview_ready", "pending_payment"]);
  if (error) throw new Error(`invoice update failed: ${error.message}`);
  return invoicePayload({ ...order, ...patch, amount_mnt: order.amount_mnt });
}

function invoicePayload(order: {
  amount_mnt: number;
  qpay_invoice_id: string;
  qpay_qr_image: string;
  qpay_qr_text: string;
  qpay_urls: unknown;
}) {
  return {
    status: "pending_payment",
    amount: order.amount_mnt,
    invoiceId: order.qpay_invoice_id,
    qrImage: order.qpay_qr_image,
    qrText: order.qpay_qr_text,
    urls: Array.isArray(order.qpay_urls) ? order.qpay_urls : [],
  };
}

async function downloadHd(req: Request) {
  const body = await readJson(req);
  const order = await loadAuthorized(str(body.orderId), str(body.key), req, false);
  const fresh = await refreshPayment(order);
  if (!fresh.paid_at && fresh.status !== "paid") throw new HttpError(402, "Төлбөр хараахан төлөгдөөгүй байна");
  if (fresh.status === "expired" || new Date(fresh.expires_at).getTime() < Date.now() || !fresh.hd_path) {
    throw new HttpError(410, "Татах хугацаа дууссан");
  }
  const downloadUrl = await signedUrl(fresh.hd_path, HD_URL_SECONDS);
  return { downloadUrl, filename: hdFilename(fresh.hd_path) };
}

async function qpayCallback(orderId: string, body: Record<string, unknown>) {
  let invoiceId = typeof body.invoice_id === "string" ? body.invoice_id : "";
  if (isUuid(orderId)) {
    const { data } = await db.from("ai_catalog_orders").select("qpay_invoice_id").eq("id", orderId).maybeSingle();
    if (data?.qpay_invoice_id) invoiceId = data.qpay_invoice_id;
  }
  if (!invoiceId) return;
  const { data: order } = await db.from("ai_catalog_orders").select("id, status").eq("qpay_invoice_id", invoiceId).maybeSingle();
  if (!order || order.status !== "pending_payment") return;
  const paid = await checkQpayPaid(invoiceId);
  if (paid.isPaid) await markPaid(order.id, paid.paymentId);
}

async function refreshPayment(order: CatalogOrder): Promise<CatalogOrder> {
  if (order.status !== "pending_payment" || !order.qpay_invoice_id) return order;
  const paid = await checkQpayPaid(order.qpay_invoice_id);
  if (!paid.isPaid) return order;
  await markPaid(order.id, paid.paymentId);
  return await loadOrder(order.id);
}

async function markPaid(orderId: string, paymentId: string) {
  const days = await downloadDays();
  const exp = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
  const { data: rows } = await db.from("ai_catalog_orders")
    .update({
      status: "paid",
      paid_at: now(),
      qpay_payment_id: paymentId,
      expires_at: exp,
      updated_at: now(),
    })
    .eq("id", orderId)
    .eq("status", "pending_payment")
    .select("id, amount_mnt");
  const row = rows?.[0];
  if (!row) return;
  try {
    if (row.amount_mnt > 0) await db.rpc("increment_platform_wallet", { p_amount: row.amount_mnt });
  } catch (e) {
    console.error("catalog wallet credit failed (order paid anyway):", e);
  }
}

/** key таарвал хүчинтэй. Нэвтэрсэн эзэн төлсний дараа түлхүүргүйгээр авна. */
async function loadAuthorized(orderId: string, key: string, req: Request, allowBuyerPending: boolean): Promise<CatalogOrder> {
  if (!isUuid(orderId)) throw new HttpError(404, "Захиалга олдсонгүй");
  const order = await loadOrder(orderId);
  if (key && timingSafeEqual(order.access_key, key)) return order;
  const user = await userFromRequest(req);
  const buyer = !!user && order.buyer_id === user.id;
  if (buyer && (order.status === "paid" || (allowBuyerPending && order.status === "pending_payment"))) return order;
  throw new HttpError(404, "Захиалга олдсонгүй");
}

async function loadOrder(orderId: string): Promise<CatalogOrder> {
  const { data } = await db.from("ai_catalog_orders").select("*").eq("id", orderId).maybeSingle<CatalogOrder>();
  if (!data) throw new HttpError(404, "Захиалга олдсонгүй");
  return data;
}

/** Төлбөр баталгаажаагүй, хугацаа дууссан захиалгын HD файлыг устгана. */
async function settleExpiry(order: CatalogOrder): Promise<CatalogOrder> {
  if (order.status === "paid" || order.status === "expired") return order;
  if (new Date(order.expires_at).getTime() >= Date.now()) return order;
  await expireOrder(order);
  return { ...order, status: "expired", hd_path: "", preview_path: "", input_path: "" };
}

async function expireOrder(order: CatalogOrder) {
  const paths = [order.input_path, order.hd_path, order.preview_path].filter(Boolean);
  if (paths.length) await db.storage.from(BUCKET).remove(paths);
  await db.from("ai_catalog_orders").update({
    status: "expired",
    input_path: "",
    hd_path: "",
    preview_path: "",
    updated_at: now(),
  }).eq("id", order.id).neq("status", "expired");
}

async function cleanupExpired() {
  const { data: rows } = await db.from("ai_catalog_orders")
    .select("*")
    .lt("expires_at", now())
    .neq("status", "expired")
    .limit(25);
  for (const row of (rows ?? []) as CatalogOrder[]) await expireOrder(row);
}

async function assertRateLimit(ip: string) {
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const [{ count: mine }, { count: all }] = await Promise.all([
    db.from("ai_catalog_orders").select("id", { count: "exact", head: true }).eq("client_ip", ip).gte("created_at", since),
    db.from("ai_catalog_orders").select("id", { count: "exact", head: true }).gte("created_at", since),
  ]);
  if ((mine ?? 0) >= RATE_PER_IP_HOUR || (all ?? 0) >= RATE_GLOBAL_HOUR) {
    throw new HttpError(429, "Богино хугацаанд хэт олон зураг үүсгэлээ. Түр хүлээгээд дахин оролдоно уу.");
  }
}

async function previewDataUrl(path: string): Promise<string> {
  const { data, error } = await db.storage.from(BUCKET).download(path);
  if (error || !data) throw new HttpError(404, "Жишээ зураг олдсонгүй");
  const bytes = new Uint8Array(await data.arrayBuffer());
  if (bytes.byteLength > PREVIEW_MAX_BYTES) throw new HttpError(500, "Жишээ зураг олдсонгүй");
  return `data:image/jpeg;base64,${bytesToBase64(bytes)}`;
}

async function templateName(id: string): Promise<string> {
  const { data } = await db.from("ai_templates").select("name").eq("id", id).maybeSingle();
  return String(data?.name ?? "AI зураг");
}

async function downloadDays(): Promise<number> {
  const { data } = await db.from("platform_settings").select("value").eq("key", "purchase_download_days").maybeSingle();
  const v = Number(data?.value);
  return Number.isFinite(v) && v > 0 ? Math.round(v) : 14;
}

async function userFromRequest(req: Request): Promise<{ id: string; email: string } | null> {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!jwt || jwt === ANON_KEY || jwt === SERVICE_KEY) return null;
  const { data, error } = await db.auth.getUser(jwt);
  if (error || !data.user || data.user.is_anonymous) return null;
  return { id: data.user.id, email: normalizeEmail(data.user.email) ?? "" };
}

function normalizeEmail(raw: unknown): string | null {
  const s = String(raw ?? "").trim().toLowerCase();
  if (s.length < 6 || s.length > 254) return null;
  if (!/^[a-z0-9._%+-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(s)) return null;
  return s;
}

function clientIp(req: Request): string {
  const forwarded = (req.headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const ip = forwarded[0] || req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || "";
  return ip.slice(0, 64);
}

function decodeImage(value: unknown, maxBytes: number, label: string) {
  if (typeof value !== "string" || value.length < 100) throw new HttpError(400, `${label} хоосон байна`);
  const m = value.match(/^data:(image\/(?:jpeg|png|webp));base64,(.*)$/s);
  const mimeType = m ? m[1] : "image/jpeg";
  const base64 = (m ? m[2] : value).replace(/\s/g, "");
  if (base64.length * 0.75 > maxBytes) throw new HttpError(413, `${label} хэт том байна`);
  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(base64);
  } catch {
    throw new HttpError(400, `${label} буруу форматтай байна`);
  }
  if (!looksLikeImage(bytes)) throw new HttpError(400, `${label} зураг биш байна`);
  return { mimeType, base64, bytes };
}

function looksLikeImage(b: Uint8Array): boolean {
  if (b.length < 12) return false;
  const jpeg = b[0] === 0xff && b[1] === 0xd8;
  const png = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  const webp = b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
  return jpeg || png || webp;
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

async function fetchAsInline(url: string): Promise<InlineImage> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`ref fetch ${res.status}`);
  const mimeType = res.headers.get("content-type")?.split(";")[0] ?? "image/jpeg";
  const bytes = new Uint8Array(await res.arrayBuffer());
  return { mimeType, data: bytesToBase64(bytes) };
}

async function upload(path: string, bytes: Uint8Array, contentType: string) {
  const { error } = await db.storage.from(BUCKET).upload(path, bytes, { contentType, upsert: true });
  if (error) throw new Error(`storage upload failed: ${error.message}`);
}

async function signedUrl(path: string, seconds: number): Promise<string> {
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(path, seconds);
  if (error || !data?.signedUrl) throw new Error(`signed url failed: ${error?.message}`);
  return data.signedUrl;
}

function extFor(mime: string) {
  return mime === "image/png" ? "png" : mime === "image/webp" ? "webp" : "jpg";
}

function hdFilename(path: string): string {
  if (path.endsWith(".png")) return "zuragchin-ai.png";
  if (path.endsWith(".webp")) return "zuragchin-ai.webp";
  return "zuragchin-ai.jpg";
}

function friendlyError(raw: string): string {
  if (/safety|blocked|prohibited|SAFETY|IMAGE_SAFETY/i.test(raw)) {
    return "AI энэ зургийг боловсруулахаас татгалзлаа. Өөр зургаар дахин оролдоно уу.";
  }
  if (/GEMINI_API_KEY/i.test(raw)) return "AI түр ажиллахгүй байна. Дараа дахин оролдоно уу.";
  if (/\b429\b|RESOURCE_EXHAUSTED|quota|rate limit/i.test(raw)) return "AI сервер завгүй байна. Хэдэн секундийн дараа дахин оролдоно уу.";
  return "Зураг үүсгэхэд алдаа гарлаа. Дахин оролдоно уу.";
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function isUuid(s: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function now() {
  return new Date().toISOString();
}

async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    return body && typeof body === "object" ? body as Record<string, unknown> : {};
  } catch {
    throw new HttpError(400, "Буруу хүсэлт");
  }
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

let cachedToken: { value: string; expires: number } | null = null;

async function qpayToken(): Promise<string> {
  if (cachedToken && cachedToken.expires > Date.now()) return cachedToken.value;
  const res = await fetch(`${QPAY_BASE}/auth/token`, {
    method: "POST",
    headers: { Authorization: `Basic ${btoa(`${QPAY_USERNAME}:${QPAY_PASSWORD}`)}` },
  });
  if (!res.ok) throw new Error(`QPay token failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  cachedToken = { value: data.access_token, expires: Date.now() + 30 * 60 * 1000 };
  return data.access_token;
}

async function qpayCreateInvoice(token: string, p: { amount: number; description: string; callbackUrl: string }) {
  const res = await fetch(`${QPAY_BASE}/invoice`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      invoice_code: QPAY_INVOICE_CODE,
      sender_invoice_no: crypto.randomUUID().slice(0, 16),
      invoice_receiver_code: "terminal",
      sender_branch_code: "BRANCH1",
      invoice_description: p.description,
      sender_staff_code: "aibooth",
      amount: p.amount,
      callback_url: p.callbackUrl,
    }),
  });
  if (!res.ok) throw new Error(`QPay invoice failed: ${res.status} ${await res.text()}`);
  return await res.json();
}

async function checkQpayPaid(invoiceId: string): Promise<{ isPaid: boolean; paymentId: string }> {
  try {
    const token = await qpayToken();
    const res = await fetch(`${QPAY_BASE}/payment/check`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        object_type: "INVOICE",
        object_id: invoiceId,
        offset: { page_number: 1, page_limit: 100 },
      }),
    });
    if (!res.ok) return { isPaid: false, paymentId: "" };
    const data = await res.json();
    const row = (data.rows ?? []).find((r: { payment_status?: string }) =>
      !r.payment_status || r.payment_status === "PAID"
    );
    return { isPaid: !!row, paymentId: row?.payment_id ?? "" };
  } catch (e) {
    console.error("QPay check failed:", e);
    return { isPaid: false, paymentId: "" };
  }
}
