alter table public.ai_video_coupons add column if not exists sent_at timestamptz;
alter table public.ai_video_coupons add column if not exists recipient_note text not null default '';
