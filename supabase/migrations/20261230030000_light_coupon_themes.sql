-- Light festive coupon themes. Print page also forces these palettes so a stale dark row cannot return.

UPDATE public.coupon_themes SET
  colors = '{"bg":"#fffdf8","text":"#1c1917","muted":"#57534e","accent":"#b91c1c","accent2":"#166534","gold":"#b8860b","orange":"#ea580c"}'::jsonb,
  background_art = 'christmas',
  headline = 'Шинэ жилийн бэлэг — 1 үнэгүй AI видео',
  subtext = 'Камераар QR уншуулаад зурагаа оруулаарай',
  icon = '2027'
WHERE id = 'ny-2027';

UPDATE public.coupon_themes SET
  colors = '{"bg":"#f7fbff","text":"#1e293b","muted":"#475569","accent":"#1d4ed8","accent2":"#0f766e","gold":"#b45309","orange":"#ea580c"}'::jsonb,
  background_art = 'tsagaan',
  headline = 'Цагаан сарын бэлэг — 1 үнэгүй AI видео',
  subtext = 'Камераар QR уншуулаад зурагаа оруулаарай',
  icon = 'сар'
WHERE id = 'tsagaan-sar';
