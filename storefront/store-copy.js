/* Store texts (1.1.11): the single module that reads storeSettings/copy
 * and storeSettings/templateCopy_<id> and applies them to the shell.
 * Imported by app.js only — app.js owns the Firebase SDK and passes
 * db + the Firestore functions in at each call, so this module never
 * imports or initialises Firebase itself and stays dependency-free.
 *
 * Rules the module keeps:
 * - every copy.* field has a default here (STORE_COPY_DEFAULTS); the
 *   table in the PC draft is the only reference for those defaults.
 * - a stored value that is missing, empty or blank falls back to its
 *   default; the site never blocks on a copy read (load failure -> {}).
 * - static texts are applied by applyCopy() right after boot; texts
 *   rendered at runtime (cards, cart, toasts) read the live copy
 *   through copyText() at call time, never at boot.
 * - fields marked classicOnly belong to the old shell / review modal
 *   and are never applied to Souqna chrome. */

export const STORE_COPY_DEFAULTS = {
  // Header + navigation
  searchPlaceholder: 'ابحث عن منتج… سماعات، خلاط، حذاء رياضي',
  deliveryToLabel: 'التوصيل إلى',
  cartLabel: 'السلة',
  dealsTitle: 'عروض',
  dealsTitleAccent: 'اليوم',
  allOffersLink: 'شوف كل العروض',
  gridTitleAll: 'كل المنتجات',
  sortLabel: 'ترتيب حسب',
  sortFeatured: 'الأكثر شعبية',
  sortPriceAsc: 'السعر: من الأقل للأعلى',
  sortPriceDesc: 'السعر: من الأعلى للأقل',
  sortDiscount: 'أكبر خصم',
  allCategories: 'الكل',
  noResultsTitle: 'لا توجد نتائج مطابقة',
  noResultsHint: 'جرّب كلمة بحث مختلفة أو تصفّح قسم آخر.',
  noResultsCta: 'عرض كل المنتجات',
  // Products
  recommendedTitle: 'منتجات قد تعجبك',
  discountBadge: 'خصم {pct}٪',
  saveLabel: 'وفّر {amount}',
  featuredBadge: 'منتج مميز',
  featuredMonthBadge: 'منتج الشهر',
  outOfStockBadge: 'نفدت الكمية',
  addToCart: 'أضف إلى السلة',
  specsTitle: 'المواصفات',
  qtyLabel: 'الكمية:',
  returnNote: 'استرجاع مجاني خلال 14 يوم من الاستلام.',
  promoCta: 'اطلب الآن',
  backToStore: '‹ رجوع للمتجر',
  inStockLabel: 'متوفر',
  outOfStockShort: 'غير متوفر',
  outOfStockDetail: 'غير متوفر — نفدت الكمية',
  availableQtyLabel: 'المتاح {qty} بس',
  buyNow: 'اشترِ الآن',
  // Cart
  cartTitle: 'سلة التسوق',
  cartEmptyTitle: 'السلة فارغة',
  cartEmptyText: 'لسه مضفتش أي منتج للسلة.',
  continueShopping: 'متابعة التسوق',
  summaryTitle: 'ملخص الطلب',
  checkoutSummaryTitle: 'طلبك',
  summarySubtotal: 'المجموع الفرعي',
  summarySaved: 'وفّرت من العرض',
  summaryShipping: 'الشحن',
  summaryFree: 'مجاني',
  summaryTotal: 'الإجمالي المستحق عند الاستلام',
  freeShipYes: 'مبروك — طلبك مؤهل للشحن المجاني',
  freeShipAdd: 'أضف منتجات بقيمة {amount} واحصل على شحن مجاني',
  stockOutLine: 'المنتج خلص من المخزون',
  stockOutAvailable: 'المتاح من المنتج ده {qty} بس — قلل الكمية',
  stockOutRemove: 'حذف من السلة',
  checkoutBtn: 'إتمام الطلب',
  // Checkout form
  checkoutTitle: 'بيانات التوصيل',
  formName: 'الاسم بالكامل',
  formPhone: 'رقم الموبايل',
  formPhone2: 'رقم موبايل احتياطي (اختياري)',
  formGovernorate: 'المحافظة',
  formCity: 'المدينة / المنطقة',
  formAddress: 'العنوان بالتفصيل',
  formNotes: 'ملاحظات للمندوب (اختياري)',
  formPayment: 'طريقة الدفع',
  hintName: 'مثال: محمد أحمد',
  hintPhone: '01xxxxxxxxx',
  hintCity: 'مثال: مدينة نصر',
  hintAddress: 'اسم الشارع، رقم العمارة، الدور، الشقة، وأي علامة مميزة',
  hintNotes: 'مثال: الاتصال قبل الوصول',
  hintGovernorate: '— اختر المحافظة —',
  formErrName: 'من فضلك اكتب الاسم بالكامل.',
  formErrPhone: 'اكتب رقم موبايل مصري صحيح من 11 رقم يبدأ بـ 01.',
  formErrPhone2: 'اكتب رقم موبايل مصري صحيح من 11 رقم يبدأ بـ 01.',
  formErrGov: 'من فضلك اختر المحافظة.',
  formErrCity: 'من فضلك اكتب المدينة أو المنطقة.',
  formErrAddress: 'من فضلك اكتب العنوان بالتفصيل عشان المندوب يوصلك بسهولة.',
  codTitle: 'الدفع عند الاستلام — كاش',
  codNote: 'ادفع قيمة الطلب والشحن للمندوب عند وصول طلبك. الدفع عند الاستلام هو الطريقة الوحيدة المتاحة: لا يوجد دفع بالبطاقة ولا تقسيط.',
  confirmOrder: 'تأكيد الطلب — ادفع عند الاستلام',
  orderWhatsapp: 'اطلب عبر واتساب',
  backToCart: 'رجوع للسلة',
  noDeliverySetup: 'التوصيل غير متاح حالياً — لم يتم إعداد مناطق التوصيل بعد',
  noDeliveryGov: 'التوصيل غير متاح للمحافظة دي حالياً',
  // Order success
  orderSuccessTitle: 'تم استلام طلبك بنجاح',
  orderSuccessNo: 'رقم الطلب: {id}',
  orderSuccessTotal: 'الإجمالي المستحق عند الاستلام: {amount} — هندفع كاش لما الطلب يوصلك.',
  orderSuccessCod: 'الدفع كاش عند الاستلام. هنتصل بيك على رقم الموبايل لتأكيد الطلب قبل الشحن.',
  // Footer
  aboutTitle: 'عن سوقنا',
  aboutText: 'متجر إلكتروني مصري عام — منتجات من كل الأقسام',
  footerLine1: 'أسعار منافسة وعروض يومية',
  footerLine2: 'توصيل لكل المحافظات',
  serviceTitle: 'خدمة العملاء',
  serviceLine1: 'استرجاع واستبدال خلال 14 يوم',
  serviceLine2: 'الدعم متاح يوميًا من 9 صباحًا لـ 11 مساءً',
  payShipTitle: 'الدفع والشحن',
  payShipCod: 'الدفع عند الاستلام — كاش فقط',
  payShipNoCard: 'لا يوجد دفع بالبطاقة أو تقسيط',
  footerBottom: 'الدفع عند الاستلام في كل الطلبات',
  // Feedback banner
  exitBannerTitle: 'قبل ما تمشي… ليه؟',
  exitBannerText: 'قولّنا إيه اللي معجبكش أو إيه اللي ناقص — ردك بيساعدنا نحسّن المتجر.',
  exitBannerPlaceholder: 'اكتب ملاحظتك هنا',
  exitBannerSend: 'إرسال',
  exitBannerClose: 'إغلاق',
  exitBannerMinError: 'اكتب رسالتك (10 حروف على الأقل)',
  msgFeedbackSent: 'تم إرسال ملاحظتك، شكرًا',
  // System messages
  msgAdded: 'تمت الإضافة للسلة',
  msgAddedNamed: 'تمت إضافة «{name}» إلى السلة',
  msgRemoved: 'تم حذف المنتج من السلة',
  msgCartEmpty: 'السلة فارغة حالياً',
  msgStockOut: 'المنتج ده خلص من المخزون',
  msgStockOutCart: 'في منتجات خلصت من المخزون — شيلها أو قلل الكمية',
  msgOrderFail: 'تعذر إرسال الطلب، حاول تاني',
  msgGenericError: 'حصلت مشكلة — حاول تاني',
  msgLoadFail: 'تعذر تحميل المتجر — اتأكد من الإنترنت وحاول تاني',
  msgCustomerMissing: 'بيانات العميل ناقصة',
  msgTooLarge: 'الطلب فيه منتجات أكتر من الحد المسموح',
  msgFeeChanged: 'اتغيرت رسوم التوصيل — دي الرسوم الجديدة، راجع الإجمالي وأكد تاني',
  msgPriceChanged: 'اتغير سعر منتج من اللي شفتهم — دي الأسعار الجديدة، راجع الإجمالي وأكد تاني',
  msgTotalChanged: 'اتغير الإجمالي — راجع الإجمالي الجديد وأكد تاني',
  msgChangedNotice: 'اتغيرت الأسعار أو الرسوم — دي الأرقام الجديدة، راجع الإجمالي وأكد تاني',
  msgChangedToast: 'اتغير الإجمالي — راجع الأرقام الجديدة',
  msgStockShort: 'الكمية المطلوبة أكبر من المتاح',
  msgNameRequired: 'اكتب الاسم',
  msgPhoneInvalid: 'اكتب رقم موبايل صحيح (01xxxxxxxxx)',
  msgPhone2Invalid: 'رقم الموبايل الاحتياطي مش صحيح',
  msgGovRequired: 'اختار المحافظة',
  msgCityRequired: 'اكتب المدينة أو المنطقة',
  msgAddressRequired: 'اكتب العنوان بالتفصيل',
  msgCheckData: 'راجع بيانات التوصيل',
  msgNoDeliveryAreas: 'مناطق التوصيل لسه متحددتش',
  msgDeliverTo: 'التوصيل إلى {gov}',
};

