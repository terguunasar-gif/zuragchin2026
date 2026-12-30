-- New Year gift coupons stay valid through 2027-01-05 23:59:59 in Ulaanbaatar.

UPDATE public.ai_video_coupons
SET expires_at = '2027-01-05T15:59:59Z'
WHERE theme_id = 'ny-2027'
  AND status <> 'redeemed'
  AND redeemed_at IS NULL;
