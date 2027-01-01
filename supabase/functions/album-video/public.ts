// Нүүр хуудасны «Шинэ он 2027» видео: цомоггүй, эхлээд QPay, дараа нь fal.ai.
// Эхлээд Gemini-ээр нэг цэвэр «2026» самбартай эх кадр, дараа нь image-to-video.
// Бэлэн видеонд лого + «Шинэ жилийн мэнд хүргэе!» overlay-г ffmpeg alpha composite-оор наана.

import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2";
import { downloadVeo, pollVeo, startVeo, usingFal } from "../ai-booth/veo.ts";
import { generateImage } from "../ai-booth/gemini.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY") ?? "";
const IMAGE_MODEL = Deno.env.get("GEMINI_IMAGE_MODEL") ?? "gemini-3.1-flash-image";
const VIDEO_MODEL = Deno.env.get("FAL_VIDEO_MODEL") || "google/gemini-omni-flash/v1.2/image-to-video";
const SITE_ORIGIN = (Deno.env.get("PUBLIC_SITE_ORIGIN") || "https://www.zuragchin.mn").replace(/\/+$/, "");

const QPAY_BASE = (Deno.env.get("QPAY_BASE_URL") || "https://merchant.qpay.mn/v2").replace(/\/+$/, "");
const QPAY_USERNAME = Deno.env.get("QPAY_USERNAME") ?? "";
const QPAY_PASSWORD = Deno.env.get("QPAY_PASSWORD") ?? "";
const QPAY_INVOICE_CODE = Deno.env.get("QPAY_INVOICE_CODE") ?? "";

const BUCKET = "public-ai-videos";
const DEFAULT_PRICE = 3000;
const MAX_INPUT_BYTES = 8 * 1024 * 1024;
const RATE_PER_IP_HOUR = 8;
const AUTO_ATTEMPTS = 3;
const MAX_ATTEMPTS = 6;
const SIGNED_SECONDS = 60 * 60;

const db: SupabaseClient = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

/** Start-frame edit: one correct 2026 sign, person facing camera, clothes unchanged. */
export const NY_2027_START_PROMPT = [
  "Edit the uploaded photo into one vertical 9:16 photorealistic night-street frame.",
  "Keep the person's exact face, facial features, hairstyle, skin tone, body and clothing unchanged.",
  "The person stands centered, full body visible, facing the camera, holding a small metal lighter.",
  "Behind them is exactly ONE large orange neon sign. The sign shows exactly four digits, left to right: 2, 0, 2, 6. It reads 2026.",
  "There is only one sign. Do not add a second sign, stacked signs, extra numbers, letters, captions, logos or watermarks.",
  "Wet reflective street, colorful city bokeh, dark night sky with clear empty space at the top of the frame.",
].join(" ");

/** Production prompt. Outfit stays whatever the uploaded person wears. */
export const NY_2027_PROMPT = [
  "Cinematic vertical 9:16 night-street scene, 8 seconds. The first frame is the input image: keep that exact person, face, hair, clothing, and the single neon sign.",
  "The person faces the camera at the start. Keep their exact face, hairstyle, skin tone, body and outfit unchanged for the whole video.",
  "There is exactly ONE neon sign in the scene. At the start it shows exactly four digits: 2 0 2 6. Do not add another sign, stacked signs, extra numbers, letters, captions or logos.",
  "0.0-1.5s: The person stands centered, facing the camera, holding a small metal lighter, the single 2026 sign behind them.",
  "1.5-2.5s: They flick the lighter open and a small flame appears.",
  "2.5-3.5s: Still facing the camera, they toss the lit lighter backward over their shoulder toward the single 2026 sign.",
  "3.5-4.5s: That one sign explodes in a bright orange fireball. When the fire clears, the SAME single sign now shows exactly four digits: 2 0 2 7, burning. The last digit changes from 6 to 7. No second sign appears.",
  "4.5-5.5s: The person puts on black sunglasses. The sign behind them clearly reads 2027.",
  "5.5-8.0s: Slow motion: the person walks toward the camera, sunglasses on, getting closer, while fireworks burst above the burning 2027 sign. The sign stays 2027 for the rest of the video and never returns to 2026. The top of the frame stays clear sky.",
  "No letters, no captions, no watermark. The only digits are 2026 before the explosion and 2027 after it.",
].join(" ");

interface Order {
  id: string;
  template_slug: string;
  template_title: string;
  buyer_id: string | null;
  access_key: string;
  status: string;
  amount_mnt: number;
  qpay_invoice_id: string;
  qpay_payment_id: string;
  qpay_qr_image: string;
  qpay_qr_text: string;
  qpay_urls: unknown;
  paid_at: string | null;
  input_path: string;
  video_path: string;
  poster_path: string;
  share_id: string;
  video_op: string;
  attempts: number;
  error: string;
  client_ip: string;
  updated_at: string;
  expires_at: string;
  created_at: string;
}

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function routePublic(req: Request, path: string): Promise<Response> {
  try {
    if (req.method === "GET" && path === "/public/offer") return json(await offer(req));
    if (req.method === "GET" && path === "/public/share") return json(await publicShare(req));
    if (req.method === "POST" && path === "/public/invoice") return json(await createInvoice(req, await readJson(req)));
    if (req.method === "POST" && path === "/public/coupon-check") return json(await checkCoupon(req, await readJson(req)));
    if (req.method === "POST" && path === "/public/gift-status") return json(await giftStatus(req, await readJson(req)));
    if (req.method === "POST" && path === "/public/status") return json(await status(req, await readJson(req)));
    if (req.method === "POST" && path === "/public/my-videos") return json(await myVideos(req, await readJson(req)));
    if (req.method === "POST" && path === "/public/save-contact") return json(await saveContact(req, await readJson(req)));
    if (req.method === "POST" && path === "/public/recover-request") return json(await recoverRequest(req, await readJson(req)));
    if (req.method === "POST" && path === "/public/recover-videos") return json(await recoverVideos(req));
    if (req.method === "POST" && path === "/public/cleanup-videos") return json(await cleanupVideos());
    if (req.method === "POST" && path === "/public/advance-jobs") return json(await advanceJobs());
    if (req.method === "POST" && path === "/public/retry") return json(await retry(req, await readJson(req)));
    if (req.method === "POST" && path === "/public/admin-regen") return json(await adminRegen(req, await readJson(req)));
    if (req.method === "POST" && path === "/public/admin-coupons/create") return json(await adminCreateCoupons(req, await readJson(req)));
    if (req.method === "POST" && path === "/public/admin-coupons/list") return json(await adminListCoupons(req, await readJson(req)));
    if (req.method === "POST" && path === "/public/admin-coupons/sent") return json(await adminMarkCouponSent(req, await readJson(req)));
    if (req.method === "POST" && path === "/public/admin-coupons/themes") return json(await adminListThemes(req));
    if (req.method === "POST" && path === "/public/qpay-callback") {
      const url = new URL(req.url);
      await qpayCallback(url.searchParams.get("order") ?? "", await req.json().catch(() => ({})));
      return json({ ok: true });
    }
    if (req.method === "POST" && path === "/public/fal-webhook") {
      const url = new URL(req.url);
      const payload = await req.json().catch(() => ({}));
      const job = webhookAdvance(url.searchParams.get("job") ?? "", payload);
      // deno-lint-ignore no-explicit-any
      const rt = (globalThis as any).EdgeRuntime;
      if (rt?.waitUntil) rt.waitUntil(job); else await job;
      return json({ ok: true });
    }
    return json({ error: "Not found", path }, 404);
  } catch (err) {
    if (err instanceof HttpError) return json({ error: err.message }, err.status);
    console.error("public ai video error:", err instanceof Error ? err.message : err);
    return json({ error: "Серверийн алдаа гарлаа. Дахин оролдоно уу." }, 500);
  }
}