/* Fields that live in the old shell / review modal only. applyCopy()
 * never touches Souqna chrome for them, and no Souqna render path
 * reads them. */
export const CLASSIC_ONLY_FIELDS = new Set([
  'featuredMonthBadge',
  'promoCta',
  'outOfStockShort',
  'msgFeeChanged',
  'msgPriceChanged',
  'msgTotalChanged',
]);

/* Field -> where it shows. `apply` lists the static targets
 * applyCopy() writes (kind: text | textNode | attr:placeholder;
 * `index` picks one element out of querySelectorAll). `runtime`
 * names the render path that reads the field through copyText() at
 * call time instead — those targets are built fresh on every render,
 * so a one-time static write would be wiped. Every field in
 * STORE_COPY_DEFAULTS appears here exactly once. */
export const COPY_MAP = [
  { field: 'searchPlaceholder', apply: [{ selector: '#searchInput', kind: 'attr:placeholder' }] },
  { field: 'deliveryToLabel', apply: [{ selector: '#deliverBtn small', kind: 'text' }] },
  { field: 'cartLabel', apply: [{ selector: '#cartBtn strong.hide-sm', kind: 'text' }] },
  { field: 'dealsTitle', apply: [{ selector: '#dealsSection h2', kind: 'textNode' }] },
  { field: 'dealsTitleAccent', apply: [{ selector: '#dealsSection h2 span.accent', kind: 'text' }] },
  { field: 'allOffersLink', apply: [{ selector: '#allDealsBtn', kind: 'text' }] },
  { field: 'gridTitleAll', apply: [{ selector: '#gridTitle', kind: 'text' }], runtime: 'renderHome (adapter)' },
  { field: 'sortLabel', apply: [{ selector: '.sortbox', kind: 'textNode' }] },
  { field: 'sortFeatured', apply: [{ selector: '.themed-select-list li[data-value="featured"]', kind: 'text' }, { selector: '[data-dropdown="sort"] .themed-select-value', kind: 'text' }] },
  { field: 'sortPriceAsc', apply: [{ selector: '.themed-select-list li[data-value="price-asc"]', kind: 'text' }] },
  { field: 'sortPriceDesc', apply: [{ selector: '.themed-select-list li[data-value="price-desc"]', kind: 'text' }] },
  { field: 'sortDiscount', apply: [{ selector: '.themed-select-list li[data-value="discount"]', kind: 'text' }] },
  { field: 'allCategories', runtime: 'renderCategories (adapter)' },
  { field: 'noResultsTitle', apply: [{ selector: '#noResults h3', kind: 'text' }] },
  { field: 'noResultsHint', apply: [{ selector: '#noResults p', kind: 'text' }] },
  { field: 'noResultsCta', apply: [{ selector: '#resetFiltersBtn', kind: 'text' }] },
  { field: 'recommendedTitle', apply: [{ selector: '#view-product .section-head h2', kind: 'text' }] },
  { field: 'discountBadge', runtime: 'cardHtml (adapter)' },
  { field: 'saveLabel', runtime: 'cardHtml / detailHtml / saveLineHtml' },
  { field: 'featuredBadge', runtime: 'cardHtml (adapter) + renderFeatured (classic)' },
  { field: 'featuredMonthBadge', runtime: 'renderFeatured (classic)', classicOnly: true },
  { field: 'outOfStockBadge', runtime: 'cardHtml (adapter)' },
  { field: 'addToCart', runtime: 'cardHtml / detailHtml (adapter)' },
  { field: 'specsTitle', runtime: 'detailHtml (adapter)' },
  { field: 'qtyLabel', runtime: 'detailHtml (adapter)' },
  { field: 'returnNote', runtime: 'detailHtml (adapter)' },
  { field: 'promoCta', runtime: 'renderPromos (classic)', classicOnly: true },
  { field: 'backToStore', apply: [{ selector: '.back-link[data-go="home"]', kind: 'text' }] },
  { field: 'inStockLabel', runtime: 'detailHtml (adapter) + old-shell modal' },
  { field: 'outOfStockShort', runtime: 'old-shell modal', classicOnly: true },
  { field: 'outOfStockDetail', runtime: 'detailHtml (adapter)' },
  { field: 'availableQtyLabel', runtime: 'detailHtml (adapter)' },
  { field: 'buyNow', runtime: 'detailHtml (adapter)' },
  { field: 'cartTitle', apply: [{ selector: '#view-cart h2.page-title', kind: 'text' }] },
  { field: 'cartEmptyTitle', runtime: 'renderCartView (adapter)' },
  { field: 'cartEmptyText', runtime: 'renderCartView (adapter)' },
  { field: 'continueShopping', apply: [{ selector: '#view-success button[data-go="home"]', kind: 'text' }], runtime: 'renderCartView empty state (adapter)' },
  { field: 'summaryTitle', runtime: 'summaryHtml (adapter)' },
  { field: 'checkoutSummaryTitle', runtime: 'renderCheckoutSummary (adapter)' },
  { field: 'summarySubtotal', runtime: 'summaryHtml (adapter)' },
  { field: 'summarySaved', runtime: 'summaryHtml (adapter) + showReview (classic)' },
  { field: 'summaryShipping', runtime: 'summaryHtml (adapter)' },
  { field: 'summaryFree', runtime: 'summaryHtml (adapter)' },
  { field: 'summaryTotal', runtime: 'summaryHtml (adapter)' },
  { field: 'freeShipYes', runtime: 'summaryHtml (adapter)' },
  { field: 'freeShipAdd', runtime: 'summaryHtml (adapter)' },
  { field: 'stockOutLine', runtime: 'renderCartView / showReview' },
  { field: 'stockOutAvailable', runtime: 'renderCartView / showReview' },
  { field: 'stockOutRemove', runtime: 'renderCartView (adapter)' },
  { field: 'checkoutBtn', apply: [{ selector: '#view-checkout h2.page-title', kind: 'text' }], runtime: '#goCheckout (summaryHtml)' },
  { field: 'checkoutTitle', apply: [{ selector: '#view-checkout .panel h3', kind: 'text', index: 0 }], runtime: 'showInfoForm (classic)' },
  { field: 'formName', apply: [{ selector: '.field[data-field="name"] label', kind: 'text' }] },
  { field: 'formPhone', apply: [{ selector: '.field[data-field="phone"] label', kind: 'text' }] },
  { field: 'formPhone2', apply: [{ selector: '.field[data-field="phone2"] label', kind: 'text' }] },
  { field: 'formGovernorate', apply: [{ selector: '.field[data-field="gov"] label', kind: 'text' }] },
  { field: 'formCity', apply: [{ selector: '.field[data-field="city"] label', kind: 'text' }] },
  { field: 'formAddress', apply: [{ selector: '.field[data-field="address"] label', kind: 'text' }] },
  { field: 'formNotes', apply: [{ selector: 'label[for="fNotes"]', kind: 'text' }] },
  { field: 'formPayment', apply: [{ selector: '#view-checkout .panel h3', kind: 'text', index: 1 }] },
  { field: 'hintName', apply: [{ selector: '#fName', kind: 'attr:placeholder' }] },
  { field: 'hintPhone', apply: [{ selector: '#fPhone', kind: 'attr:placeholder' }] },
  { field: 'hintCity', apply: [{ selector: '#fCity', kind: 'attr:placeholder' }] },
  { field: 'hintAddress', apply: [{ selector: '#fAddress', kind: 'attr:placeholder' }] },
  { field: 'hintNotes', apply: [{ selector: '#fNotes', kind: 'attr:placeholder' }] },
  { field: 'hintGovernorate', apply: [{ selector: '.field[data-field="gov"] .themed-select-value', kind: 'text' }] },
  { field: 'formErrName', apply: [{ selector: '.field[data-field="name"] .err', kind: 'text' }] },
  { field: 'formErrPhone', apply: [{ selector: '.field[data-field="phone"] .err', kind: 'text' }] },
  { field: 'formErrPhone2', apply: [{ selector: '.field[data-field="phone2"] .err', kind: 'text' }] },
  { field: 'formErrGov', apply: [{ selector: '.field[data-field="gov"] .err', kind: 'text' }] },
  { field: 'formErrCity', apply: [{ selector: '.field[data-field="city"] .err', kind: 'text' }] },
  { field: 'formErrAddress', apply: [{ selector: '.field[data-field="address"] .err', kind: 'text' }] },
  { field: 'codTitle', apply: [{ selector: '.pay-method strong', kind: 'text' }], runtime: 'detailHtml aside (adapter)' },
  { field: 'codNote', apply: [{ selector: '.pay-method p', kind: 'text' }] },
  { field: 'confirmOrder', runtime: 'renderCheckoutSummary (adapter)' },
  { field: 'orderWhatsapp', runtime: 'showReview (classic)' },
  { field: 'backToCart', runtime: 'renderCheckoutSummary (adapter)' },
  { field: 'noDeliverySetup', runtime: 'showInfoForm (classic) + loadGovernoratesIntoDropdowns (adapter)' },
  { field: 'noDeliveryGov', runtime: 'showInfoForm (classic)' },
  { field: 'orderSuccessTitle', apply: [{ selector: '#view-success h2', kind: 'text' }] },
  { field: 'orderSuccessNo', runtime: 'onOrderSuccess (adapter)' },
  { field: 'orderSuccessTotal', runtime: 'onOrderSuccess (adapter)' },
  { field: 'orderSuccessCod', apply: [{ selector: '#successText + p', kind: 'text' }] },
  { field: 'aboutTitle', apply: [{ selector: 'footer.site .cols > div:nth-child(1) h4', kind: 'text' }] },
  { field: 'aboutText', apply: [{ selector: 'footer.site .cols > div:nth-child(1) li:nth-child(1)', kind: 'text' }] },
  { field: 'footerLine1', apply: [{ selector: 'footer.site .cols > div:nth-child(1) li:nth-child(2)', kind: 'text' }] },
  { field: 'footerLine2', apply: [{ selector: 'footer.site .cols > div:nth-child(1) li:nth-child(3)', kind: 'text' }] },
  { field: 'serviceTitle', apply: [{ selector: 'footer.site .cols > div:nth-child(2) h4', kind: 'text' }] },
  { field: 'serviceLine1', apply: [{ selector: 'footer.site .cols > div:nth-child(2) li:nth-child(1)', kind: 'text' }] },
  { field: 'serviceLine2', apply: [{ selector: 'footer.site .cols > div:nth-child(2) li:nth-child(2)', kind: 'text' }] },
  { field: 'payShipTitle', apply: [{ selector: 'footer.site .cols > div:nth-child(3) h4', kind: 'text' }] },
  { field: 'payShipCod', apply: [{ selector: 'footer.site .cols > div:nth-child(3) li:nth-child(1)', kind: 'text' }] },
  { field: 'payShipNoCard', apply: [{ selector: 'footer.site .cols > div:nth-child(3) li:nth-child(2)', kind: 'text' }] },
  { field: 'footerBottom', apply: [{ selector: 'footer.site .bottom > span:last-child', kind: 'text' }] },
  { field: 'exitBannerTitle', apply: [{ selector: '#feedbackBanner h2', kind: 'text' }] },
  { field: 'exitBannerText', apply: [{ selector: '#feedbackBanner .banner-text', kind: 'text' }] },
  { field: 'exitBannerPlaceholder', apply: [{ selector: '#fbBannerMsg', kind: 'attr:placeholder' }] },
  { field: 'exitBannerSend', apply: [{ selector: '#fbBannerSend', kind: 'text' }] },
  { field: 'exitBannerClose', apply: [{ selector: '#fbBannerClose', kind: 'text' }] },
  { field: 'exitBannerMinError', runtime: 'feedback banner send (this module)' },
  { field: 'msgFeedbackSent', runtime: 'feedback banner send (this module)' },
  { field: 'msgAdded', runtime: 'addToCart (app.js)' },
  { field: 'msgAddedNamed', runtime: 'adapter add-to-cart' },
  { field: 'msgRemoved', runtime: 'adapter remove-from-cart' },
  { field: 'msgCartEmpty', runtime: 'beginCheckoutAttempt / goToCheckout' },
  { field: 'msgStockOut', runtime: 'adapter + submitOrder' },
  { field: 'msgStockOutCart', runtime: 'goToCheckout (adapter)' },
  { field: 'msgOrderFail', runtime: 'submitOrder error screen' },
  { field: 'msgGenericError', runtime: 'onOrderError (adapter) + feedback banner' },
  { field: 'msgLoadFail', runtime: 'waitForBridge (adapter)' },
  { field: 'msgCustomerMissing', runtime: 'validateOrder (app.js)' },
  { field: 'msgTooLarge', runtime: 'submitOrder (app.js)' },
  { field: 'msgFeeChanged', runtime: 'showReview (classic)', classicOnly: true },
  { field: 'msgPriceChanged', runtime: 'showReview (classic)', classicOnly: true },
  { field: 'msgTotalChanged', runtime: 'showReview (classic)', classicOnly: true },
  { field: 'msgChangedNotice', runtime: 'onOrderError (adapter)' },
  { field: 'msgChangedToast', runtime: 'onOrderError (adapter)' },
  { field: 'msgStockShort', runtime: 'submitOrder (app.js)' },
  { field: 'msgNameRequired', runtime: 'validateCheckout / showInfoForm' },
  { field: 'msgPhoneInvalid', runtime: 'validateCheckout / showInfoForm' },
  { field: 'msgPhone2Invalid', runtime: 'validateCheckout / showInfoForm' },
  { field: 'msgGovRequired', runtime: 'validateCheckout / showInfoForm' },
  { field: 'msgCityRequired', runtime: 'validateCheckout / showInfoForm' },
  { field: 'msgAddressRequired', runtime: 'validateCheckout / showInfoForm' },
  { field: 'msgCheckData', runtime: 'validateCheckout (adapter)' },
  { field: 'msgNoDeliveryAreas', runtime: 'bindDeliverBtn (adapter)' },
  { field: 'msgDeliverTo', runtime: 'bindDeliverBtn (adapter)' },
];

