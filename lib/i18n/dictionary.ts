/**
 * The shape every dictionary (en.ts, es.ts) must satisfy. Grouped by
 * screen/feature so the file mirrors app/'s own route structure -- makes
 * it easy to find "the strings for X" while translating or wiring a new
 * component. Templated/pluralized strings are functions, not raw strings
 * with placeholders: a function's parameter list is checked by the
 * compiler the same as any other call site, so a translation that drops
 * or misuses a variable is a type error, not a silent runtime bug.
 */
/**
 * The pay-cadence-aware vocabulary every period-referencing dictionary key
 * is parameterized with (see Dictionary.periodVocab below and the Phase
 * 11.5 copy sweep) -- rather than quadrupling the whole dictionary (2
 * languages x 2 cadences), just this small slice of period-specific words
 * gets duplicated per cadence, and every other string interpolates from
 * it. English never borrows the Spanish "quincena"/"quincenal" -- it uses
 * "paycheck"/"biweekly" (this app's own vocabulary decision: budgeting by
 * paycheck, twice-monthly pay is colloquially "biweekly" in everyday
 * English); Spanish keeps "quincena"/"quincenal", the actual local term.
 * English also needs no grammatical care ("this paycheck"/"this month"
 * takes no gender agreement); Spanish does -- "esta quincena" (feminine)
 * vs "este mes" (masculine) changes the article on every adjacent phrase,
 * not just the noun, so each Spanish field is written whole, not
 * assembled from noun + a shared article.
 */
export type PeriodVocab = {
  /** "paycheck" / "quincena" | "month" / "mes" */
  noun: string;
  /** "paychecks" / "quincenas" | "months" / "meses" */
  nounPlural: string;
  /** "this paycheck" / "esta quincena" | "this month" / "este mes" */
  thisPeriod: string;
  /** "next paycheck" / "próxima quincena" | "next month" / "próximo mes" */
  nextPeriod: string;
  /** "last paycheck" / "quincena pasada" | "last month" / "mes pasado" */
  lastPeriod: string;
  /** "current paycheck" / "quincena actual" | "current month" / "mes actual" */
  currentPeriodAdj: string;
  /** "biweekly" / "quincenal" | "monthly" / "mensual" */
  adjective: string;
  /** "every paycheck" / "cada quincena" | "every month" / "cada mes" */
  everyPeriod: string;
};