async function offer(req: Request) {
  const s = await settings();
  const slug = new URL(req.url).searchParams.get("template") || "ny-2027";
  const tpl = await loadTemplate(slug);
  const ny = !tpl || tpl.slug === "ny-2027";
  return {
    enabled: s.enabled,
    price: ny ? s.price : await albumVideoPrice(),
    title: tpl?.name || "Шинэ он 2027",
    slug: tpl?.slug || "ny-2027",
    poster: tpl?.preview_url || "/assets/template_poster.jpg",
    overlays: ny,
    couponEnabled: tpl ? !!tpl.coupon_enabled : true,
  };
}

async function albumVideoPrice(): Promise<number> {
  const { data } = await db.from("platform_settings").select("value").eq("key", "album_video_price").maybeSingle();
  const n = Number(data?.value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 10000;
}

async function loadTemplate(slug: string) {
  const { data } = await db.from("ai_video_templates")
    .select("id, slug, name, prompt, preview_url, coupon_enabled, is_active")
    .eq("slug", slug).maybeSingle();
  if (!data || data.is_active === false) return null;
  return data as { id: string; slug: string; name: string; prompt: string; preview_url: string; coupon_enabled: boolean; is_active: boolean };
}

async function settings() {
  const { data } = await db.from("platform_settings").select("key, value")
    .in("key", ["public_ai_video_enabled", "public_ai_video_price"]);
  const map = new Map((data ?? []).map((r: { key: string; value: unknown }) => [r.key, r.value]));
  const price = Number(map.get("public_ai_video_price"));
  const enabledRaw = map.get("public_ai_video_enabled");
  return {
    enabled: enabledRaw === undefined ? true : enabledRaw === true || enabledRaw === "true",
    price: Number.isFinite(price) && price >= 0 ? Math.round(price) : DEFAULT_PRICE,
  };
}

async function createInvoice(req: Request, body: Record<string, unknown>) {
  if (body.adultConfirmed !== true) throw new HttpError(400, "Зураг насанд хүрсэн хүнийх болохыг батална уу");
  const s = await settings();
  if (!s.enabled) throw new HttpError(403, "Энэ видео одоогоор хаалттай байна");
  if (!GEMINI_API_KEY && !usingFal()) throw new HttpError(500, "Видео үүсгэгч тохируулаагүй байна");

  const image = decodeImage(body.image, MAX_INPUT_BYTES, "Зураг");
  const ip = clientIp(req);
  await assertRate(ip);

  const slug = str(body.templateSlug) || "ny-2027";
  const tpl = await loadTemplate(slug);
  if (!tpl) throw new HttpError(404, "Загвар олдсонгүй");
  const price = tpl.slug === "ny-2027" ? s.price : await albumVideoPrice();
  const couponCode = normalizeCoupon(str(body.couponCode));

  const user = await userFromRequest(req);
  const id = crypto.randomUUID();
  const accessKey = crypto.randomUUID().replace(/-/g, "");
  const ext = image.mimeType === "image/png" ? "png" : image.mimeType === "image/webp" ? "webp" : "jpg";
  const inputPath = `${id}/input.${ext}`;

  const { error: upErr } = await db.storage.from(BUCKET).upload(inputPath, image.bytes, {
    contentType: image.mimeType,
    upsert: true,
  });
  if (upErr) throw new Error(`upload: ${upErr.message}`);

  const { error: insErr } = await db.from("public_ai_video_orders").insert({
    id,
    template_slug: tpl.slug,
    template_title: tpl.name,
    buyer_id: user?.id ?? null,
    access_key: accessKey,
    status: "pending_payment",
    amount_mnt: couponCode ? 0 : price,
    payment_method: couponCode ? "coupon" : "qpay",
    coupon_code: couponCode,
    input_path: inputPath,
    client_ip: ip,
    expires_at: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
  });
  if (insErr) throw new Error(`insert: ${insErr.message}`);

  if (couponCode) {
    await redeemCoupon(couponCode, tpl, id, ip);
    await markPaid(id, "coupon");
    const paid = await loadOrder(id);
    if (paid && (await claimStart(paid))) schedule(beginVideo(paid));
    return view(await loadOrder(id) ?? paid!);
  }

  if (price === 0) {
    await markPaid(id, "free");
    const paid = await loadOrder(id);
    if (paid && (await claimStart(paid))) schedule(beginVideo(paid));
    return view(await loadOrder(id) ?? paid!);
  }

  let invoice;
  try {
    const token = await qpayToken();
    invoice = await qpayCreateInvoice(token, {
      amount: price,
      description: `Zuragchin.mn ${tpl.name} видео`,
      callbackUrl: `${SUPABASE_URL}/functions/v1/album-video/public/qpay-callback?order=${id}`,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("public QPay invoice error:", msg);
    await db.from("public_ai_video_orders").update({ status: "expired", error: msg.slice(0, 300), updated_at: now() }).eq("id", id);
    throw new HttpError(502, "QPay нэхэмжлэх үүсгэж чадсангүй. Дахин оролдоно уу.");
  }

  await db.from("public_ai_video_orders").update({
    qpay_invoice_id: String(invoice.invoice_id ?? ""),
    qpay_qr_image: String(invoice.qr_image ?? ""),
    qpay_qr_text: String(invoice.qr_text ?? ""),
    qpay_urls: invoice.urls ?? [],
    updated_at: now(),
  }).eq("id", id);

  return view((await loadOrder(id))!);
}

async function status(req: Request, body: Record<string, unknown>) {
  let order = await loadAuthorized(str(body.orderId), str(body.key), req);
  order = await settleExpiry(order);
  if (order.status === "pending_payment" && order.qpay_invoice_id) {
    const paid = await checkQpayPaid(order.qpay_invoice_id);
    if (paid.isPaid) {
      await markPaid(order.id, paid.paymentId);
      order = (await loadOrder(order.id)) ?? order;
    }
  }
  if (order.status === "paid" && (await claimStart(order))) {
    schedule(beginVideo(order));
    order = (await loadOrder(order.id)) ?? order;
  }
  if (order.status === "processing") schedule(advance(order));
  return view(order);
}

const COUPON_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function normalizeCoupon(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
}

function newCouponCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += COUPON_ALPHABET[b % COUPON_ALPHABET.length];
  return out;
}

async function assertCouponRate(ip: string) {
  if (!ip) return;
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count } = await db.from("ai_video_coupon_attempts").select("id", { count: "exact", head: true })
    .eq("client_ip", ip).gte("created_at", since);
  if ((count ?? 0) >= 12) throw new HttpError(429, "Богино хугацаанд хэт олон купон оролдлоо. Түр хүлээгээд дахин оролдоно уу.");
  await db.from("ai_video_coupon_attempts").insert({ client_ip: ip });
}

async function couponProblem(code: string, templateId: string | null, couponEnabled: boolean): Promise<string> {
  if (!couponEnabled) return "Энэ загварт купон ашиглах боломжгүй.";
  if (code.length < 6) return "Купон олдсонгүй.";
  const { data } = await db.from("ai_video_coupons").select("id, template_id, status, expires_at, redeemed_at").eq("code", code).maybeSingle();
  if (!data) return "Купон олдсонгүй.";
  if (data.redeemed_at || data.status === "redeemed") return "Энэ купон аль хэдийн ашиглагдсан.";
  if (data.status !== "active") return "Купон олдсонгүй.";
  if (data.expires_at && new Date(data.expires_at).getTime() < Date.now()) return "Купоны хугацаа дууссан.";
  if (data.template_id && templateId && data.template_id !== templateId) return "Энэ купон энэ загварт хүчингүй.";
  return "";
}

async function checkCoupon(req: Request, body: Record<string, unknown>) {
  const ip = clientIp(req);
  await assertCouponRate(ip);
  const slug = str(body.templateSlug) || "ny-2027";
  const tpl = await loadTemplate(slug);
  if (!tpl) throw new HttpError(404, "Загвар олдсонгүй");
  const problem = await couponProblem(normalizeCoupon(str(body.code)), tpl.id, !!tpl.coupon_enabled);
  if (problem) throw new HttpError(400, problem);
  return { ok: true };
}

async function giftStatus(req: Request, body: Record<string, unknown>) {
  const code = normalizeCoupon(str(body.code));
  if (code.length < 6) return { state: "invalid" };
  const { data } = await db.from("ai_video_coupons").select("status, expires_at, redeemed_at, template_id").eq("code", code).maybeSingle();
  if (!data || (data.status !== "active" && data.status !== "redeemed")) return { state: "invalid" };
  if (data.redeemed_at || data.status === "redeemed") return { state: "used" };
  if (data.expires_at && new Date(data.expires_at).getTime() < Date.now()) return { state: "expired" };
  let templateSlug = "ny-2027";
  if (data.template_id) {
    const { data: tpl } = await db.from("ai_video_templates").select("slug").eq("id", data.template_id).maybeSingle();
    if (tpl?.slug) templateSlug = tpl.slug;
  }
  return { state: "active", templateSlug, expiresAt: data.expires_at };
}

async function redeemCoupon(code: string, tpl: { id: string; coupon_enabled: boolean }, orderId: string, ip: string) {
  await assertCouponRate(ip);
  const problem = await couponProblem(code, tpl.id, !!tpl.coupon_enabled);
  if (problem) {
    await db.from("public_ai_video_orders").update({ status: "expired", error: problem, updated_at: now() }).eq("id", orderId);
    throw new HttpError(400, problem);
  }
  const { data, error } = await db.from("ai_video_coupons")
    .update({ status: "redeemed", redeemed_at: now(), redeemed_order_id: orderId })
    .eq("code", code)
    .is("redeemed_at", null)
    .eq("status", "active")
    .or(`expires_at.is.null,expires_at.gte."${now()}"`)
    .select("id");
  if (error || !data?.length) {
    const expired = await couponProblem(code, tpl.id, !!tpl.coupon_enabled);
    const message = expired || "Энэ купон аль хэдийн ашиглагдсан.";
    await db.from("public_ai_video_orders").update({ status: "expired", error: message, updated_at: now() }).eq("id", orderId);
    throw new HttpError(expired ? 400 : 409, message);
  }
}

async function requireSuperAdmin(req: Request) {
  const user = await userFromRequest(req);
  if (!user) throw new HttpError(401, "Нэвтэрнэ үү");
  const { data: profile } = await db.from("users").select("role").eq("id", user.id).maybeSingle();
  const roles: string[] = Array.isArray(profile?.role) ? profile!.role : [String(profile?.role ?? "")];
  if (!roles.includes("super_admin")) throw new HttpError(403, "Зөвхөн супер админ");
  return user;
}

function couponExpiry(value: string, themeId: string): string | null {
  const raw = value || (themeId === "ny-2027" ? "2027-01-05" : "");
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return `${raw}T15:59:59.000Z`;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) throw new HttpError(400, "Хугацаа буруу");
  return parsed.toISOString();
}

