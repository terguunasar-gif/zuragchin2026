import { supabase } from './supabase';
import { isMissingColumnError } from './albumLink';
import { defaultPrintDeadlineIso } from './printDeadline';

import { PLATFORM_FEE_RATE, QPAY_FEE_RATE } from './saleFees';

export interface AlbumInsertRow {
  id: string;
  owner_id: string;
  title: string;
  name: string;
  event_date: string;
  description: string;
  status: string;
  watermark_type: string;
  watermark_value: string;
  watermark_position: string;
  download_price: number;
  size_prices: { size: string; label: string; price: number }[] | null;
  print_deadline: string | null;
  is_free: boolean;
  owner_commission: number;
  organizer_percent: number;
  photographer_percent: number;
  revenue_model: 'shared' | 'owned';
  share_link: string;
  qr_code_url: string;
  contact_info: Record<string, string>;
}

/** CreateAlbumPage болон шидтэн хоёулаа энэ оруултыг ашиглана. */
export async function insertAlbum(row: AlbumInsertRow, photographerIds: string[] = []): Promise<void> {
  let { error } = await supabase.from('albums').insert(row);
  if (error && isMissingColumnError(error)) {
    const without = { ...row };
    delete (without as { print_deadline?: string | null }).print_deadline;
    ({ error } = await supabase.from('albums').insert(without));
  }
  if (error) throw error;
  const ids = [...new Set(photographerIds.filter(Boolean))];
  if (ids.length) {
    await supabase.from('album_photographers').insert(
      ids.map(photographer_id => ({ album_id: row.id, photographer_id, status: 'approved' })),
    );
  }
}

export function ownedCommission(): number {
  return 1 - QPAY_FEE_RATE - PLATFORM_FEE_RATE;
}

export function watermarkValue(isFree: boolean): { value: string; position: string } {
  const text = {
    id: crypto.randomUUID(), type: 'text', text: '© Zuragchin.mn', fontSize: 24, opacity: 0.7,
    color: '#ffffff', imagePreview: '', position: 'bottom-right', imageSize: 20, offsetX: 0, offsetY: 0,
  };
  const layers = isFree ? [text] : [text, {
    id: crypto.randomUUID(), type: 'tiled-text', text: '© Zuragchin.mn', fontSize: 16, opacity: 0.3,
    color: '#ffffff', imagePreview: '', position: 'center', imageSize: 20, offsetX: 0, offsetY: 0,
  }];
  return { value: JSON.stringify(layers), position: 'bottom-right' };
}

export function buildWizardAlbum(userId: string, draft: {
  name: string;
  eventDate: string;
  description: string;
  isFree: boolean;
  downloadPrice: number;
  print: boolean;
  printPrice: number;
  role: 'photographer' | 'organizer';
}): AlbumInsertRow {
  const albumId = crypto.randomUUID();
  const shareLink = `/album/${albumId}`;
  const wm = watermarkValue(draft.isFree);
  const owned = draft.role === 'organizer';
  const ownerCommission = owned ? ownedCommission() : 0.1;
  const sizes = draft.isFree ? null : [
    { size: 'digital', label: 'Дижитал файл', price: draft.downloadPrice },
    ...(draft.print ? [{ size: '10x15', label: '10x15 см', price: draft.printPrice }] : []),
  ];
  return {
    id: albumId,
    owner_id: userId,
    title: draft.name.trim(),
    name: draft.name.trim(),
    event_date: draft.eventDate,
    description: (draft.description || '').trim(),
    status: 'active',
    watermark_type: 'layers',
    watermark_value: wm.value,
    watermark_position: wm.position,
    download_price: draft.isFree ? 0 : draft.downloadPrice,
    size_prices: sizes,
    print_deadline: draft.print ? defaultPrintDeadlineIso(draft.eventDate) : null,
    is_free: draft.isFree,
    owner_commission: ownerCommission,
    organizer_percent: ownerCommission * 100,
    photographer_percent: owned ? 0 : 86,
    revenue_model: owned ? 'owned' : 'shared',
    share_link: shareLink,
    qr_code_url: `${typeof window !== 'undefined' ? window.location.origin : ''}${shareLink}`,
    contact_info: {},
  };
}
