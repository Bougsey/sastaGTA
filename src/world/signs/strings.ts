/**
 * Shop and street sign strings (data only, see docs/research/india-cities.md §5). Fix spelling
 * here; no code change needed. Have native speakers proof-read before release.
 * Shop names are fictional (common devotional / first names), no real brands.
 */
import type { SignLanguage } from '../theme';

export interface SignString {
  text: string;
  /** English line printed under it (transliteration or meaning) */
  en: string;
}

export const SIGN_STRINGS: Record<Exclude<SignLanguage, 'en'>, SignString[]> = {
  // Marathi (and strings shared by Marathi and Hindi)
  mr: [
    { text: 'चहा', en: 'CHAHA' },
    { text: 'दवाखाना', en: 'DAVAKHANA' },
    { text: 'रुग्णालय', en: 'HOSPITAL' },
    { text: 'किराणा दुकान', en: 'KIRANA STORES' },
    { text: 'वडा पाव', en: 'VADA PAV' },
    { text: 'पाणीपुरी', en: 'PANIPURI' },
    { text: 'हॉटेल', en: 'HOTEL' },
    { text: 'मिठाई', en: 'SWEETS' },
    { text: 'औषधालय', en: 'MEDICAL' },
    { text: 'केशकर्तनालय', en: 'HAIR SALOON' },
    { text: 'बँक', en: 'BANK' },
    { text: 'शाळा', en: 'SCHOOL' },
    { text: 'स्वागत आहे', en: 'WELCOME' },
    { text: 'बस थांबा', en: 'BUS STOP' },
    { text: 'हळू चला', en: 'GO SLOW' },
    { text: 'श्री गणेश किराणा', en: 'SHRI GANESH KIRANA' },
  ],
  hi: [
    { text: 'चाय', en: 'CHAI' },
    { text: 'मिठाई', en: 'LAXMI SWEETS' },
    { text: 'दवाखाना', en: 'CLINIC' },
    { text: 'धीरे चलें', en: 'DRIVE SLOWLY' },
    { text: 'सावधान', en: 'CAUTION' },
    { text: 'प्रवेश', en: 'ENTRY' },
    { text: 'पेट्रोल पंप', en: 'PETROL PUMP' },
    { text: 'सागर होटल', en: 'SAGAR HOTEL' },
    { text: 'हनुमान साइकिल मार्ट', en: 'HANUMAN CYCLE MART' },
    { text: 'वडा पाव', en: 'VADA PAV' },
  ],
  kn: [
    { text: 'ಹೋಟೆಲ್', en: 'HOTEL' },
    { text: 'ದರ್ಶಿನಿ', en: 'DARSHINI' },
    { text: 'ಫಿಲ್ಟರ್ ಕಾಫಿ', en: 'FILTER COFFEE' },
    { text: 'ತಿಂಡಿ', en: 'TIFFIN' },
    { text: 'ಊಟ ಸಿದ್ಧ', en: 'MEALS READY' },
    { text: 'ದೋಸೆ', en: 'DOSA' },
    { text: 'ಇಡ್ಲಿ', en: 'IDLI' },
    { text: 'ಬೇಕರಿ', en: 'NAMMA BAKERY' },
    { text: 'ದಿನಸಿ ಅಂಗಡಿ', en: 'PROVISION STORE' },
    { text: 'ತರಕಾರಿ', en: 'VEGETABLES' },
    { text: 'ಹಣ್ಣು', en: 'FRUITS' },
    { text: 'ಹೂವಿನ ಅಂಗಡಿ', en: 'FLOWER SHOP' },
    { text: 'ಔಷಧಿ ಅಂಗಡಿ', en: 'MEDICALS' },
    { text: 'ಆಸ್ಪತ್ರೆ', en: 'HOSPITAL' },
    { text: 'ಸ್ವಾಗತ', en: 'WELCOME' },
    { text: 'ಎಚ್ಚರಿಕೆ', en: 'CAUTION' },
    { text: 'ನಿಧಾನವಾಗಿ ಚಲಿಸಿ', en: 'DRIVE SLOWLY' },
    { text: 'ಅನ್ನಪೂರ್ಣ ದರ್ಶಿನಿ', en: 'ANNAPOORNA DARSHINI' },
  ],
};

/** English-only boards (also used in the US-like city's style mix) */
export const ENGLISH_SIGNS: string[] = ['MOBILE RECHARGE', 'GENERAL STORES', 'XEROX & PRINTS', 'TAILORS', 'HORN OK PLEASE', 'JUICE CENTRE', 'PAAN SHOP', 'TOURS & TRAVELS'];

/** Unicode block of each script */
export const SCRIPT_RANGE: Record<Exclude<SignLanguage, 'en'>, [number, number]> = {
  mr: [0x0900, 0x097f],
  hi: [0x0900, 0x097f],
  kn: [0x0c80, 0x0cff],
};

export const FONT_FOR: Record<Exclude<SignLanguage, 'en'>, string> = {
  mr: 'SastaDeva',
  hi: 'SastaDeva',
  kn: 'SastaKannada',
};