async function adminCreateCoupons(req: Request, body: Record<string, unknown>) {
  await requireSuperAdmin(req);
  const count = Math.max(1, Math.min(200, Math.round(Number(body.count) || 0)));
  const label = str(body.label).slice(0, 80) || "Бэлэг";
  const templateId = str(body.templateId);
  const themeId = str(body.themeId) || "ny-2027";
  const expiresAt = couponExpiry(str(body.expiresAt), themeId);
  if (templateId && !isUuid(templateId)) throw new HttpError(400, "Загвар буруу");
  const { data: theme } = await db.from("coupon_themes").select("id").eq("id", themeId).maybeSingle();
  if (!theme) throw new HttpError(400, "Загвар дизайн олдсонгүй");
  const batchId = crypto.randomUUID();
  const rows = [];
  for (let i = 0; i < count; i++) {
    rows.push({
      code: newCouponCode(),
      label,
      template_id: templateId || null,
      expires_at: expiresAt || null,
      theme_id: themeId,
      batch_id: batchId,
    });
  }
  const { data, error } = await db.from("ai_video_coupons").insert(rows).select("code, label, status, expires_at, template_id, theme_id, batch_id");
  if (error) throw new HttpError(500, error.message);
  return { batchId, coupons: data ?? [] };
}

async function adminListCoupons(req: Request, body: Record<string, unknown>) {
  await requireSuperAdmin(req);
  let q = db.from("ai_video_coupons").select("code, label, status, created_at, expires_at, redeemed_at, redeemed_order_id, template_id, theme_id, batch_id, sent_at, recipient_note").order("created_at", { ascending: false }).limit(500);
  const label = str(body.label);
  const batchId = str(body.batchId);
  if (label) q = q.eq("label", label);
  if (batchId) q = q.eq("batch_id", batchId);
  const { data, error } = await q;
  if (error) throw new HttpError(500, error.message);
  const orderIds = (data ?? []).map((row: { redeemed_order_id?: string | null }) => row.redeemed_order_id).filter((id: string | null | undefined): id is string => !!id);
  const shareByOrder = new Map<string, string>();
  if (orderIds.length) {
    const { data: orders } = await db.from("public_ai_video_orders").select("id, share_id").in("id", orderIds);
    for (const order of orders ?? []) {
      if (order.share_id) shareByOrder.set(order.id, order.share_id);
    }
  }
  const coupons = (data ?? []).map((row: { redeemed_order_id?: string | null }) => ({
    ...row,
    share_id: row.redeemed_order_id ? (shareByOrder.get(row.redeemed_order_id) || "") : "",
  }));
  const { data: themes } = await db.from("coupon_themes").select("id, name, colors, background_art, headline, subtext, icon").order("name");
  return { coupons, themes: themes ?? [] };
}

