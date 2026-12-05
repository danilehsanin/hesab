// Default categories created on first setup. Names only, no amounts. User can edit/archive them. Owner: thread A.
export const DEFAULT_EXPENSE = ['خانه و خانواده', 'خوراک و خرید روزانه', 'قبوض و شارژ', 'رفت‌وآمد', 'خودرو', 'درمان', 'شخصی', 'آموزش', 'تفریح و سفر', 'هدیه و کمک', 'سایر'];
export const DEFAULT_INCOME = ['برداشت از شرکت', 'حقوق', 'اجاره', 'سود سرمایه‌گذاری', 'سایر درآمد'];

/** Category objects without id (store.put assigns ids). */
export function defaultCategories() {
  return [
    ...DEFAULT_EXPENSE.map((name, i) => ({ name, type: 'expense', order: i })),
    ...DEFAULT_INCOME.map((name, i) => ({ name, type: 'income', order: i })),
  ];
}
