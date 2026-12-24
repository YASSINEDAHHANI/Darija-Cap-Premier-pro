import type { ThemeId, UiLanguage } from "../types/darijacap";

export interface TranslationDict {
  brand: string;
  tabs: {
    setup: string;
    studio: string;
    captions: string;
    stylesPalette: string;
  };
  header: {
    refreshSeq: string;
    settings: string;
  };
  setup: {
    clipAudio: string;
    noSequence: string;
    inOut: string;
    fullSequence: string;
    audioTrack: string;
    allAudio: string;
    languagePacing: string;
    pacingLabel: string;
    pacingReels: string;
    pacingReelsRange: string;
    pacingLongform: string;
    pacingLongformRange: string;
    pacingCustom: string;
    pacingCustomRange: string;
    customMaxWordsLabel: string;
    wordsUnit: string;
    lines: string;
    oneLine: string;
    twoLines: string;
    autoHeroFx: string;
    continuousCaptions: string;
    heroDensity: string;
    densityLow: string;
    densityMed: string;
    densityHigh: string;
    brandKeywords: string;
    exactSpelling: string;
    addWordPlaceholder: string;
    removeKeyword: string;
    generateCaptions: string;
    readyOffline: string;
  };
  languages: Record<
    | "darija"
    | "auto"
    | "ar"
    | "fr"
    | "en"
    | "es"
    | "it"
    | "de"
    | "pt"
    | "nl"
    | "tr",
    string
  >;
  studio: {
    captions: string;
    allFilter: string;
    heroOnlyFilter: string;
    noCaptionsMatch: string;
    clickWordHint: string;
    baseMotion: string;
    singlePreset: string;
    heroFxPool: string;
    retag: string;
    palettePosition: string;
    clickSwatchHint: string;
    textColor: string;
    highlightColor: string;
    heroColor: string;
    singleColor: string;
    deepGrad: string;
    lightGrad: string;
    position: string;
    scale: string;
    layout: string;
    stacked: string;
    alternating: string;
    stackGap: string;
    typography: string;
    baseFont: string;
    heroFont: string;
    mogrtDefault: string;
    sameAsBase: string;
    searchFonts: string;
    noFontsMatch: string;
    fontsFound: string;
    fontLoading: string;
    fontRescan: string;
    fontArabic: string;
    fontAuto: string;
    fontAutoHint: string;
    fontExact: string;
    fontMissing: string;
    fontNoArabic: string;
    srt: string;
    applyModeMogrts: string;
    applyModeSubtitles: string;
    applyToTimeline: string;
    applying: string;
    applyingMogrts: string;
    save: string;
    none: string;
    heroLabel: string;
    splitHere: string;
    mergePrev: string;
    rebalancedNotice: string;
  };
  settings: {
    title: string;
    offlineTitle: string;
    offlineDesc: string;
    interfaceLanguage: string;
    theme: string;
    themes: Record<ThemeId, string>;
  };
}