async function adminMarkCouponSent(req: Request, body: Record<string, unknown>) {
  await requireSuperAdmin(req);
  const code = normalizeCoupon(str(body.code));
  if (code.length < 6) throw new HttpError(400, "Купон олдсонгүй");
  const sent = body.sent !== false;
  const { data: current } = await db.from("ai_video_coupons").select("sent_at, recipient_note").eq("code", code).maybeSingle();
  if (!current) throw new HttpError(404, "Купон олдсонгүй");
  const note = typeof body.note === "string" ? str(body.note).slice(0, 120) : String(current.recipient_note || "");
  const sentAt = sent ? (current.sent_at || now()) : null;
  const { data, error } = await db.from("ai_video_coupons")
    .update({ sent_at: sentAt, recipient_note: note })
    .eq("code", code)
    .select("code, sent_at, recipient_note")
    .maybeSingle();
  if (error) throw new HttpError(500, error.message);
  if (!data) throw new HttpError(404, "Купон олдсонгүй");
  return { coupon: data };
}

async function adminListThemes(req: Request) {
  await requireSuperAdmin(req);
  const { data, error } = await db.from("coupon_themes").select("id, name, colors, background_art, headline, subtext, icon").order("name");
  if (error) throw new HttpError(500, error.message);
  return { themes: data ?? [] };
}

async function adminRegen(req: Request, body: Record<string, unknown>) {
  const user = await userFromRequest(req);
  if (!user) throw new HttpError(401, "Нэвтэрнэ үү");
  const { data: profile } = await db.from("users").select("role").eq("id", user.id).maybeSingle();
  const roles: string[] = Array.isArray(profile?.role) ? profile!.role : [String(profile?.role ?? "")];
  if (!roles.includes("admin")) throw new HttpError(403, "Зөвхөн админ");
  const orderId = str(body.orderId);
  if (!isUuid(orderId)) throw new HttpError(404, "Захиалга олдсонгүй");
  const order = await loadOrder(orderId);
  if (!order?.paid_at) throw new HttpError(402, "Төлөгдөөгүй захиалга");
  const { data } = await db.from("public_ai_video_orders")
    .update({ status: "paid", video_op: "", video_path: "", attempts: 0, error: "", updated_at: new Date(Date.now() - 60000).toISOString() })
    .eq("id", order.id).select("*");
  const row = (data?.[0] as Order | undefined) ?? order;
  if (await claimStart(row)) schedule(beginVideo(row));
  return view((await loadOrder(row.id)) ?? row);
}

async function retry(req: Request, body: Record<string, unknown>) {
  let order = await loadAuthorized(str(body.orderId), str(body.key), req);
  if (order.status !== "failed") return view(order);
  if (!order.paid_at) throw new HttpError(402, "Эхлээд төлбөр төлнө үү");
  if ((order.attempts ?? 0) >= MAX_ATTEMPTS) {
    throw new HttpError(429, "Олон удаа оролдсон ч бүтсэнгүй. Zuragchin.mn-тэй холбогдож төлбөрөө буцаалгана уу.");
  }
  const { data } = await db.from("public_ai_video_orders")
    .update({ status: "processing", video_op: "", error: "", updated_at: now() })
    .eq("id", order.id).eq("status", "failed").select("*");
  const row = data?.[0] as Order | undefined;
  if (!row) return view((await loadOrder(order.id)) ?? order);
  schedule(beginVideo(row));
  return view(row);
}

async function qpayCallback(orderId: string, body: Record<string, unknown>) {
  let invoiceId = typeof body.invoice_id === "string" ? body.invoice_id : "";
  if (isUuid(orderId)) {
    const { data } = await db.from("public_ai_video_orders").select("qpay_invoice_id").eq("id", orderId).maybeSingle();
    if (data?.qpay_invoice_id) invoiceId = data.qpay_invoice_id;
  }
  if (!invoiceId) return;
  const { data: row } = await db.from("public_ai_video_orders").select("id, status").eq("qpay_invoice_id", invoiceId).maybeSingle();
  if (!row || row.status !== "pending_payment") return;
  const paid = await checkQpayPaid(invoiceId);
  if (!paid.isPaid) return;
  await markPaid(row.id, paid.paymentId);
  const order = await loadOrder(row.id);
  if (order && order.status === "paid" && (await claimStart(order))) schedule(beginVideo(order));
}

