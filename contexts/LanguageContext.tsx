import React, {
    createContext,
    useContext,
    useState,
    useEffect,
    useCallback,
    useMemo,
    ReactNode,
} from 'react';
import { translate, Language } from '../i18n';
import {
    DEFAULT_LANGUAGE,
    LANGUAGE_STORAGE_KEY,
    loadStoredLanguage,
    saveStoredLanguage,
} from '../utils/languagePreference';

interface LanguageContextType {
    language: Language;
    setLanguage: (lang: Language) => Promise<void>;
    t: (key: string, params?: Record<string, string | number>) => string;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

interface LanguageProviderProps {
    children: ReactNode;
}

export function LanguageProvider({ children }: LanguageProviderProps) {
    // First launch (no stored choice) defaults to Bengali, not English.
    const [language, setLanguageState] = useState<Language>(DEFAULT_LANGUAGE);
    const [isLoaded, setIsLoaded] = useState(false);

    // Load saved language on mount
    useEffect(() => {
        const loadLanguage = async () => {
            try {
                // Stored choice wins; legacy key is migrated; otherwise 'bn'.
                setLanguageState(await loadStoredLanguage());
            } finally {
                setIsLoaded(true);
            }
        };
        loadLanguage();
    }, []);

    const setLanguage = useCallback(async (lang: Language) => {
        setLanguageState(lang);
        await saveStoredLanguage(lang);
    }, []);

    const t = useCallback(
        (key: string, params?: Record<string, string | number>) => {
            return translate(language, key, params);
        },
        [language]
    );

    const value = useMemo(() => ({ language, setLanguage, t }), [language, setLanguage, t]);

    // Don't render until language preference is loaded
    if (!isLoaded) {
        return null;
    }

    return (
        <LanguageContext.Provider value={value}>
            {children}
        </LanguageContext.Provider>
    );
}

export function useLanguage(): LanguageContextType {
    const context = useContext(LanguageContext);
    if (context === undefined) {
        throw new Error('useLanguage must be used within a LanguageProvider');
    }
    return context;
}

export { LANGUAGE_STORAGE_KEY };