/* Template texts: one doc per template (storeSettings/templateCopy_<id>).
 * Defaults are the template files' own texts. */
export const TEMPLATE_COPY_DEFAULTS = {
  classic: {
    eyebrow: 'مجموعة جديدة — 2026',
    shopByCategory: 'تسوق حسب القسم',
    bestSellers: 'الأكثر مبيعاً',
    priceFrom: 'السعر من',
    priceTo: 'إلى',
    whyCard1Title: 'تشكيلة متجددة',
    whyCard1Text: 'منتجات وأقسام بتتحدث من البرنامج.',
    whyCard2Title: 'اطلب في خطوتين',
    whyCard2Text: 'بياناتك، مراجعة، وتأكيد — وطلبك يتحرك.',
    whyCard3Text: 'ادفع كاش لما طلبك يوصلك لحد البيت.',
    sectionSubtitle: 'كل ما يحتاجه جهازك في مكان واحد',
    chipFast: 'شحن سريع 65W',
    contactTitle: 'تواصل معنا',
    contactSubtitle: 'عندك شكوى أو اقتراح؟ ابعتهالنا.',
    feedbackPrompt: 'عندك ملاحظة؟ قلّنا رأيك',
    orderConfirmed: 'طلبك اتأكد واتحرك!',
    skipLabel: 'تخطي',
    navSections: 'الأقسام',
    navOffers: 'العروض',
  },
  bazaar: {
    heroTitle: 'بازار — عروض كل يوم، أسعار على قد الإيد',
    shopByCategory: 'تسوّق حسب القسم',
    offersTitle: 'عروض اليوم',
    discountUpTo: 'خصومات تصل لـ {pct}٪',
    trustLine: 'الدفع عند الاستلام • توصيل لكل المحافظات',
    reassureTitle: 'اطلب وانت مطمّن',
    contactTitle: 'عندك شكوى؟',
    contactText: 'راسلنا واتساب على الرقم ده وهنرد عليك في أقرب وقت',
    searchPlaceholder: 'دوّر على عرض…',
    whatsappLabel: 'واتساب',
    deliveryLabel: 'توصيل',
    deliveryAll: 'توصيل لكل المحافظات',
    discountLabel: 'خصم',
  },
  gallery: {
    heroTitle1: 'كل ما تحتاجه.',
    heroTitle2: 'ولا شيء زائد.',
    heroSubtitle: 'منتجات مختارة بعناية، وأسعار واضحة، والدفع عند الاستلام.',
    heroCta: 'تسوّق الآن',
    pickedTitle: 'اخترنا لك',
    newTitle: 'وصل حديثاً',
    aboutText: 'متجر صغير، منتجات مختارة، وتجربة هادئة.',
    contactTitle: 'تواصل معنا',
    contactText: 'عندك سؤال أو شكوى؟',
    whatsappText: 'كلمنا واتساب، وهنرد عليك.',
    shopByCategory: 'تسوّق حسب القسم',
    allProducts: 'كل المنتجات',
    categoriesTitle: 'الأقسام',
    productsTitle: 'المنتجات',
    newBadge: 'جديد',
    picksTitle: 'مختارات',
    deliveryFeeLabel: 'رسوم التوصيل:',
    whatsappOrder: 'واتساب للطلب',
  },
  scroll: {
    heroText: 'متجر صغير بيوصلك اللي تحتاجه لحد باب البيت، والدفع عند الاستلام.',
    filterTitle: 'فلترة وترتيب',
    featuredLabel: 'مميز',
    orderNow: 'اطلب الآن',
    productView: 'عرض المنتج',
    contactTitle: 'تواصل معنا',
    contactText: 'عندك شكوى أو استفسار؟ راسلنا واتساب على الرقم ده وهنرد عليك.',
    complaintsNote: 'الشكاوى بتترد عليها من المتجر مباشرة.',
    allLabel: 'الكل',
    deliveryFeeLabel: 'رسوم التوصيل',
    codNote: 'ادفع كاش لما تستلم طلبك.',
  },
  speclab: {
    aboutTitle: 'ABOUT // عن المتجر',
    aboutWho: 'إحنا مين',
    aboutText: 'متجر بيبيع منتجات مختارة، والدفع عند الاستلام. قارن المواصفات والسعر قبل ما تطلب — اللي شايفه هو اللي هيوصلك.',
    labPick: 'LAB PICK',
    labPickAr: 'مختار المختبر',
    productsTitle: 'PRODUCTS // الكل',
    listView: 'قائمة',
    gridView: 'شبكة',
    compareTitle: 'COMPARE // مقارنة',
    compareHint: 'اختار منتجين أو أكثر من زر «قارن» عشان تشوف مواصفاتهم جنب بعض.',
    compareCta: 'قارن',
    compareTeaser: 'قارن المواصفات قبل ما تشتري',
    complaintsTitle: 'COMPLAINTS // شكاوى',
    complaintsText: 'عندك شكوى أو ملاحظة؟',
    complaintsNote: 'قولنا اللي حصل وهنرد عليك. للشكاوى راسلنا واتساب على الرقم:',
    searchPlaceholder: 'ابحث عن منتج… وقارن المواصفات',
    allLabel: 'الكل',
    availableLabel: 'متوفر',
    whatsappOrder: 'اطلب واتساب',
  },
  boutique: {
    aboutTitle: 'إحنا مين وليه تشتري مننا',
    aboutText: 'إحنا دكان صغير بقلب كبير. بنختار كل قطعة بنعرضها بنفسنا، وبنحط سعرها بوضوح من غير لف ودوران.',
    picksTitle: 'مختاراتنا',
    picksSubtitle: 'قطع اخترناها لك بعناية',
    shopByCategory: 'تسوّق حسب القسم',
    categoryHint: 'اختار القسم اللي يناسبك، وابدأ منه',
    allProducts: 'كل المنتجات',
    storeLine: 'كل حاجة في الدكان، في مكان واحد',
    heroLine: 'كل اللي تحتاجه، من مكان واحد',
    heroSubtitle: 'قطع مختارة بعناية، وأسعار واضحة، والدفع عند الاستلام.',
    shopNow: 'تسوّق دلوقتي',
    orderNow: 'اطلب دلوقتي، وادفع لما طلبك يوصلك',
    contactTitle: 'تواصل معنا',
    contactText: 'عندك شكوى أو ملاحظة أو سؤال عن طلبك؟ ابعتلنا، وهنرد عليك في أقرب وقت.',
    contactNote: 'بنقرأ كل رسالة بنفسنا، ورأيك بيفرق معانا.',
    whatsappCta: 'كلّمنا واتساب',
    whatsappNote: 'لو محتاج تسأل عن أي حاجة قبل ما تطلب، ابعتلنا على واتساب وهنرد عليك بنفسنا.',
    whatsappOrder: 'واتساب للطلب',
    deliveryAll: 'توصيل لكل المحافظات',
  },
};