async function markPaid(id: string, paymentId: string) {
  const { data: rows } = await db.from("public_ai_video_orders")
    .update({
      status: "paid",
      paid_at: now(),
      qpay_payment_id: paymentId,
      expires_at: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString(),
      updated_at: new Date(Date.now() - 60000).toISOString(),
    })
    .eq("id", id).eq("status", "pending_payment")
    .select("id, amount_mnt");
  const row = rows?.[0];
  if (!row) return;
  try {
    if (row.amount_mnt > 0) await db.rpc("increment_platform_wallet", { p_amount: row.amount_mnt });
  } catch (e) {
    console.error("public video wallet credit failed (paid anyway):", e);
  }
}

async function beginVideo(order: Order): Promise<Order> {
  if (!order.paid_at && order.amount_mnt > 0) throw new HttpError(402, "Эхлээд төлбөр төлнө үү");
  const attempts = (order.attempts ?? 0) + 1;
  try {
    if (!order.input_path) throw new Error("Зураг олдсонгүй");
    const { data: blob, error } = await db.storage.from(BUCKET).download(order.input_path);
    if (error || !blob) throw new Error("Эх зураг олдсонгүй");
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const mimeType = sniffMime(bytes);
    const ny = order.template_slug === "ny-2027";
    const start = ny ? await composeStartFrame(order.id, mimeType, bytes) : { mimeType, bytes };
    const tpl = ny ? null : await loadTemplate(order.template_slug);
    const prompt = ny
      ? NY_2027_PROMPT
      : [
        `An 8-second video that starts from this exact photo.`,
        "Keep every person's face, identity and hairstyle recognisable throughout.",
        (tpl?.prompt || "Natural cinematic motion.").trim(),
        "No text, no letters, no captions, no logos, no watermarks. No children.",
      ].join(" ");
    const op = await startVeo({
      apiKey: GEMINI_API_KEY,
      model: VIDEO_MODEL,
      image: { mimeType: start.mimeType, data: bytesToBase64(start.bytes) },
      prompt,
      durationSeconds: 8,
      aspectRatio: "9:16",
      resolution: "720p",
      webhookUrl: `${SUPABASE_URL}/functions/v1/album-video/public/fal-webhook?job=${order.id}`,
    });
    const patch = { status: "processing", video_op: op, attempts, error: "", updated_at: now() };
    await db.from("public_ai_video_orders").update(patch).eq("id", order.id);
    return { ...order, ...patch };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("public video start failed:", msg);
    if (isBalanceExhausted(msg)) return await pauseForBalance(order, msg);
    const failed = attempts % AUTO_ATTEMPTS === 0 || attempts >= MAX_ATTEMPTS;
    const patch = { status: failed ? "failed" : "paid", video_op: "", attempts, error: msg.slice(0, 1000), updated_at: now() };
    await db.from("public_ai_video_orders").update(patch).eq("id", order.id);
    return { ...order, ...patch };
  }
}

function isBalanceExhausted(message: string) {
  return /exhausted balance/i.test(message);
}

async function pauseForBalance(order: Order, message: string): Promise<Order> {
  // Billing lock is temporary. Keep the paid order retryable and do not spend an attempt.
  const patch = {
    status: "paid",
    video_op: "",
    error: message.slice(0, 1000),
    updated_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
  };
  await db.from("public_ai_video_orders").update(patch).eq("id", order.id);
  return { ...order, ...patch };
}

async function advance(order: Order): Promise<Order> {
  if (order.status !== "processing") return order;
  if (!order.video_op) {
    if (Date.now() - new Date(order.updated_at).getTime() < 15000) return order;
    if (!(await claimStart(order))) return order;
    schedule(beginVideo(order));
    return order;
  }
  let poll;
  try {
    poll = await pollVeo(GEMINI_API_KEY, order.video_op);
  } catch (e) {
    console.error("public video poll failed:", e instanceof Error ? e.message : e);
    return order;
  }
  // fal keeps a large video result for about 6 minutes. Retry generation before that window closes.
  // If fal already says COMPLETED but the result fetch is still 504, keep polling that same job.
  const age = Date.now() - new Date(order.updated_at).getTime();
  if (!poll.done && !poll.settling && age > 4 * 60 * 1000) {
    return await failOrRetry(order, "fal generation timed out");
  }
  // A COMPLETED fal job can keep returning 504 on the result fetch. Keep the job id and poll again.
  if (!poll.done) return order;
  if ("error" in poll) {
    if (/fal result lost/i.test(poll.error)) {
      await db.from("public_ai_video_orders").update({ status: "paid", video_op: "", error: poll.error.slice(0, 1000), updated_at: new Date(Date.now() - 60000).toISOString() }).eq("id", order.id);
      const next = { ...order, status: "paid", video_op: "", error: poll.error };
      if (await claimStart(next)) schedule(beginVideo(next));
      return next;
    }
    return await failOrRetry(order, poll.error);
  }
  return await finishVideo(order, poll.videoUri);
}

