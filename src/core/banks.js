// Iranian banks for the "which bank" picker. Optional field `bank` (key) on a bank-kind Account; additive, no migration.
export const BANKS = {
  melli: 'ملی', mellat: 'ملت', saderat: 'صادرات', tejarat: 'تجارت', sepah: 'سپه', refah: 'رفاه کارگران', keshavarzi: 'کشاورزی',
  maskan: 'مسکن', tosee_saderat: 'توسعه صادرات', tosee_taavon: 'توسعه تعاون', post: 'پست بانک', sanat_madan: 'صنعت و معدن',
  eghtesad_novin: 'اقتصاد نوین', parsian: 'پارسیان', pasargad: 'پاسارگاد', karafarin: 'کارآفرین', saman: 'سامان', sina: 'سینا',
  sarmayeh: 'سرمایه', shahr: 'شهر', day: 'دی', iran_zamin: 'ایران‌زمین', ayandeh: 'آینده', gardeshgari: 'گردشگری',
  khavarmiane: 'خاورمیانه', ghavamin: 'قوامین', hekmat: 'حکمت ایرانیان', mehr: 'قرض‌الحسنه مهر ایران', resalat: 'قرض‌الحسنه رسالت',
  iran_venezuela: 'ایران ونزوئلا', blu: 'بلو', other: 'بانک دیگر',
};
export const BANK_LIST = Object.entries(BANKS);
export const bankName = (key) => (BANKS[key] ? (key === 'other' ? 'بانک' : 'بانک ' + BANKS[key]) : '');