/* Slot-aware template fields: the template renders the text around a
 * live slot the shell fills (e.g. bazaar «خصومات تصل لـ » + the max
 * discount %). Exact-match cannot work on those, so the stored value
 * is split on its placeholder: the part before it replaces the text
 * node before the slot, and the slot keeps the shell's computed
 * value (or the caller's slotValues, when given). */
export const TEMPLATE_COPY_SLOTS = {
  bazaar: {
    discountUpTo: { placeholder: 'pct', slot: 'max-discount-pct' },
  },
};

/* ---------- placeholders ---------- */

/* Plain text substitution for {pct} / {amount} / {qty} / {name} /
 * {id} / {gov}. Unknown placeholders are left untouched. */
export function fill(tpl, vars) {
  if (typeof tpl !== 'string') return '';
  if (!vars || typeof vars !== 'object') return tpl;
  return tpl.replace(/\{(\w+)\}/g, (m, key) => {
    if (Object.prototype.hasOwnProperty.call(vars, key) && vars[key] !== undefined && vars[key] !== null) {
      return String(vars[key]);
    }
    return m;
  });
}

function storedValue(v) {
  return (typeof v === 'string' && v.trim()) ? v : null;
}

/* Stored copy merged over the defaults: a missing/blank stored value
 * keeps the default, so clearing a field restores the fixed text. */