async function finishVideo(order: Order, videoUri: string): Promise<Order> {
  const videoPath = `${order.id}/video.mp4`;
  try {
    const raw = await downloadVeo(GEMINI_API_KEY, videoUri);
    const rawPath = `${order.id}/raw.mp4`;
    const { error: rawErr } = await db.storage.from(BUCKET).upload(rawPath, raw, { contentType: "video/mp4", upsert: true });
    if (rawErr) throw new Error(`raw upload: ${rawErr.message}`);
    // New Year videos get the logo and greeting overlay. Other templates keep the generated video.
    const bytes = order.template_slug === "ny-2027" ? await overlayVideo(videoUri) : raw;
    const { error } = await db.storage.from(BUCKET).upload(videoPath, bytes, { contentType: "video/mp4", upsert: true });
    if (error) throw new Error(`upload: ${error.message}`);
    try {
      await savePoster(order.id, videoPath);
    } catch (posterErr) {
      console.error("poster save failed:", posterErr instanceof Error ? posterErr.message : posterErr);
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("public video save failed:", msg);
    // Keep the fal job and retry download/ffmpeg on the next poll. Fail only if this has been stuck.
    if (Date.now() - new Date(order.updated_at).getTime() > 15 * 60 * 1000) return await failOrRetry(order, msg);
    await db.from("public_ai_video_orders").update({ error: msg.slice(0, 1000) }).eq("id", order.id).eq("status", "processing");
    return { ...order, error: msg.slice(0, 1000) };
  }
  const shareId = order.share_id || await allocateShareId(order.id);
  const patch = { status: "done", video_path: videoPath, share_id: shareId, video_op: "", error: "", updated_at: now() };
  await db.from("public_ai_video_orders").update(patch).eq("id", order.id).eq("status", "processing");
  return { ...order, ...patch, share_id: shareId };
}

function falVideoUrl(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const body = payload as { video?: { url?: string }; videos?: { url?: string }[]; payload?: unknown; response?: unknown };
  const direct = body.video?.url || body.videos?.[0]?.url || "";
  if (direct) return String(direct);
  if (body.payload) return falVideoUrl(body.payload);
  if (body.response) return falVideoUrl(body.response);
  return "";
}

async function webhookAdvance(id: string, body: Record<string, unknown>) {
  try {
    if (!isUuid(id)) return;
    let order = await loadOrder(id);
    if (!order || order.status !== "processing") return;
    if (!order.video_op) {
      await new Promise((r) => setTimeout(r, 1500));
      order = await loadOrder(id);
      if (!order || order.status !== "processing" || !order.video_op) return;
    }
    const status = String(body.status ?? "");
    const videoUrl = falVideoUrl(body.payload);
    console.log("fal webhook", id, status || "none", videoUrl ? "video" : "no-video", String(body.error ?? "").slice(0, 180));
    // The webhook already carries the video URL. Using it avoids a second fal result fetch,
    // which is what returned 504 and left paid orders stuck.
    if ((status === "OK" || status === "COMPLETED") && videoUrl) {
      await finishVideo(order, videoUrl);
      return;
    }
    if (status === "ERROR") {
      const detail = `${body.error ?? ""} ${JSON.stringify(body.payload ?? {})}`;
      // fal retries runner 504s on the same request. Poll instead of abandoning that job.
      if (/504|downstream|timeout|unavailable/i.test(detail)) {
        await advance(order);
        return;
      }
      await failOrRetry(order, detail.slice(0, 1000) || "fal webhook error");
      return;
    }
    await advance(order);
  } catch (e) {
    console.error("public fal webhook failed:", e instanceof Error ? e.message : e);
  }
}

function schedule(job: Promise<unknown>) {
  const guarded = job.catch((e) => console.error("public video job failed:", e instanceof Error ? e.message : e));
  // deno-lint-ignore no-explicit-any
  const rt = (globalThis as any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(guarded);
  else void guarded;
}

async function failOrRetry(order: Order, message: string): Promise<Order> {
  if (isBalanceExhausted(message)) return await pauseForBalance(order, message);
  const attempts = order.attempts ?? 0;
  // First start plus up to 2 automatic retries. Payment and coupon stay bound.
  const retry = attempts < AUTO_ATTEMPTS && attempts < MAX_ATTEMPTS;
  const patch = {
    status: retry ? "paid" : "failed",
    video_op: "",
    error: message.slice(0, 1000),
    updated_at: retry ? new Date(Date.now() - 60000).toISOString() : now(),
  };
  await db.from("public_ai_video_orders").update(patch).eq("id", order.id).eq("video_op", order.video_op);
  const next = { ...order, ...patch };
  if (retry && (await claimStart(next))) schedule(beginVideo(next));
  return next;
}

async function advanceJobs() {
  const { data: blocked } = await db.from("public_ai_video_orders")
    .select("id")
    .eq("status", "failed")
    .ilike("error", "%Exhausted balance%")
    .limit(6);
  for (const row of blocked ?? []) {
    await db.from("public_ai_video_orders")
      .update({ status: "paid", video_op: "", updated_at: new Date(Date.now() - 60000).toISOString() })
      .eq("id", row.id)
      .eq("status", "failed");
  }
  const { data } = await db.from("public_ai_video_orders")
    .select("*")
    .in("status", ["paid", "processing"])
    .order("updated_at", { ascending: true })
    .limit(6);
  const rows = (data ?? []) as Order[];
  let started = 0;
  let advanced = 0;
  for (const order of rows) {
    if (order.status === "paid" && (await claimStart(order))) {
      started++;
      schedule(beginVideo(order));
    } else if (order.status === "processing") {
      advanced++;
      await advance(order);
    }
  }
  return { checked: rows.length, started, advanced, requeued: blocked?.length ?? 0 };
}

async function claimStart(order: Order): Promise<boolean> {
  const cutoff = new Date(Date.now() - 15000).toISOString();
  const { data } = await db.from("public_ai_video_orders")
    .update({ status: "processing", updated_at: new Date(Date.now() + 90000).toISOString() })
    .eq("id", order.id).eq("status", order.status).eq("video_op", "").eq("attempts", order.attempts ?? 0)
    .lt("updated_at", cutoff)
    .select("id");
  return !!data && data.length > 0;
}

async function view(order: Order) {
  if (order.status === "done" && order.video_path && order.paid_at) {
    order = await ensureShare(order);
  }
  let videoUrl = "";
  let posterUrl = "";
  let videoExpiresAt = "";
  if (order.status === "done" && order.video_path && order.paid_at) {
    const { data } = await db.storage.from(BUCKET).createSignedUrl(order.video_path, SIGNED_SECONDS);
    videoUrl = data?.signedUrl ?? "";
    videoExpiresAt = new Date(Date.now() + SIGNED_SECONDS * 1000).toISOString();
  }
  if (order.status === "done" && order.poster_path && order.paid_at) {
    const { data } = await db.storage.from(BUCKET).createSignedUrl(order.poster_path, SIGNED_SECONDS);
    posterUrl = data?.signedUrl ?? "";
  }
  const shareId = order.status === "done" ? (order.share_id || "") : "";
  return {
    orderId: order.id,
    key: order.access_key,
    status: order.status,
    amount: order.amount_mnt,
    title: order.template_title,
    qrImage: order.status === "pending_payment" ? order.qpay_qr_image : "",
    qrText: order.status === "pending_payment" ? order.qpay_qr_text : "",
    urls: order.status === "pending_payment" && Array.isArray(order.qpay_urls) ? order.qpay_urls : [],
    videoUrl,
    posterUrl,
    videoExpiresAt,
    shareId,
    shareUrl: shareId ? `${SITE_ORIGIN}/v/${shareId}` : "",
    canRetry: order.status === "failed" && !!order.paid_at && (order.attempts ?? 0) < MAX_ATTEMPTS,
    error: order.status === "failed" ? friendlyError(order.error) : "",
    overlays: true,
    createdAt: order.created_at,
    keepUntil: new Date(new Date(order.created_at).getTime() + 30 * 24 * 60 * 60 * 1000).toISOString(),
  };
}

const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

function stillKept(order: Order): boolean {
  return Date.now() - new Date(order.created_at).getTime() < KEEP_MS;
}

async function myVideos(req: Request, body: Record<string, unknown>) {
  await cleanupVideos();
  const user = await userFromRequest(req);
  const tokens = Array.isArray(body.orders) ? body.orders as { orderId?: string; key?: string }[] : [];
  const found = new Map<string, Order>();
  if (user) {
    const since = new Date(Date.now() - KEEP_MS).toISOString();
    const { data } = await db.from("public_ai_video_orders").select("*").eq("buyer_id", user.id).gte("created_at", since).order("created_at", { ascending: false }).limit(30);
    for (const row of (data ?? []) as Order[]) found.set(row.id, row);
  }
  for (const token of tokens.slice(0, 20)) {
    const orderId = str(token.orderId);
    const key = str(token.key);
    if (!isUuid(orderId) || !key) continue;
    const order = await loadOrder(orderId);
    if (order && timingSafeEqual(order.access_key, key) && stillKept(order)) found.set(order.id, order);
  }
  const videos = [];
  for (const order of found.values()) {
    if (!order.paid_at && order.status === "pending_payment") continue;
    let current = order;
    if (current.status === "paid" && await claimStart(current)) schedule(beginVideo(current));
    if (current.status === "processing") schedule(advance(current));
    videos.push(await view(current));
  }
  videos.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return { videos };
}

function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase().slice(0, 120);
}

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (/^\d{8}$/.test(digits)) return digits;
  if (/^976\d{8}$/.test(digits)) return digits.slice(3);
  return "";
}