export type Dictionary = {
  /** Keyed by the account's own budgetFrequency (lowercased) -- see lib/quincena-pace.ts's BudgetFrequency for the source enum this mirrors. */
  periodVocab: { quincenal: PeriodVocab; monthly: PeriodVocab };

  common: {
    save: string;
    saving: string;
    cancel: string;
    delete: string;
    deleting: string;
    edit: string;
    continue: string;
    back: string;
    loading: string;
    invalidInput: string;
    tooManyAttempts: (seconds: number) => string;
    optional: string;
    confirm: string;
    close: string;
    /** Shared by the onboarding cadence picker and Profile's BudgetFrequencyRow -- one pair of labels, not duplicated per screen. */
    budgetFrequency: { quincenal: string; monthly: string };
    /** Shared by onboarding's new pay-cadence picker and Profile's IncomeFrequencyRow -- purely descriptive (how often income arrives), distinct from budgetFrequency above (which controls actual cycle-length math). Only two options -- BIWEEKLY was removed as a distinct value, collapsed into SEMIMONTHLY. */
    payFrequency: { monthly: string; semimonthly: string };
    /** Shared by the two top-level ("use client") error boundaries -- app/error.tsx and app/(app)/error.tsx -- whose title/retry text is identical to app/(onboarding)/error.tsx's own onboarding.error.title/retry (reused directly from there), but whose body copy is distinct per screen. */
    error: {
      appBody: string;
      rootBody: string;
    };
  };

  nav: {
    home: string;
    activity: string;
    plan: string;
    profile: string;
    addTransaction: string;
  };

  landing: {
    navHowItWorks: string;
    navFeatures: string;
    navPricing: string;
    navPrimary: string;
    logIn: string;
    getStarted: string;
    eyebrow: (vocab: PeriodVocab) => string;
    h1: string;
    subDesktop: string;
    subMobile: (vocab: PeriodVocab) => string;
    trustLineDesktop: string;
    trustLineMobile: string;
    alreadyHaveAccount: string;
    checklistSetup: string;
    checklistRecurring: string;
    checklistGmail: string;
    deviceLeftThisQuincena: (vocab: PeriodVocab) => string;
    deviceGroceries: string;
    deviceTransport: string;
    deviceSavingsGoal: string;
    deviceNextQuincena: (vocab: PeriodVocab) => string;
    feature1Title: string;
    feature1Body: string;
    feature2Title: string;
    feature2Body: string;
    feature3Title: string;
    feature3Body: string;
    ctaTitle: (vocab: PeriodVocab) => string;
    ctaBody: string;
    footerCopyright: string;
    footerPrivacy: string;
    footerTerms: string;
    footerSupport: string;
  };

  auth: {
    backToHome: string;
    login: {
      title: string;
      subtitle: (vocab: PeriodVocab) => string;
      metaTitle: string;
      submitting: string;
      submit: string;
      error: string;
      agreeBefore: string;
      termsLink: string;
      agreeAnd: string;
      privacyLink: string;
      termsRequired: string;
    };
  };

  onboarding: {
    stepBack: (step: string) => string;
    stepNames: { income: string; expenses: string; goal: string };
    error: { title: string; body: string; retry: string };
    complete: { metaTitle: string; title: string; redirecting: (vocab: PeriodVocab) => string };
    income: {
      /** Cents-style typing, explained: the last two digits are cents. */
      typingHint: string;
      /** Net pay under $100 is usually a missed "00": "Is $12.00 right?" */
      smallAmountCheck: (amount: string) => string;
      smallAmountYes: string;
      /** Returns to the amount field. */
      smallAmountFix: string;
      metaTitle: string;
      kicker: string;
      question: string;
      explainer: (vocab: PeriodVocab) => string;
      label: (vocab: PeriodVocab) => string;
      hint: (vocab: PeriodVocab) => string;
      saving: string;
      continue: string;
      /** The budget-cadence picker's own label -- above the two budgetFrequency options (see common.budgetFrequency). Asks how the user wants to BUDGET, not how they get paid -- see payCadenceLabel below for the separate, genuinely-about-paychecks question. */
      cadenceLabel: string;
      /** The pay-cadence picker's own label -- above the two payFrequency options (see common.payFrequency). Purely descriptive on its own, but constrains cadenceLabel's own picker: MONTHLY pay forces MONTHLY budget and hides that picker. */
      payCadenceLabel: string;
    };
    expenses: {
      metaTitle: string;
      kicker: string;
      question: (vocab: PeriodVocab) => string;
      explainer: (vocab: PeriodVocab) => string;
      untitled: string;
      /** Meta line under an added row: its charge date, or that it has none. */
      rowMeta: (dueDay: number | null) => string;
      removeAria: (name: string) => string;
      namePlaceholder: string;
      /** Shown while the list is empty -- an example, never a saved row. */
      exampleHint: string;
      amountPlaceholder: string;
      nameAria: string;
      dueDayAria: string;
      dueDayOption: string;
      addButton: string;
      tipLabel: string;
      tipBody: string;
      saving: string;
      continueWithItems: (count: number) => string;
      continueNoItems: string;
      skip: string;
    };
    goal: {
      metaTitle: string;
      kicker: string;
      question: string;
      explainer: string;
      nameLabel: string;
      namePlaceholder: string;
      alreadySavedLabel: string;
      targetLabel: string;
      perQuincenaLabel: (vocab: PeriodVocab) => string;
      perQuincenaHint: string;
      projection: (vocab: PeriodVocab, amount: string, date: string) => string;
      saving: string;
      createAndFinish: string;
      finishSetup: string;
      finishing: string;
      skip: string;
    };
  };

  dashboard: {
    metaTitle: string;
    greetingMorning: string;
    greetingAfternoon: string;
    greetingEvening: string;
    greeting: (greeting: string, name: string) => string;
    dateRange: (vocab: PeriodVocab, range: string) => string;
    heroFinalAvailable: string;
    heroSafeToSpend: string;
    heroAvailableSummary: (left: string, pendingRecurring: string) => string;
    heroDaysLeft: (n: number) => string;
    /** First cycle, no payday learned yet: just which day of the cycle it is. */
    heroDayN: (n: number) => string;
    /** One "I just got paid" so far (or paydays with no pattern): an estimate, never a date. */
    heroAboutDaysLeft: (n: number) => string;
    /** Paydays learned: an exact countdown to the next one. */
    heroDaysUntilPayday: (n: number, date: string) => string;
    /** The expected payday has come: a question, never closes the cycle by itself. */
    heroDidYouGetPaid: string;
    /** Small optional link next to the learned payday, to Profile's Paydays row. */
    paydayChangeLink: string;
    /** Replaces heroDaysLeft once a monthly cycle has reached or passed its last day. */
    heroPeriodEnded: (vocab: PeriodVocab) => string;
    /**
     * Appended to the pace line for a monthly budgeter paid twice a month,
     * while the second paycheck is still outstanding. A countdown in days,
     * not a date -- a date makes the reader do the subtraction the line
     * exists to save them.
     */
    heroSecondPaycheckIn: (days: number) => string;
    /** Replaces the two hero actions once every expected paycheck is logged. */
    heroBothPaychecksIn: (total: string) => string;
    /** Hero action, two-up state: closes the cycle without logging anything. */
    heroCloseCycle: string;
    /** Hero action, single state: names the period being closed ("Close September"). */
    heroClosePeriod: (periodName: string) => string;
    /** Income stat sub-line for a cycle expecting more than one paycheck. */
    statPaycheckOf: (logged: number, expected: number) => string;
    statPaychecksAllIn: (expected: number) => string;
    /** Income stat sub-line for a cycle expecting exactly one paycheck. */
    statSinglePaycheck: (date: string) => string;
    heroPacePerDay: (perDay: string) => string;
    heroLastDay: (amount: string) => string;
    heroCycleEnded: (vocab: PeriodVocab, date: string) => string;
    closingQuincena: (vocab: PeriodVocab) => string;
    iJustGotPaid: string;
    insightsTitle: string;
    /** Accessible name of the × that hides an insight. */
    dismissInsight: string;
    needsAttention: (n: number) => string;
    review: string;
    finishTransactionsTitle: string;
    finishTransactionsBody: string;
    doneForNow: string;
    /** The same button once every row has what it needs. */
    done: string;
    sentTo: (name: string) => string;
    receivedFrom: (name: string) => string;
    chooseCategoryError: string;
    tellUsWhatItWasForError: string;
    isRecurringExpense: string;
    /** Label above RecurringExpensePicker, shown only once the "This is a recurring expense" checkbox is on -- an existing one can be searched/picked here, or a new one named by typing, instead of the toggle only ever doing an exact name match. */
    whichRecurringExpenseLabel: string;
    whatWasThisForPlaceholder: string;
    chooseRecurringError: string;
    /** Last option in the "Which recurring expense?" native select -- reveals a text field for a new name. */
    otherRecurringOption: string;
    newRecurringPlaceholder: string;
    saving: string;
    save: string;
    netPayLabel: string;
    confirm: string;
    skip: string;
    noIncomeSource: string;
    quincenaNotFound: (vocab: PeriodVocab) => string;
    /** Banner on (and after) the expected payday, learned paydays. */
    paydayExpected: (date: string) => string;
    /** Same, when the payday is only estimated -- no date. */
    paydayExpectedApprox: string;
    statIncome: string;
    statSpent: string;
    statSaved: string;
    statRecurringLeft: string;
    scheduledLabel: string;
    scheduledPaidOfTotal: (paid: number, total: number) => string;
    pendingAmount: (amount: string) => string;
    baseExtra: (base: string, extra: string) => string;
    thisQuincena: (vocab: PeriodVocab) => string;
    percentOfIncome: (percent: number) => string;
    goalsFunded: (n: number) => string;
    scheduledUnpaid: (n: number, total: number) => string;
    topCategoriesTitle: (vocab: PeriodVocab) => string;
    /** TopCategoriesChart's default title on a past/closed cycle's own page (History) -- "this quincena"/"this month" doesn't read correctly there, so this is the period-neutral fallback the component's own doc comment calls for. */
    topCategoriesTitlePlain: string;
    noExpensesYet: (vocab: PeriodVocab) => string;
    top6Badge: string;
    tapToLogFirst: string;
    whereItsGoing: string;
    recent: string;
    seeAll: string;
    closeQuincena: {
      title: (vocab: PeriodVocab) => string;
      body: (vocab: PeriodVocab) => string;
      whenPaid: string;
      yes: string;
      cancel: string;
      /** Shown before confirming when a past pay date moves transactions into the new period: "2 transactions from that day on will move to your new paycheck." */
      movingNote: (vocab: PeriodVocab, n: number) => string;
    };
    /** MONTHLY-budget only: the explicit, manually-triggered rollover -- closes the current cycle and starts the next, but (unlike closeQuincena) never asks for a paycheck amount, since MONTHLY income is logged per-paycheck via logPaycheck instead. Reuses ConfirmJustGotPaidSheet's UI via its copy-override props, and CycleClosedCard unmodified. */
    closeMonth: {
      /** Kicker: the period and how far through it the user is. */
      /** total is null when there's no exact payday: "Aug 1 – · Day 9". */
      kicker: (dateRange: string, day: number, total: number | null) => string;
      /** Title, naming the month being closed. */
      titleNamed: (periodName: string) => string;
      /** Shown when an expected paycheck was never logged. */
      missingPaycheck: string;
      missingPaycheckAction: string;
      rowIncome: string;
      rowSpent: string;
      rowSaved: string;
      rowLeftover: string;
      button: string;
      pending: string;
      title: string;
      body: string;
      whenEnded: string;
      yes: string;
      cancel: string;
    };
    /** MONTHLY-budget only: logs one paycheck into the currently-open cycle additively, without closing it -- the mechanism that lets a twice-monthly/biweekly paycheck accumulate into one MONTHLY budget cycle. Amount and date are collected together in one step (LogPaycheckSheet), unlike closeQuincena's two-step close-then-confirm-amount flow. */
    logPaycheck: {
      /** Kicker above the title -- "Paycheck 2 of 2". */
      kicker: (n: number, total: number) => string;
      /** Helper under a prefilled amount, so the number isn't mistaken for one already committed. */
      prefilledHint: string;
      /** Preview strip: what this paycheck does to the period's income total. */
      preview: (periodName: string, before: string, after: string) => string;
      title: string;
      body: string;
      dateLabel: string;
      pending: string;
      confirm: string;
      cancel: string;
    };
    /** MONTHLY-budget only: the "Edit" pill's alternate target -- a cycle's logged-paychecks list (MonthlyIncomeEntriesSheet), view/edit/delete per entry. QUINCENAL keeps EditPayInfoButton/Sheet unchanged (exactly one entry, no list needed). */
    monthlyIncomeEntries: {
      button: string;
      title: string;
      empty: string;
      edit: string;
      delete: string;
      save: string;
      saving: string;
      close: string;
    };
    editPayInfo: {
      edit: string;
      title: string;
      hintNoMove: (vocab: PeriodVocab) => string;
      hintMayMove: (vocab: PeriodVocab) => string;
      netPayLabel: string;
      payDateLabel: string;
      dateRequired: string;
      invalidDate: string;
      dateNotFuture: string;
      dateRange: (min: string, max: string) => string;
      /** assessPayDateChange's own boundary errors (lib/cycles.ts) -- distinct wording from the client-side `dateRange` above (that one guards the date INPUT's min/max attributes; these guard the actual server-side neighbor-cycle overlap check). */
      payDateAfter: (min: string) => string;
      payDateAfterAndBefore: (min: string, max: string) => string;
      startOfHistory: string;
      moveWarning: (vocab: PeriodVocab, n: number, direction: string, cycleLabel: string) => string;
      into: string;
      outOf: string;
      from: string;
      to: string;
      saving: string;
      continue: string;
      cancel: string;
      save: string;
    };
  };

  transactions: {
    metaTitle: string;
    title: string;
    /** The active cycle's link to its breakdown. A closed cycle's summary uses summary.seeWhereItWent instead. */
    breakdownCta: string;
    count: (n: number) => string;
    noMatch: string;
    noneYet: string;
    /** TransactionList's own default emptyMessage — distinct from `noneYet` (used elsewhere for a plain "no transactions at all" state); this one is specifically the current-quincena empty state. */
    nothingLoggedThisQuincena: (vocab: PeriodVocab) => string;
    /** lib/transaction-grouping.ts's date-group headers -- everything older falls back to a plain formatted date, which stays unlocalized (see lib/format.ts's own comment on that decision). */
    today: string;
    yesterday: string;
    /** TransactionRowContent's sub-line fallback for a row with no linked category ("Needs a category"), distinct from `filters.uncategorized` (a filter-chip label). */
    needsCategory: string;
    /** Trailing text next to TransactionRowContent's lock icon on a closed-cycle row -- lowercase, mid-sentence ("· closed"), not the standalone `history.closed` badge label. */
    closedTag: string;
    filters: {
      all: string;
      searchPlaceholder: string;
      searchAria: string;
      typeAria: string;
      quincenaAria: (vocab: PeriodVocab) => string;
      currentQuincena: (vocab: PeriodVocab) => string;
      categoryAria: string;
      category: string;
      uncategorized: string;
    };
    breakdown: {
      metaTitle: string;
      title: string;
      subtitle: (vocab: PeriodVocab) => string;
      thisQuincena: (vocab: PeriodVocab) => string;
      seeAll: string;
    };
  };

  plan: {
    metaTitle: string;
    title: string;
    recurring: {
      title: string;
      addNew: string;
      empty: string;
      /** Sub-section for items whose charge date falls outside the current cycle -- left out of safe to spend. */
      notChargedHeading: (vocab: PeriodVocab) => string;
      /** Items charged this cycle only -- see summarizeRecurringExpenses's own doc comment. */
      paidOfTotal: (vocab: PeriodVocab, paid: string, total: string) => string;
    };
    goals: {
      title: string;
      empty: string;
    };
  };

  quickAdd: {
    editAria: string;
    logAria: string;
    merchantRequired: string;
    categoryRequired: string;
    dateRequired: string;
    dateNotFuture: string;
    dateWithinQuincena: (vocab: PeriodVocab) => string;
    /** addTransactionAction's own plain-create path -- combines dateWithinQuincena and dateNotFuture into the one message that path actually returns. */
    dateWithinQuincenaNotFuture: (vocab: PeriodVocab) => string;
    logged: (amount: string, label: string) => string;
    undo: string;
    savedError: string;
    deleted: (amount: string, name: string) => string;
    amountLabel: string;
    merchantLabel: string;
    merchantPlaceholder: string;
    categoryLabel: string;
    chooseCategoryOption: string;
    newCategoryOption: string;
    /** CategoryNameInput's own dropdown option, templated with the typed value -- distinct from the plain static `newCategoryOption` (a <select>'s own "+ New category…" entry). */
    createNew: (value: string) => string;
    newCategoryPlaceholder: string;
    paymentMethodLabel: string;
    noPaymentMethod: string;
    dateLabel: string;
    noteLabel: string;
    fewerDetails: string;
    moreDetails: string;
    isRecurringExpense: string;
    /** Label above RecurringExpensePicker, shown only once the "This is a recurring expense" checkbox is on. */
    whichRecurringExpenseLabel: string;
    notePlaceholder: string;
    moveWarning: (vocab: PeriodVocab, rangeText: string) => string;
    moving: string;
    continue: string;
    cancel: string;
    saving: string;
    logging: string;
    saveChanges: string;
    logIt: string;
    deletingTx: string;
    deleteTransaction: string;
    /** app/(app)/_actions/transactions.ts's own server-side error strings -- shared across addTransactionAction/updateTransactionAction/categorizeTransactionAction/describeTransactionAction/deleteTransactionAction/restoreTransactionAction. */
    missingTransaction: string;
    transactionNotFound: string;
    categoryIsRequired: string;
    quincenaClosedCantEdit: (vocab: PeriodVocab) => string;
    recurringLinkRemoved: string;
    /** restoreTransactionAction's own "Cycle not found" -- distinct wording from dashboard.quincenaNotFound, which addTransactionAction's cycle lookup uses instead. */
    restoreCycleNotFound: string;
    /** restoreTransactionAction's malformed-toast-snapshot guard. */
    invalidUndoPayload: string;
  };

  budget: {
    over: (amount: string) => string;
    recordPayment: {
      title: (name: string) => string;
      amountLabel: string;
      paymentMethodLabel: string;
      noPaymentMethod: string;
      savedError: string;
      logging: string;
      record: string;
      cancel: string;
    };
    recurringEdit: {
      titleEdit: string;
      titleNew: string;
      nameLabel: string;
      namePlaceholder: string;
      amountLabel: string;
      categoryLabel: string;
      categoryPlaceholder: string;
      /** "Repeats every cycle" checkbox -- independent of the optional charge date below. */
      repeatsLabel: string;
      /** The optional charge-date picker's label. */
      dueDayLabel: string;
      /** The picker's blank option: no set date. */
      noDueDay: string;
      dueDayOption: (day: number) => string;
      saving: string;
      save: string;
      deleted: string;
      undo: string;
      delete: string;
      cancel: string;
    };
    status: {
      notPaid: string;
      partiallyPaid: string;
      paid: string;
      paidOverTarget: string;
      exceeded: string;
    };
    dueDay: (day: number) => string;
    record: string;
    possibleMatch: (name: string, amount: string) => string;
    confirming: string;
    confirmMatch: string;
    notThisOne: string;
    recordPaymentButton: string;
    /** Internal consistency-error messages surfaced by recurring-actions.ts's server actions -- not heavily user-facing (they indicate a stale/tampered request, not a normal validation failure), but still rendered in-app rather than left in English. */
    errors: {
      missingRecurringExpense: string;
      recurringExpenseNotFound: string;
      invalidUndoPayload: string;
      cycleNotFound: string;
      invalidAmount: string;
      missingTransaction: string;
      transactionNotFound: string;
      categoryMismatch: string;
    };
  };

  goals: {
    addGoal: string;
    addOrUpdate: string;
    logNote: string;
    contribute: string;
    contributingTo: (name: string) => string;
    amountLabel: string;
    logged: (amount: string, name: string) => string;
    undo: string;
    logging: string;
    editTitle: string;
    goalNameLabel: string;
    totalGoalLabel: string;
    perCycleLabel: string;
    optionalPlaceholder: string;
    alreadySavedLabel: string;
    nameRequired: string;
    savedError: string;
    increaseConfirm: (amount: string) => string;
    decreaseConfirm: (amount: string) => string;
    saving: string;
    recordAsTransaction: string;
    recordAsWithdrawal: string;
    justUpdate: string;
    cancel: string;
    save: string;
    goalNamePlaceholder: string;
    perCyclePlaceholder: string;
    alreadySavedQuestion: string;
    alreadySavedPlaceholder: string;
    saveGoal: string;
    savedOf: (saved: string, target: string) => string;
    reached: string;
    onTrack: (vocab: PeriodVocab, amount: string, date: string) => string;
    setContribution: string;
    edit: string;
    removeAria: (name: string) => string;
    removing: string;
    remove: string;
    deleted: string;
    undoRemove: string;
    nameTaken: (name: string) => string;
    concurrentEdit: string;
    percentSaved: (percent: number) => string;
    missingGoal: string;
    notFound: string;
    invalidUndoPayload: string;
  };

  history: {
    metaTitle: string;
    title: string;
    empty: (vocab: PeriodVocab) => string;
    left: (amount: string) => string;
    detailMetaTitle: (vocab: PeriodVocab) => string;
    back: string;
    closed: string;
    active: string;
    recurring: string;
    transactions: string;
    empty2: (vocab: PeriodVocab) => string;
    addToQuincena: (vocab: PeriodVocab) => string;
    viewSummary: string;
    viewBreakdown: string;
    deleteCycle: {
      button: string;
      confirmTitle: string;
      confirmBody: (vocab: PeriodVocab) => string;
      deleting: string;
      yes: string;
      cancel: string;
      notFound: string;
    };
  };

  profile: {
    metaTitle: string;
    title: string;
    memberSince: (date: string) => string;
    gmailError: string;
    gmailRateLimited: string;
    yourData: string;
    /** Section label over the Theme/Language/Pay/Budget card (Profile spec's PREFERENCES group). */
    preferences: string;
    /** Always-on hint under the Pay frequency control -- unlike the Budget frequency hint, which only appears in the monthly-locked state. */
    payFrequencyHint: string;
    /** Shown under Budget frequency when Monthly is the selection, explaining what a monthly cycle means. Distinct from the locked-state hint, which explains why Biweekly is unavailable. */
    budgetFrequencyMonthlyHint: string;
    pastQuincenas: (vocab: PeriodVocab) => string;
    manageCategories: string;
    exportData: string;
    dangerZone: string;
    signOut: string;
    developerTools: string;
    theme: string;
    /** Display labels for the System/Light/Dark picker's three options -- distinct from lib/theme.ts's own THEME_LABEL, which stays English-only since it's also used as a plain internal identifier in a couple of dev/debug spots; this is the one shown to a real user. */
    themeLabels: { system: string; light: string; dark: string };
    language: string;
    /** BudgetFrequencyRow's own row label -- the two option labels themselves are shared via common.budgetFrequency. */
    budgetFrequency: string;
    /** IncomeFrequencyRow's own row label -- the three option labels themselves are shared via common.payFrequency. */
    payFrequency: string;
    /** Paydays row: learned from "I just got paid", with an optional correction. */
    paydays: string;
    paydaysAuto: string;
    /** "10 and 25" / "15 and last day". */
    paydaysPattern: (first: number, second: number | "last") => string;
    paydaysLearnedHint: (pattern: string) => string;
    paydaysLearningHint: string;
    paydaysCorrectedHint: string;
    devReset: {
      confirm: string;
      button: string;
    };
    deleteAccount: {
      button: string;
      hint: string;
      confirmTitle: string;
      confirmBody: string;
      deleting: string;
      yes: string;
      cancel: string;
    };
    eraseCycles: {
      button: string;
      hint: string;
      confirmTitle: string;
      confirmBody: (vocab: PeriodVocab) => string;
      erasing: string;
      yes: string;
      cancel: string;
    };
    gmail: {
      title: string;
      body: string;
      scopeNote: string;
      connect: string;
      connectedAs: (email: string) => string;
      lastSynced: (date: string) => string;
      notSynced: string;
      reconnect: string;
      disconnect: string;
      syncing: string;
      on: string;
      error: string;
      synced: (time: string, email: string) => string;
    };
    categories: {
      metaTitle: string;
      title: string;
      back: string;
      manageIncomeLink: string;
      searchPlaceholder: string;
      searchAria: string;
      yourCategories: string;
      incomeCategories: string;
      addAria: string;
      noCategories: string;
      noMatch: (query: string) => string;
      noActiveCheckUnused: string;
      recurringNoTx: string;
      noTx: string;
      txCount: (n: number, amount: string) => string;
      actionsAria: (name: string) => string;
      actions: { edit: string; mergeInto: string; delete: string; cancel: string };
      duplicates: (n: number) => string;
      review: string;
      categoryNotFound: string;
      missingCategory: string;
      invalidCategoryType: string;
      form: {
        nameRequired: string;
        titleEdit: string;
        titleAdd: string;
        iconAria: string;
        nameLabel: string;
        defaultIconName: string;
        saving: string;
        save: string;
        cancel: string;
        invalidIcon: string;
        nameExists: (name: string) => string;
        nameExistsMergeHint: (name: string) => string;
      };
      deleteConfirm: {
        title: (name: string) => string;
        willBecomeUncategorized: (n: number) => string;
        budgetHistoryDeleted: string;
        cannotBeUndone: string;
        noHistoryNoUndo: string;
        deleting: string;
        delete: string;
        cancel: string;
        hasRecurringHistory: (vocab: PeriodVocab) => string;
      };
      iconPicker: {
        title: string;
        searchPlaceholder: string;
        searchAria: string;
        noMatch: (query: string) => string;
        cancel: string;
      };
      merge: {
        title: (source: string, target: string) => string;
        genericTitle: string;
        sourceLabel: string;
        targetLabel: string;
        chooseOption: string;
        continue: string;
        cancel: string;
        bodyWithTx: (n: number, target: string) => string;
        bodyNoTx: (target: string) => string;
        cannotBeUndone: string;
        merging: string;
        mergeButton: string;
        sameTypeRequired: string;
        pickTarget: string;
        pickDifferentCategories: string;
      };
    };
  };

  /**
   * lib/insights.ts's own rule-generated Insight[] text -- a plain function
   * (no useT() available), so its caller (dashboard/page.tsx) threads a
   * Dictionary["insights"] through as a parameter instead. One templated
   * function per distinct sentence shape a rule can produce; dueSoonCandidate's
   * "due X" fragment is its own set of keys since it's composed into
   * scheduledDueSoon rather than a full sentence on its own.
   */
  insights: {
    /** Heads-up for one recurring charge: "Spotify ($0.99) will be charged in 2 days." daysUntil 0 = today, 1 = tomorrow. */
    chargeComingUp: (name: string, amount: string, daysUntil: number) => string;
    /** Several charges in the window combined: "3 charges coming up in the next 3 days ($42.00 total)." */
    chargesComingUp: (count: number, withinDays: number, total: string) => string;
    /** A charge date passed with nothing showing up: "Spotify ($0.99) was expected on Oct 16 but hasn't shown up yet." */
    chargeMissing: (name: string, amount: string, date: string) => string;
    /** Informational -- Safe to spend already reserves this money. */
    stillToCharge: (count: number, remaining: string) => string;
    duplicateSameDay: (name: string, amount: string, date: string) => string;
    /** The two charges landed on different days -- both dates are always named. */
    duplicateTwoDays: (name: string, amount: string, firstDate: string, secondDate: string) => string;
    categoryAnomaly: (categoryName: string, amount: string) => string;
    categoryDelta: (categoryName: string, amount: string) => string;
    overBudget: (amount: string, days: number) => string;
    /** No payday known yet -- no day count. */
    overBudgetNoDays: (amount: string) => string;
    /** Payday only estimated -- an approximate day count. */
    overBudgetApprox: (amount: string, days: number) => string;
    /** Payday only estimated -- no date. */
    runOutOfCashApprox: (days: number) => string;
    runOutOfCash: (date: string, days: number) => string;
    onTrackPace: string;
    savingsGoalClose: (amount: string, name: string) => string;
    /** "2 transactions need a category". */
    needCategory: (count: number) => string;
    priceChanged: (name: string, from: string, to: string) => string;
    largePurchase: (amount: string, name: string, category: string, usual: string) => string;
    newRecurring: (name: string, amount: string) => string;
    leftover: (amount: string) => string;
    goalMilestone: (percent: number, name: string) => string;
    /** The cycle that just closed ended with money left. */
    closedUnder: (amount: string) => string;
    goalContributionMade: (vocab: PeriodVocab, planned: string, name: string) => string;
    spentLess: (category: string, amount: string) => string;
    aheadOfPace: (amount: string) => string;
    streak: (cycles: number) => string;
    goalContributionBehind: (vocab: PeriodVocab, planned: string, actual: string, name: string, days: number) => string;
    /** Payday not known yet -- no day count. */
    goalContributionBehindNoDays: (vocab: PeriodVocab, planned: string, actual: string, name: string) => string;
  };

  /** Follow-up prompts an insight opens on its destination screen (see lib/insight-prompts.ts). */
  insightPrompts: {
    isDuplicate: string;
    chargedTwiceOn: (date: string) => string;
    chargedOnTwoDates: (first: string, second: string) => string;
    yesRemoveOne: string;
    noBothReal: string;
    decideLater: string;
    whichToRemove: string;
    /** One charge in the pick list; `n` tells two same-day charges apart. */
    chargeOption: (date: string, amount: string, n: 1 | 2 | null) => string;
    deleteThisCharge: string;
    missedTitle: (name: string) => string;
    missedDetail: (amount: string, date: string) => string;
    markAsPaid: string;
    remindTomorrow: string;
    stopTracking: string;
    markedPaid: (name: string) => string;
    stoppedTracking: (name: string) => string;
    priceTitle: (name: string) => string;
    priceDetail: (charged: string, saved: string) => string;
    updateAmount: string;
    keepOldAmount: string;
    amountUpdated: (name: string, amount: string) => string;
    oneTimeTitle: string;
    oneTimeDetail: (name: string, amount: string, date: string) => string;
    oneTime: string;
    normalForMe: string;
    recurringTitle: string;
    recurringDetail: (name: string, amount: string) => string;
    addToRecurring: string;
    notRecurring: string;
    addedToRecurring: (name: string) => string;
    leftoverTitle: string;
    goalLabel: string;
    amountLabel: string;
    moveToGoal: string;
    notNow: string;
    movedToGoal: (amount: string, goal: string) => string;
    categoryUpTitle: (category: string) => string;
    dismissForCycle: string;
    deleteCharge: string;
  };

  summary: {
    /** Link to the closed cycle's breakdown -- shown only on the cycle summary. */
    seeWhereItWent: string;
    /** "You spent $594 and " -- the caller wraps headlineSavedFragment's return in the gold span, see SummaryHeadline.tsx. Split in two (not one opaque sentence) so the gold coloring doesn't have to fight EN/ES word order. */
    headlinePrefix: (vocab: PeriodVocab, spent: string) => string;
    /** "saved $297." -- see headlinePrefix. */
    headlineSavedFragment: (saved: string) => string;
    subcopyDelta: (vocab: PeriodVocab, amount: string, isLighter: boolean) => string;
    subcopyLightestSince: (vocab: PeriodVocab, label: "lightest" | "heaviest", month: string) => string;
    statIncome: string;
    statSpent: string;
    sparklineLabel: (vocab: PeriodVocab, n: number) => string;
    goalsEyebrow: string;
    goalCompleted: (name: string) => string;
    /** The completed-goal block's second line: "+$147.22 · $1,000.00 reached". */
    goalCompletedDetail: (amount: string, target: string) => string;
    /**
     * The detail line UNDER an in-progress goal's name -- the name is its
     * own line (see screens/18), so it isn't templated in here. Keeping
     * them separate stops the row from wrapping mid-separator and leaving
     * a dangling "·" at the end of a line.
     */
    goalInProgress: (amount: string, pct: number, target: string) => string;
    /** The Recurring card's section header -- its content is now RecurringFulfillmentCard, shared with Breakdown's chapter 02 (see recurringFulfillment above). */
    scheduledEyebrow: string;
    uncategorizedWarning: (count: number, amount: string) => string;
    fixAction: string;
    ctaStart: (vocab: PeriodVocab) => string;
    /** Preferred over ctaStart whenever the next period's dates are known -- "Start Sep 1 - Sep 15". */
    ctaStartRange: (dateRange: string) => string;
  };

  breakdown: {
    closedEyebrow: (dateRange: string) => string;
    headingLive: (vocab: PeriodVocab, periodName: string) => string;
    headingClosed: string;
    sublineDay: (day: number, total: number) => string;
    /** LIVE subline, with the period's own dates: "Oct 1 - Oct 15 · Day 12 of 15". */
    sublineRangeDay: (dateRange: string, day: number, total: number | null) => string;
    /** LIVE top headline: "You've spent $594 of $891." -- the spent figure is emphasised by the caller. */
    liveHeadlinePrefix: string;
    liveHeadlineOf: string;
    bannerLive: (vocab: PeriodVocab, day: number, total: number | null, spent: string, projected: string) => string;
    bannerClosed: (spent: string, avg: string) => string;

    /** Chapter 01 -- Cash flow. LIVE/CLOSED read differently ("...went" vs "...has gone so far"), per the design spec's screen 2 vs screen 3 copy. */
    chapter1Title: string;
    chapter1Takeaway: (state: "LIVE" | "CLOSED") => string;
    cashFlowIncomeLine: (amount: string, dateRange: string) => string;
    /** Cash-flow legend label for the fixed (recurring-linked) segment -- also reused as the Recurring chapter/section's swatch label, so the two can't drift apart. */
    fixedLabel: string;
    /** Cash-flow legend label for the discretionary segment. */
    discretionaryLabel: string;
    /** Cash-flow legend label for the goals segment -- never used for unallocated money, see leftoverLabel. */
    savedLabel: string;
    /** Subline under the tappable Saved row naming which goals this period's contributions went to. */
    savedGoalsList: (names: string, live: boolean) => string;
    /** Cash-flow legend label for the truly-unallocated remainder (income - fixed - everythingElse - saved, clamped >= 0). */
    leftoverLabel: string;

    /** Chapter 02 -- Recurring (see recurringFulfillment below). */
    chapter2Title: string;
    chapter2Takeaway: (vocab: PeriodVocab, state: "LIVE" | "CLOSED") => string;

    /** Chapter 03 -- By category. CLOSED reads the literal date range; LIVE reads "This {period}" instead (vocab.thisPeriod). */
    chapter3Title: string;
    chapter3Takeaway: (vocab: PeriodVocab, dateRange: string, state: "LIVE" | "CLOSED") => string;
    /** A category row's "Usual: $X" line -- mean of the last 6 closed periods. */
    categoryUsual: (amount: string) => string;
    /** Shown instead of categoryUsual when a category has no prior-period history. */
    categoryNew: string;
    /** The donut's resting centre: an uppercase kicker over the period's spend total. */
    donutCenterLabel: string;
    /** Under that total -- "7 categories", or "so far · 6 categories" mid-cycle. */
    donutCategoryCount: (count: number, state: "LIVE" | "CLOSED") => string;
    /**
     * The donut's centre once a slice is selected: always the slice's
     * share of the period, then how it compares with that category's
     * usual. Four mutually exclusive endings, so each is its own key
     * rather than one template with a sign -- ES needs different
     * agreement for "over"/"under" than a shared suffix would allow.
     */
    donutShareOverUsual: (share: string, amount: string) => string;
    donutShareUnderUsual: (share: string, amount: string) => string;
    donutShareSameAsUsual: (share: string) => string;
    /** No prior-period baseline for this category -- share only, no comparison. */
    donutShareNew: (share: string) => string;

    /** Chapter 04 -- When you spend (the heatmap; moved here from slot 01). */
    chapter4Title: string;
    /**
     * Chapter 04's takeaway. Branches on whether the weekend actually
     * carries the period -- the spec's own line ("Weekends carry it") is
     * only true above a majority share, and asserting it at 12% would be
     * a confident falsehood. `share` is already a rounded percentage.
     */
    chapter4Takeaway: (vocab: PeriodVocab, share: number, carries: boolean) => string;
    /** Shown instead when the period has no spend to apportion. */
    chapter4TakeawayEmpty: string;
    /** Day panel header -- "AUG 31 · LAST DAY · $18.40" (CLOSED, when the selected day happens to be the period's actual last day) or "TODAY · AUG 27 · $24.00" (LIVE, when it's today). Neither qualifier applies to some other day the user tapped -- see dayPanelHeaderPlain. */
    dayPanelHeaderToday: (date: string, total: string) => string;
    dayPanelHeaderLastDay: (date: string, total: string) => string;
    /** Same header, no qualifier -- any day that's neither today nor the period's last day. */
    dayPanelHeaderPlain: (date: string, total: string) => string;
    viewTransactions: string;
    /** The category preview's caps header: "TOP IN FOOD". */
    categoryPreviewHeading: (name: string) => string;
    heatmapLess: string;
    heatmapMore: string;
    /** Chapter 03: shown under the donut when the selected category has no transactions to preview. */
    categoryNoTransactions: string;

    /** Chapter 05 -- Biggest transactions (new). */
    chapter5Title: string;
    chapter5Takeaway: (state: "LIVE" | "CLOSED") => string;

    noSpending: string;
    /** Chapter 04's inline tag on a row linked to a recurring expense. */
    recurringTag: string;
    backToSummary: string;
  };

  /** Shared by Summary's Recurring section and Breakdown's chapter 02 -- see lib/recurring-fulfillment.ts's own doc comment for why this is one function/copy source instead of two. */
  recurringFulfillment: {
    /** The row label before the "N of M charged" status. */
    label: string;
    chargedOnTime: (chargedCount: number, total: number) => string;
    allChargedOnTime: string;
    missing: (name: string) => string;
    upcoming: (name: string, date: string) => string;
  };

  validations: {
    invalidAmount: string;
    amountNotPositive: string;
    amountNegative: string;
    giveItAName: string;
    amountTooLarge: string;
    dueDayRequiredForMonthly: string;
  };
};