export function resolveCopy(stored) {
  const out = { ...STORE_COPY_DEFAULTS };
  if (stored && typeof stored === 'object') {
    for (const key of Object.keys(STORE_COPY_DEFAULTS)) {
      const v = storedValue(stored[key]);
      if (v !== null) out[key] = v;
    }
  }
  return out;
}

/* The live copy: applyCopy() refreshes it, copyText() reads it at
 * call time. Mirrored on window.__storeCopy for the classic script
 * (souqna-adapter.js) via the bridge. */
let liveCopy = { ...STORE_COPY_DEFAULTS };

export function getLiveCopy() {
  return liveCopy;
}

export function copyText(field, vars) {
  const tpl = liveCopy[field] ?? STORE_COPY_DEFAULTS[field] ?? '';
  return fill(tpl, vars);
}

/* ---------- reads (Firestore functions come from app.js) ---------- */

export async function loadCopy(fns) {
  try {
    const snap = await fns.getDoc(fns.doc(fns.db, 'storeSettings', 'copy'));
    if (snap && snap.exists && snap.exists()) {
      const data = snap.data();
      return (data && typeof data === 'object') ? data : {};
    }
    return {};
  } catch (_) {
    return {};
  }
}

export async function loadTemplateCopy(fns, templateId) {
  try {
    const snap = await fns.getDoc(fns.doc(fns.db, 'storeSettings', `templateCopy_${templateId}`));
    if (snap && snap.exists && snap.exists()) {
      const data = snap.data();
      return (data && typeof data === 'object') ? data : {};
    }
    return {};
  } catch (_) {
    return {};
  }
}