async function saveContact(req: Request, body: Record<string, unknown>) {
  const order = await loadAuthorized(str(body.orderId), str(body.key), req);
  const email = normalizeEmail(str(body.email));
  const phone = normalizePhone(str(body.phone));
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "Имэйл хаягаа зөв оруулна уу");
  if (str(body.phone) && !phone) throw new HttpError(400, "8 оронтой утасны дугаараа оруулна уу");
  if (!email && !phone) throw new HttpError(400, "Имэйл эсвэл утасны дугаараа оруулна уу");
  const patch: Record<string, string> = { updated_at: now() };
  if (email) patch.guest_email = email;
  if (phone) patch.guest_phone = phone;
  await db.from("public_ai_video_orders").update(patch).eq("id", order.id);
  return { ok: true };
}

async function recoverRequest(_req: Request, body: Record<string, unknown>) {
  const email = normalizeEmail(str(body.email));
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "Имэйл хаягаа зөв оруулна уу");
  const { data } = await db.from("public_ai_video_orders").select("id").eq("guest_email", email).limit(1);
  // Same reply whether or not a video is saved for this email.
  if (!data?.length) return { ok: true };
  const auth = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await auth.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
  if (error) throw new HttpError(502, "Имэйл илгээж чадсангүй. Дахин оролдоно уу.");
  return { ok: true };
}

async function recoverVideos(req: Request) {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!jwt || jwt === ANON_KEY) throw new HttpError(401, "Имэйлээ баталгаажуулна уу");
  const { data: authData, error } = await db.auth.getUser(jwt);
  const email = normalizeEmail(authData.user?.email ?? "");
  const confirmed = authData.user?.email_confirmed_at || authData.user?.confirmed_at;
  if (error || !email || !confirmed) throw new HttpError(401, "Имэйлээ баталгаажуулна уу");
  const since = new Date(Date.now() - KEEP_MS).toISOString();
  const { data } = await db.from("public_ai_video_orders").select("id, access_key").eq("guest_email", email).gte("created_at", since).limit(20);
  return { orders: (data ?? []).map((row: { id: string; access_key: string }) => ({ orderId: row.id, key: row.access_key })) };
}

async function cleanupVideos() {
  const cutoff = new Date(Date.now() - KEEP_MS).toISOString();
  const { data } = await db.from("public_ai_video_orders").select("id, input_path, video_path, poster_path").lt("created_at", cutoff).limit(40);
  const rows = (data ?? []) as { id: string; input_path: string; video_path: string; poster_path: string }[];
  const paths = rows.flatMap(r => [r.input_path, r.video_path, r.poster_path].filter(Boolean));
  if (paths.length) await db.storage.from(BUCKET).remove(paths);
  if (rows.length) await db.from("public_ai_video_orders").delete().in("id", rows.map(r => r.id));
  return { deleted: rows.length };
}

const SHARE_ALPHABET = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const SHARE_SIGNED_SECONDS = 7 * 24 * 60 * 60;

function newShareId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += SHARE_ALPHABET[b % SHARE_ALPHABET.length];
  return out;
}

async function allocateShareId(orderId: string): Promise<string> {
  for (let i = 0; i < 6; i++) {
    const shareId = newShareId();
    const { data, error } = await db.from("public_ai_video_orders")
      .update({ share_id: shareId, updated_at: now() })
      .eq("id", orderId)
      .eq("share_id", "")
      .select("share_id")
      .maybeSingle();
    if (!error && data?.share_id) return data.share_id;
    const current = await loadOrder(orderId);
    if (current?.share_id) return current.share_id;
  }
  throw new Error("share id allocation failed");
}

