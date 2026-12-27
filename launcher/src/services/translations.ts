import type { Language } from "./communityPreferences";

// Core launcher and settings labels. Untranslated labels retain their English text.
const hindi: Record<string, string> = {
  Home: "होम", Apps: "ऐप्स", Search: "खोजें", Settings: "सेटिंग्स", Watchlist: "वॉचलिस्ट",
  Display: "डिस्प्ले", Audio: "ऑडियो", Screensaver: "स्क्रीनसेवर", Network: "नेटवर्क",
  "Remote & Accessories": "रिमोट और सहायक उपकरण", Applications: "एप्लिकेशन",
  Streaming: "स्ट्रीमिंग", Connectivity: "कनेक्टिविटी", "Smart Home": "स्मार्ट होम",
  Performance: "प्रदर्शन", System: "सिस्टम", "Software Updates": "सॉफ़्टवेयर अपडेट",
  Diagnostics: "निदान", "Good morning": "सुप्रभात", "Good afternoon": "शुभ दोपहर",
  "Good evening": "शुभ संध्या", Open: "खोलें", "Add to favorites": "पसंदीदा में जोड़ें",
  Favorited: "पसंदीदा", "Your apps": "आपके ऐप्स", Controls: "नियंत्रण",
  "TV sleep timer": "टीवी स्लीप टाइमर", "Home clock format": "होम घड़ी का प्रारूप",
  "12 hour": "12 घंटे", "24 hour": "24 घंटे", "Reduce motion": "एनीमेशन कम करें",
  "Color palette": "रंग योजना", Classic: "क्लासिक", AMOLED: "AMOLED", Ocean: "समुद्र", Sunset: "सूर्यास्त",
  "Text size": "टेक्स्ट का आकार", Normal: "सामान्य", Large: "बड़ा", "High contrast": "उच्च कंट्रास्ट",
  Language: "भाषा", "Home weather": "होम का मौसम", "Show weather": "मौसम दिखाएँ",
  "Weather units": "मौसम की इकाई", Automatic: "स्वचालित", "Up next": "अगला", Watched: "देखा गया",
  All: "सभी", Add: "जोड़ें", Title: "शीर्षक", Provider: "प्रदाता", Notes: "नोट्स",
  "Mark watched": "देखा गया चिह्नित करें", "Mark unwatched": "फिर से देखने के लिए रखें",
  Remove: "हटाएँ", "No saved titles": "कोई सहेजा गया शीर्षक नहीं",
  "Search installed apps...": "इंस्टॉल किए गए ऐप्स खोजें...",
  "Press OK to type": "लिखने के लिए OK दबाएँ"
};

export function translate(language: Language, label: string): string {
  return language === "hi" ? hindi[label] || label : label;
}