export const TRANSLATIONS: Record<UiLanguage, TranslationDict> = {
  en: {
    brand: "DarijaCap",
    tabs: {
      setup: "Setup",
      studio: "Studio",
      captions: "Captions",
      stylesPalette: "Styles & Palette",
    },
    header: {
      refreshSeq: "Refresh active Premiere sequence",
      settings: "Settings",
    },
    setup: {
      clipAudio: "Clip & Audio",
      noSequence: "No sequence",
      inOut: "In / Out",
      fullSequence: "Full Sequence",
      audioTrack: "Audio Track",
      allAudio: "All Audio",
      languagePacing: "Language & Pacing",
      pacingLabel: "Caption Pacing",
      pacingReels: "Reels",
      pacingReelsRange: "1–3w",
      pacingLongform: "Long-Form",
      pacingLongformRange: "4–8w",
      pacingCustom: "Custom",
      pacingCustomRange: "1–10w",
      customMaxWordsLabel: "Max words per caption",
      wordsUnit: "words",
      lines: "Lines",
      oneLine: "1 Line",
      twoLines: "2 Lines",
      autoHeroFx: "Auto Hero FX",
      continuousCaptions: "Continuous Captions",
      heroDensity: "Hero Density",
      densityLow: "Low",
      densityMed: "Med",
      densityHigh: "High",
      brandKeywords: "Brand & Keywords",
      exactSpelling: "Exact spelling lock",
      addWordPlaceholder: "+ Add word",
      removeKeyword: "Remove",
      generateCaptions: "Generate Captions",
      readyOffline: "Ready · Offline Mode",
    },
    languages: {
      darija: "Moroccan Darija",
      auto: "Auto-Detect",
      ar: "Arabic (Standard)",
      fr: "French",
      en: "English",
      es: "Spanish",
      it: "Italian",
      de: "German",
      pt: "Portuguese",
      nl: "Dutch",
      tr: "Turkish",
    },
    studio: {
      captions: "Captions",
      allFilter: "All",
      heroOnlyFilter: "Hero Only",
      noCaptionsMatch: "No captions match this filter yet.",
      clickWordHint: "Click to edit word or Hero style",
      baseMotion: "Base Motion",
      singlePreset: "Single preset",
      heroFxPool: "Hero FX Pool",
      retag: "Re-tag",
      palettePosition: "Palette & Position",
      clickSwatchHint: "Click swatch to edit",
      textColor: "Text Color",
      highlightColor: "Highlight Color",
      heroColor: "Hero Color",
      singleColor: "Single",
      deepGrad: "Deep Grad",
      lightGrad: "Light Grad",
      position: "Position",
      scale: "Scale",
      layout: "Layout",
      stacked: "Stacked",
      alternating: "Alternating",
      stackGap: "Stack Gap",
      typography: "Fonts",
      baseFont: "Base Font",
      heroFont: "Hero Font",
      mogrtDefault: "Effect's own font",
      sameAsBase: "Same as Base",
      searchFonts: "Search fonts...",
      noFontsMatch: "No matching fonts found.",
      fontsFound: "fonts available",
      fontLoading: "Reading fonts...",
      fontRescan: "Look for newly added fonts",
      fontArabic: "Arabic",
      fontAuto: "Automatic",
      fontAutoHint: "Best bold Arabic + Latin font on this PC",
      fontExact: "Use exact PostScript name:",
      fontMissing: "is not installed. Using",
      fontNoArabic: "has no Arabic letters. Arabic words use",
      srt: "SRT",
      applyModeMogrts: "MOGRTs",
      applyModeSubtitles: "Subtitles",
      applyToTimeline: "Apply to Timeline",
      applying: "Applying...",
      applyingMogrts: "Applying MOGRTs...",
      save: "Save",
      none: "None",
      heroLabel: "Hero:",
      splitHere: "Split caption here",
      mergePrev: "Merge with previous",
      rebalancedNotice: "Updated Hero FX placement across captions.",
    },
    settings: {
      title: "Settings",
      offlineTitle: "Offline Mode",
      offlineDesc: "Runs 100% locally on your computer. No internet required.",
      interfaceLanguage: "Interface Language",
      theme: "Theme",
      themes: {
        "obsidian-blue": "Obsidian Blue",
        "ember-dark": "Ember Dark",
        "graphite-mono": "Graphite Mono",
        "studio-light": "Studio Light",
      },
    },
  },
  fr: {
    brand: "DarijaCap",
    tabs: {
      setup: "Réglages",
      studio: "Studio",
      captions: "Sous-titres",
      stylesPalette: "Styles & Palette",
    },
    header: {
      refreshSeq: "Actualiser la séquence Premiere",
      settings: "Paramètres",
    },
    setup: {
      clipAudio: "Clip & Audio",
      noSequence: "Aucune séquence",
      inOut: "Entrée / Sortie",
      fullSequence: "Toute la séquence",
      audioTrack: "Piste audio",
      allAudio: "Tout l'audio",
      languagePacing: "Langue & Rythme",
      pacingLabel: "Rythme",
      pacingReels: "Reels",
      pacingReelsRange: "1–3m",
      pacingLongform: "Long",
      pacingLongformRange: "4–8m",
      pacingCustom: "Perso",
      pacingCustomRange: "1–10m",
      customMaxWordsLabel: "Mots max par ligne",
      wordsUnit: "mots",
      lines: "Lignes",
      oneLine: "1 ligne",
      twoLines: "2 lignes",
      autoHeroFx: "Auto Hero FX",
      continuousCaptions: "Sous-titres continus",
      heroDensity: "Densité Hero",
      densityLow: "Faible",
      densityMed: "Moy.",
      densityHigh: "Élevée",
      brandKeywords: "Marques & Mots-clés",
      exactSpelling: "Orthographe exacte",
      addWordPlaceholder: "+ Ajouter un mot",
      removeKeyword: "Supprimer",
      generateCaptions: "Générer les sous-titres",
      readyOffline: "Prêt · Mode Hors-ligne",
    },
    languages: {
      darija: "Darija Marocaine",
      auto: "Détection auto",
      ar: "Arabe (Standard)",
      fr: "Français",
      en: "Anglais",
      es: "Espagnol",
      it: "Italien",
      de: "Allemand",
      pt: "Portugais",
      nl: "Néerlandais",
      tr: "Turc",
    },
    studio: {
      captions: "Sous-titres",
      allFilter: "Tous",
      heroOnlyFilter: "Hero seul",
      noCaptionsMatch: "Aucun sous-titre ne correspond à ce filtre.",
      clickWordHint: "Cliquer pour modifier le mot ou le style Hero",
      baseMotion: "Animation de base",
      singlePreset: "Préréglage unique",
      heroFxPool: "Pool Hero FX",
      retag: "Ré-appliquer",
      palettePosition: "Palette & Position",
      clickSwatchHint: "Cliquer pour ajuster",
      textColor: "Couleur texte",
      highlightColor: "Surbrillance",
      heroColor: "Couleur Hero",
      singleColor: "Uni",
      deepGrad: "Dégradé sombre",
      lightGrad: "Dégradé clair",
      position: "Position",
      scale: "Échelle",
      layout: "Disposition",
      stacked: "Empilé",
      alternating: "Alterné",
      stackGap: "Écart empilé",
      typography: "Polices",
      baseFont: "Police Base",
      heroFont: "Police Hero",
      mogrtDefault: "Police de l'effet",
      sameAsBase: "Identique Base",
      searchFonts: "Rechercher police...",
      noFontsMatch: "Aucune police trouvée.",
      fontsFound: "polices disponibles",
      fontLoading: "Lecture des polices...",
      fontRescan: "Chercher les polices ajoutées",
      fontArabic: "Arabe",
      fontAuto: "Automatique",
      fontAutoHint: "Meilleure police grasse arabe + latin du PC",
      fontExact: "Utiliser le nom PostScript exact :",
      fontMissing: "n'est pas installée. Remplacée par",
      fontNoArabic: "n'a pas de lettres arabes. Mots arabes en",
      srt: "SRT",
      applyModeMogrts: "MOGRTs",
      applyModeSubtitles: "Sous-titres",
      applyToTimeline: "Appliquer à la timeline",
      applying: "Application...",
      applyingMogrts: "Application MOGRTs...",
      save: "Valider",
      none: "Aucun",
      heroLabel: "Hero :",
      splitHere: "Couper ici",
      mergePrev: "Fusionner avec précédent",
      rebalancedNotice: "Effets Hero rééquilibrés sur les sous-titres.",
    },
    settings: {
      title: "Paramètres",
      offlineTitle: "Offline Mode",
      offlineDesc:
        "Fonctionne 100 % localement sur votre ordinateur. Sans internet.",
      interfaceLanguage: "Langue de l'interface",
      theme: "Thème",
      themes: {
        "obsidian-blue": "Obsidian Blue",
        "ember-dark": "Ember Dark",
        "graphite-mono": "Graphite Mono",
        "studio-light": "Studio Light",
      },
    },
  },
  ar: {
    brand: "DarijaCap",
    tabs: {
      setup: "الإعداد",
      studio: "الاستوديو",
      captions: "الترجمة",
      stylesPalette: "الستايل والألوان",
    },
    header: {
      refreshSeq: "تحديث السيكونس النشطة",
      settings: "الإعدادات",
    },
    setup: {
      clipAudio: "المقطع والصوت",
      noSequence: "لا توجد سيكونس",
      inOut: "نقطة الدخول / الخروج",
      fullSequence: "السيكونس كاملة",
      audioTrack: "مسار الصوت",
      allAudio: "كل الصوت",
      languagePacing: "اللغة والإيقاع",
      pacingLabel: "إيقاع الكلمات",
      pacingReels: "ريلز",
      pacingReelsRange: "1–3 ك",
      pacingLongform: "طويل",
      pacingLongformRange: "4–8 ك",
      pacingCustom: "مخصص",
      pacingCustomRange: "1–10 ك",
      customMaxWordsLabel: "الحد الأقصى للكلمات",
      wordsUnit: "كلمات",
      lines: "الأسطر",
      oneLine: "سطر واحد",
      twoLines: "سطران",
      autoHeroFx: "تأثير Hero تلقائي",
      continuousCaptions: "ترجمة متصلة",
      heroDensity: "كثافة Hero",
      densityLow: "خفيفة",
      densityMed: "متوسطة",
      densityHigh: "عالية",
      brandKeywords: "الأسماء والكلمات المفتاحية",
      exactSpelling: "تثبيت الإملاء",
      addWordPlaceholder: "+ أضف كلمة",
      removeKeyword: "حذف",
      generateCaptions: "توليد الترجمة",
      readyOffline: "جاهز · الوضع المحلي",
    },
    languages: {
      darija: "الدارجة المغربية",
      auto: "كشف تلقائي",
      ar: "العربية الفصحى",
      fr: "الفرنسية",
      en: "الإنجليزية",
      es: "الإسبانية",
      it: "الإيطالية",
      de: "الألمانية",
      pt: "البرتغالية",
      nl: "الهولندية",
      tr: "التركية",
    },
    studio: {
      captions: "الترجمة",
      allFilter: "الكل",
      heroOnlyFilter: "Hero فقط",
      noCaptionsMatch: "لا توجد ترجمات مطابقة لهذا الفلتر.",
      clickWordHint: "انقر لتعديل الكلمة أو ستايل Hero",
      baseMotion: "الحركة الأساسية",
      singlePreset: "نمط واحد",
      heroFxPool: "مجموعة Hero FX",
      retag: "إعادة توزيع",
      palettePosition: "الألوان والموضع",
      clickSwatchHint: "انقر لتعديل اللون",
      textColor: "لون النص",
      highlightColor: "لون التمييز",
      heroColor: "لون Hero",
      singleColor: "لون واحد",
      deepGrad: "تدرج داكن",
      lightGrad: "تدرج فاتح",
      position: "الموضع",
      scale: "الحجم",
      layout: "التخطيط",
      stacked: "متراكب",
      alternating: "متناوب",
      stackGap: "تباعد السطرين",
      typography: "الخطوط",
      baseFont: "خط الأساس",
      heroFont: "خط Hero",
      mogrtDefault: "خط التأثير نفسه",
      sameAsBase: "نفس خط الأساس",
      searchFonts: "ابحث عن خط...",
      noFontsMatch: "لا توجد خطوط مطابقة.",
      fontsFound: "خط متوفر",
      fontLoading: "جاري قراءة الخطوط...",
      fontRescan: "البحث عن خطوط جديدة",
      fontArabic: "عربي",
      fontAuto: "تلقائي",
      fontAutoHint: "أفضل خط عريض عربي ولاتيني على الجهاز",
      fontExact: "استعمل اسم PostScript بالضبط:",
      fontMissing: "غير مثبت. البديل:",
      fontNoArabic: "بدون حروف عربية. الكلمات العربية بخط",
      srt: "SRT",
      applyModeMogrts: "MOGRTs",
      applyModeSubtitles: "الترجمة SRT",
      applyToTimeline: "تطبيق على التايملاين",
      applying: "جاري التطبيق...",
      applyingMogrts: "جاري تطبيق MOGRTs...",
      save: "حفظ",
      none: "بدون",
      heroLabel: "Hero:",
      splitHere: "فصل السطر هنا",
      mergePrev: "دمج مع السابق",
      rebalancedNotice: "تمت إعادة توزيع تأثيرات Hero على الترجمات.",
    },
    settings: {
      title: "الإعدادات",
      offlineTitle: "Offline Mode",
      offlineDesc: "يعمل محلياً 100% على جهازك بدون الحاجة للإنترنت.",
      interfaceLanguage: "لغة الواجهة",
      theme: "المظهر",
      themes: {
        "obsidian-blue": "Obsidian Blue",
        "ember-dark": "Ember Dark",
        "graphite-mono": "Graphite Mono",
        "studio-light": "Studio Light",
      },
    },
  },
};