async function savePoster(orderId: string, videoPath: string) {
  const { data } = await db.storage.from(BUCKET).createSignedUrl(videoPath, 600);
  if (!data?.signedUrl) throw new Error("poster source missing");
  const res = await fetch(`${SITE_ORIGIN}/api/ny-poster`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ videoUrl: data.signedUrl }),
  });
  if (!res.ok) throw new Error(`poster failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length < 1000) throw new Error("poster too small");
  const posterPath = `${orderId}/poster.jpg`;
  const { error } = await db.storage.from(BUCKET).upload(posterPath, bytes, { contentType: "image/jpeg", upsert: true });
  if (error) throw new Error(`poster upload: ${error.message}`);
  await db.from("public_ai_video_orders").update({ poster_path: posterPath, updated_at: now() }).eq("id", orderId);
}

async function ensureShare(order: Order): Promise<Order> {
  let next = order;
  if (!next.share_id) {
    const shareId = await allocateShareId(next.id);
    next = { ...next, share_id: shareId };
  }
  if (!next.poster_path && next.video_path) {
    try {
      await savePoster(next.id, next.video_path);
      next = (await loadOrder(next.id)) ?? next;
    } catch (e) {
      console.error("share poster failed:", e instanceof Error ? e.message : e);
    }
  }
  return next;
}

async function publicShare(req: Request) {
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!/^[A-Za-z0-9]{12,24}$/.test(id)) throw new HttpError(404, "Видео олдсонгүй");
  const { data } = await db.from("public_ai_video_orders").select("*").eq("share_id", id).maybeSingle<Order>();
  if (!data || data.status !== "done" || !data.paid_at || !data.video_path) throw new HttpError(404, "Видео олдсонгүй");
  const order = await ensureShare(data);
  const { data: video } = await db.storage.from(BUCKET).createSignedUrl(order.video_path, SHARE_SIGNED_SECONDS);
  let posterUrl = "";
  if (order.poster_path) {
    const { data: poster } = await db.storage.from(BUCKET).createSignedUrl(order.poster_path, SHARE_SIGNED_SECONDS);
    posterUrl = poster?.signedUrl ?? "";
  }
  return {
    shareId: order.share_id,
    title: order.template_title || "Шинэ он 2027",
    videoUrl: video?.signedUrl ?? "",
    posterUrl,
    width: 720,
    height: 1280,
  };
}

async function composeStartFrame(orderId: string, mimeType: string, bytes: Uint8Array): Promise<{ mimeType: string; bytes: Uint8Array }> {
  if (!GEMINI_API_KEY) return { mimeType, bytes };
  try {
    const result = await generateImage({
      apiKey: GEMINI_API_KEY,
      model: IMAGE_MODEL,
      prompt: NY_2027_START_PROMPT,
      images: [{ mimeType, data: bytesToBase64(bytes) }],
      aspectRatio: "9:16",
      imageSize: "1K",
      timeoutMs: 60_000,
    });
    const out = base64ToBytes(result.image.data);
    if (out.length < 1000) throw new Error("start frame too small");
    const startMime = result.image.mimeType || "image/jpeg";
    const ext = startMime.includes("png") ? "png" : startMime.includes("webp") ? "webp" : "jpg";
    await db.storage.from(BUCKET).upload(`${orderId}/start.${ext}`, out, { contentType: startMime, upsert: true });
    return { mimeType: startMime, bytes: out };
  } catch (e) {
    console.error("start frame failed, using uploaded photo:", e instanceof Error ? e.message : e);
    return { mimeType, bytes };
  }
}

async function overlayVideo(mainUrl: string): Promise<Uint8Array> {
  const res = await fetch(`${SITE_ORIGIN}/api/ny-overlay`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ videoUrl: mainUrl }),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    throw new Error(`ffmpeg overlay failed: ${res.status} ${detail}`);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length < 20_000) throw new Error("ffmpeg overlay returned an empty video");
  return bytes;
}

async function loadAuthorized(orderId: string, key: string, req: Request): Promise<Order> {
  if (!isUuid(orderId)) throw new HttpError(404, "Захиалга олдсонгүй");
  const order = await loadOrder(orderId);
  if (!order) throw new HttpError(404, "Захиалга олдсонгүй");
  if (key && timingSafeEqual(order.access_key, key)) return order;
  const user = await userFromRequest(req);
  if (user && order.buyer_id === user.id) return order;
  throw new HttpError(404, "Захиалга олдсонгүй");
}

async function loadOrder(id: string): Promise<Order | null> {
  const { data } = await db.from("public_ai_video_orders").select("*").eq("id", id).maybeSingle<Order>();
  return data ?? null;
}

async function settleExpiry(order: Order): Promise<Order> {
  if (order.status === "done" || order.status === "paid" || order.status === "processing" || order.status === "expired") return order;
  if (new Date(order.expires_at).getTime() >= Date.now()) return order;
  await db.from("public_ai_video_orders").update({ status: "expired", updated_at: now() }).eq("id", order.id);
  return { ...order, status: "expired" };
}

async function assertRate(ip: string) {
  if (!ip) return;
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count } = await db.from("public_ai_video_orders").select("id", { count: "exact", head: true })
    .eq("client_ip", ip).gte("created_at", since);
  if ((count ?? 0) >= RATE_PER_IP_HOUR) {
    throw new HttpError(429, "Богино хугацаанд хэт олон оролдлого хийлээ. Түр хүлээгээд дахин оролдоно уу.");
  }
}

async function userFromRequest(req: Request): Promise<{ id: string } | null> {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!jwt || jwt === ANON_KEY || jwt === SERVICE_KEY) return null;
  const { data, error } = await db.auth.getUser(jwt);
  if (error || !data.user || data.user.is_anonymous) return null;
  return { id: data.user.id };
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
  return { mimeType, bytes };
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

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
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
      sender_staff_code: "publicvideo",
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
      body: JSON.stringify({ object_type: "INVOICE", object_id: invoiceId, offset: { page_number: 1, page_limit: 100 } }),
    });
    if (!res.ok) return { isPaid: false, paymentId: "" };
    const data = await res.json();
    const row = (data.rows ?? []).find((r: { payment_status?: string }) => !r.payment_status || r.payment_status === "PAID");
    return { isPaid: !!row, paymentId: row?.payment_id ?? "" };
  } catch (e) {
    console.error("QPay check failed:", e);
    return { isPaid: false, paymentId: "" };
  }
}

function friendlyError(raw: string): string {
  if (!raw) return "AI видеог бүтээж чадсангүй.";
  if (/safety|blocked|prohibited|rai|filtered|content_policy|nsfw/i.test(raw)) {
    return "AI энэ зураг эсвэл загварыг аюулгүй байдлын шалтгаанаар татгалзлаа. Өөр зураг сонгоно уу.";
  }
  if (/\b429\b|RESOURCE_EXHAUSTED|quota|rate limit/i.test(raw)) return "AI сервер завгүй байна. Хэсэг хугацааны дараа дахин оролдоно уу.";
  return "AI видеог бүтээж чадсангүй. Нэмэлт төлбөргүйгээр дахин оролдоно уу.";
}

function sniffMime(b: Uint8Array): string {
  if (b[0] === 0x89 && b[1] === 0x50) return "image/png";
  if (b.length > 11 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return "image/jpeg";
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(bin);
}

function clientIp(req: Request): string {
  const forwarded = (req.headers.get("x-forwarded-for") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const ip = forwarded[0] || req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || "";
  return ip.slice(0, 64);
}

function isUuid(s: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}
function str(v: unknown): string { return typeof v === "string" ? v : ""; }
function now() { return new Date().toISOString(); }

async function readJson(req: Request): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    return body && typeof body === "object" ? body : {};
  } catch {
    throw new HttpError(400, "Буруу хүсэлт");
  }
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
