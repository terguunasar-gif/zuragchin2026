export type WizardRole = 'photographer' | 'organizer';
export type WizardPurpose = 'community' | 'family' | 'sell';

export interface AlbumWizardDraft {
  step: 1 | 2 | 3 | 4;
  role: WizardRole | null;
  purpose: WizardPurpose | null;
  name: string;
  eventDate: string;
  isFree: boolean;
  downloadPrice: number;
  print: boolean;
  printPrice: number;
  faceSearch: boolean;
  /** Бүртгэлийн дараа цомгийг үүсгэ */
  pendingCreate: boolean;
}

const KEY = 'zm_album_wizard';

export function emptyWizard(): AlbumWizardDraft {
  const today = new Date();
  const m = String(today.getMonth() + 1).padStart(2, '0');
  const d = String(today.getDate()).padStart(2, '0');
  return {
    step: 1, role: null, purpose: null, name: '', eventDate: `${today.getFullYear()}-${m}-${d}`,
    isFree: true, downloadPrice: 1000, print: false, printPrice: 10000, faceSearch: false, pendingCreate: false,
  };
}

/** Цомог үүсгэхэд тусдаа төлбөр байхгүй. Багц, түгжээ, сунгалт дараа нь төлнө. */
export function wizardCreationCost(): number {
  return 0;
}

export function applyPurpose(draft: AlbumWizardDraft, purpose: WizardPurpose, minPrice = 1000): AlbumWizardDraft {
  const names: Record<WizardPurpose, string> = {
    community: 'Хамт олны баяр',
    family: 'Гэр бүлийн баяр',
    sell: 'Зургийн цомог',
  };
  if (purpose === 'sell') {
    return { ...draft, purpose, name: draft.name || names.sell, isFree: false, downloadPrice: minPrice, print: true, faceSearch: true };
  }
  if (purpose === 'family') {
    return { ...draft, purpose, name: draft.name || names.family, isFree: true, downloadPrice: 0, print: true, faceSearch: true };
  }
  return { ...draft, purpose, name: draft.name || names.community, isFree: true, downloadPrice: 0, print: false, faceSearch: false };
}

export function wizardFeatures(draft: AlbumWizardDraft): { title: string; detail: string }[] {
  const list = [
    { title: 'LED дэлгэцээр харуулах', detail: 'Цомгийн «Дэлгэц» хуудас зургийг бүтэн дэлгэцээр ээлжилнэ.' },
    { title: 'Таблетаар үзэж, зураг бүрийн QR-аар сонгох', detail: 'Киоск горимд зураг бүрийн хажууд QR гарна. Уншуулахад тэр зураг сагсанд орно.' },
  ];
  if (draft.faceSearch) {
    list.push({ title: 'Царайгаар хайх', detail: 'Зочин селфи авахад өөрийнхөө зургийг цомгоос олно.' });
  }
  if (draft.print) {
    list.push({ title: 'Угаалгах', detail: `Угаалгах захиалга арга хэмжээнээс 7 хоног (${printUntil(draft.eventDate)}) хүртэл.` });
  }
  if (draft.isFree) list.push({ title: 'Үнэгүй татах', detail: 'Зургийг үнэгүй татна. Цомгийг идэвхжүүлэх багцыг зураг оруулсны дараа төлнө.' });
  else list.push({ title: 'Үнэтэй татах', detail: `Нэг зургийн татах үнэ ₮${draft.downloadPrice.toLocaleString('mn-MN')}.` });
  return list;
}

export function printUntil(eventDate: string): string {
  const d = new Date(`${(eventDate || '').slice(0, 10)}T12:00:00`);
  if (!Number.isFinite(d.getTime())) return '';
  d.setDate(d.getDate() + 7);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function loadWizard(): AlbumWizardDraft {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!raw || typeof raw !== 'object') return emptyWizard();
    return { ...emptyWizard(), ...raw, step: ([1, 2, 3, 4] as const).includes(raw.step) ? raw.step : 1 };
  } catch {
    return emptyWizard();
  }
}

export function saveWizard(draft: AlbumWizardDraft) {
  try { localStorage.setItem(KEY, JSON.stringify(draft)); } catch { /* */ }
}

export function clearWizard() {
  try { localStorage.removeItem(KEY); } catch { /* */ }
}