/* ---------- static application ---------- */

function setTextNode(el, value) {
  if (!el) return;
  const kids = el.childNodes || [];
  for (let i = 0; i < kids.length; i += 1) {
    if (kids[i] && kids[i].nodeType === 3) {
      kids[i].nodeValue = value;
      return;
    }
  }
  el.textContent = value;
}

function applyOne(root, target, value) {
  if (!root) return;
  let el = null;
  if (typeof target.index === 'number') {
    const list = (typeof root.querySelectorAll === 'function')
      ? root.querySelectorAll(target.selector) : [];
    el = list[target.index] || null;
  } else if (typeof root.querySelector === 'function') {
    el = root.querySelector(target.selector);
  }
  if (!el) return;
  if (target.kind === 'attr:placeholder') {
    if (typeof el.setAttribute === 'function') el.setAttribute('placeholder', value);
    else el.placeholder = value;
  } else if (target.kind === 'textNode') {
    setTextNode(el, value);
  } else {
    el.textContent = value;
  }
}

/* Applies the resolved copy to the static shell. `mode` is 'souqna'
 * or a template id: Classic-only fields are never written into
 * Souqna chrome. `root` defaults to the page document; tests pass a
 * stub root. Returns the resolved copy. */
export function applyCopy(stored, opts) {
  const options = opts || {};
  const resolved = resolveCopy(stored);
  /* aboutTitle (PC draft §4 tab 6 + §8 C7): a missing/blank stored
   * value falls back to «عن {brand}», not the fixed «عن سوقنا» —
   * the footer must follow a rename. The brand is the settings
   * brandName boot already loaded (options.brandName), default
   * «سوقنا» — the same resolution the Souqna adapter uses for its
   * brand slots. STORE_COPY_DEFAULTS.aboutTitle stays «عن سوقنا»
   * for PC-table parity; only the render fallback is dynamic. */
  if (storedValue(stored && stored.aboutTitle) === null) {
    resolved.aboutTitle = `عن ${storedValue(options.brandName) || 'سوقنا'}`;
  }
  liveCopy = resolved;
  if (typeof window !== 'undefined') window.__storeCopy = resolved;
  const root = options.root
    || (typeof document !== 'undefined' ? document : null);
  if (!root) return resolved;
  const mode = options.mode || 'souqna';
  for (const entry of COPY_MAP) {
    if (!entry.apply) continue;
    if (mode === 'souqna' && CLASSIC_ONLY_FIELDS.has(entry.field)) continue;
    const value = resolved[entry.field];
    for (const target of entry.apply) applyOne(root, target, value);
  }
  return resolved;
}

