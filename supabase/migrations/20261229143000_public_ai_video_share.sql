/*
  # Public share links for finished AI videos

  share_id is an unguessable token used by /v/<share_id>.
  poster_path is a JPEG frame used as the Open Graph image.
*/

ALTER TABLE public.public_ai_video_orders
  ADD COLUMN IF NOT EXISTS share_id text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS poster_path text NOT NULL DEFAULT '';

CREATE UNIQUE INDEX IF NOT EXISTS idx_public_ai_video_orders_share_id
  ON public.public_ai_video_orders (share_id)
  WHERE share_id <> '';

NOTIFY pgrst, 'reload schema';