/* ---------- template copy ---------- */

function walkTextNodes(node, visit) {
  if (!node) return false;
  const kids = node.childNodes || [];
  for (let i = 0; i < kids.length; i += 1) {
    const child = kids[i];
    if (!child) continue;
    if (child.nodeType === 3) {
      if (visit(child)) return true;
    } else if (child.nodeType === 1) {
      const tag = (child.tagName || '').toUpperCase();
      if (tag === 'SCRIPT' || tag === 'STYLE') continue;
      if (walkTextNodes(child, visit)) return true;
    }
  }
  return false;
}

/* A slot field with no matching [data-slot], or no text node before
 * the slot, cannot apply: the caller must hear about it instead of
 * the field vanishing silently. Returns 'applied', 'no-slot' or
 * 'no-text'. */
function applySlotField(root, stored, slotDef, slotValues) {
  const marker = `{${slotDef.placeholder}}`;
  const at = stored.indexOf(marker);
  const prefix = at >= 0 ? stored.slice(0, at) : stored;
  const slots = (typeof root.querySelectorAll === 'function')
    ? root.querySelectorAll(`[data-slot="${slotDef.slot}"]`) : [];
  if (!slots.length) return 'no-slot';
  let changed = false;
  for (let i = 0; i < slots.length; i += 1) {
    const slotEl = slots[i];
    let prev = slotEl.previousSibling;
    while (prev && prev.nodeType !== 3) prev = prev.previousSibling;
    if (prev) {
      prev.nodeValue = prefix;
      changed = true;
    }
    if (slotValues && slotValues[slotDef.placeholder] !== undefined
      && slotValues[slotDef.placeholder] !== null) {
      slotEl.textContent = `${slotValues[slotDef.placeholder]}%`;
    }
  }
  return changed ? 'applied' : 'no-text';
}

/* Applies stored template texts after the template rendered, by
 * exact text-node match on the defaults. A field whose default text
 * is not found is skipped silently; a slot field that cannot apply
 * warns and is reported in the returned `unapplied` list, so the
 * caller can log it. The walk is scoped to #templateRoot when it
 * exists — the template's own texts, never the shell's. Souqna
 * never calls this. Returns { applied, unapplied }. */
export function applyTemplateCopy(stored, templateId, opts) {
  const options = opts || {};
  const doc = (typeof document !== 'undefined') ? document : null;
  const root = options.root
    || (doc && typeof doc.getElementById === 'function'
      ? (doc.getElementById('templateRoot') || doc) : doc);
  if (!root || !stored || typeof stored !== 'object') return { applied: {}, unapplied: [] };
  const defaults = TEMPLATE_COPY_DEFAULTS[templateId] || {};
  const slots = TEMPLATE_COPY_SLOTS[templateId] || {};
  const applied = {};
  const unapplied = [];
  for (const field of Object.keys(defaults)) {
    const value = storedValue(stored[field]);
    if (value === null) continue;
    if (slots[field]) {
      const status = applySlotField(root, value, slots[field], options.slotValues);
      if (status === 'applied') {
        applied[field] = value;
      } else {
        const slot = slots[field].slot;
        if (status === 'no-slot') {
          console.warn(`templateCopy: slot "${slot}" not found for ${templateId}.${field}`);
        } else {
          console.warn(`templateCopy: slot "${slot}" has no text before it for ${templateId}.${field}`);
        }
        unapplied.push(field);
      }
      continue;
    }
    const fallback = defaults[field];
    const done = walkTextNodes(root, (node) => {
      if ((node.nodeValue || '').trim() === String(fallback).trim()) {
        node.nodeValue = value;
        return true;
      }
      return false;
    });
    if (done) applied[field] = value;
  }
  return { applied, unapplied };
}

/* ---------- Souqna hero band ---------- */

/* Fills the Souqna hero band (#heroBand, first child of #view-home)
 * from storeSettings/homepage. The band stays completely hidden
 * while every hero field is empty, so the live site keeps its shape
 * until hero text is written; each part shows only when its own
 * field is set. */
export function renderHeroBand(homepage, root) {
  const doc = root || (typeof document !== 'undefined' ? document : null);
  if (!doc) return false;
  const band = (typeof doc.querySelector === 'function')
    ? doc.querySelector('#heroBand') : null;
  if (!band) return false;
  const hp = (homepage && typeof homepage === 'object') ? homepage : {};
  const text = (v) => (typeof v === 'string' ? v.trim() : '');
  const title = text(hp.heroTitle);
  const accent = text(hp.heroAccent);
  const subtitle = text(hp.heroSubtitle);
  const imageUrl = text(hp.heroImageUrl);
  const cta1 = text(hp.heroCta1);
  const cta2 = text(hp.heroCta2);
  const any = title || accent || subtitle || imageUrl || cta1 || cta2;
  // The .hidden class (not the hidden attribute): .btn and img carry
  // author display rules that beat the UA [hidden] rule.
  band.classList.toggle('hidden', !any);
  if (!any) return false;
  const heading = band.querySelector ? band.querySelector('.hero-band-heading') : null;
  if (heading) heading.classList.toggle('hidden', !(title || accent));
  const setPart = (selector, value) => {
    const el = band.querySelector ? band.querySelector(selector) : null;
    if (!el) return;
    el.classList.toggle('hidden', !value);
    if (!value) return;
    if (el.tagName === 'IMG') el.setAttribute('src', value);
    else el.textContent = value;
  };
  setPart('.hero-band-title', title);
  setPart('.hero-band-accent', accent);
  setPart('.hero-band-subtitle', subtitle);
  setPart('.hero-band-img', imageUrl);
  setPart('[data-hero-cta="1"]', cta1);
  setPart('[data-hero-cta="2"]', cta2);
  if (!band.dataset.heroWired) {
    band.dataset.heroWired = '1';
    const scrollTo = (selector) => {
      const target = (typeof document !== 'undefined') ? document.querySelector(selector) : null;
      if (target && typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    };
    const b1 = band.querySelector('[data-hero-cta="1"]');
    const b2 = band.querySelector('[data-hero-cta="2"]');
    if (b1 && typeof b1.addEventListener === 'function') {
      b1.addEventListener('click', () => scrollTo('#productGrid'));
    }
    if (b2 && typeof b2.addEventListener === 'function') {
      b2.addEventListener('click', () => scrollTo('#catNav'));
    }
  }
  return true;
}

/* ---------- feedback banner ---------- */

export const FEEDBACK_MIN_LENGTH = 10;

/* Wires the feedback banner (#feedbackBanner, last child of
 * #view-home). Close hides it for the rest of the session only (an
 * in-memory flag, never storage). Send writes the feedback doc in
 * exactly the shape the rules allow; a failed write leaves the
 * banner visible so the text is not lost. In preview mode the banner
 * is hidden and nothing is sent. Returns a small controller the
 * tests drive (and app.js ignores). */
export function wireFeedbackBanner(env) {
  const root = (env && env.root)
    || (typeof document !== 'undefined' ? document : null);
  const empty = { banner: null, send: async () => false, close: () => {} };
  if (!root || typeof root.querySelector !== 'function') return empty;
  const banner = root.querySelector('#feedbackBanner');
  if (!banner) return empty;
  const close = () => {
    banner.classList.add('hidden');
  };
  if (env.isPreviewMode) {
    banner.classList.add('hidden');
    return { banner, send: async () => false, close };
  }
  const toast = (typeof env.toast === 'function') ? env.toast : () => {};
  const msgEl = root.querySelector('#fbBannerMsg');
  const errEl = root.querySelector('#fbBannerErr');
  const sendBtn = root.querySelector('#fbBannerSend');
  const closeBtn = root.querySelector('#fbBannerClose');
  // A second send while the write is still in flight is ignored and
  // the button stays disabled until the write settles, so a rapid
  // double-click can never write the same feedback twice.
  let sending = false;
  const send = async () => {
    if (sending) return false;
    const msg = msgEl ? String(msgEl.value || '').trim() : '';
    if (msg.length < FEEDBACK_MIN_LENGTH) {
      if (errEl) {
        errEl.classList.remove('hidden');
        errEl.textContent = copyText('exitBannerMinError');
      }
      return false;
    }
    if (errEl) errEl.classList.add('hidden');
    sending = true;
    if (sendBtn) sendBtn.disabled = true;
    try {
      const fns = env.fns || {};
      await fns.setDoc(fns.doc(fns.collection(env.db, 'feedback')), {
        name: '', email: '', phone: '', message: msg,
        source: 'exit-feedback', createdAt: fns.serverTimestamp(),
      });
    } catch (_) {
      toast(copyText('msgGenericError'));
      return false;
    } finally {
      sending = false;
      if (sendBtn) sendBtn.disabled = false;
    }
    toast(copyText('msgFeedbackSent'));
    close();
    return true;
  };
  if (sendBtn && typeof sendBtn.addEventListener === 'function') {
    sendBtn.addEventListener('click', () => { send().catch(() => {}); });
  }
  if (closeBtn && typeof closeBtn.addEventListener === 'function') {
    closeBtn.addEventListener('click', close);
  }
  return { banner, send, close };
}
