import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import english from './english.json';

const LanguageContext = createContext(null);
const preference = 'mathsoul:language';
const feedbackPatterns = [
  [/^请先填写(.+)。$/, '请先填写{field}。', ['field']],
  [/^请先在组队偏好中填写(.+)。$/, '请先在组队偏好中填写{field}。', ['field']],
  [/^请填写(.+)。$/, '请填写{field}。', ['field']],
  [/^请选择有效的(.+)。$/, '请选择有效的{field}。', ['field']],
  [/^(.+)最多 (\d+) 字。$/, '{field}最多 {max} 字。', ['field', 'max']],
];

function readLanguage() {
  try {
    return localStorage.getItem(preference) === 'en' ? 'en' : 'zh-CN';
  } catch {
    return 'zh-CN';
  }
}

export function LanguageProvider({ children }) {
  const [language, setLanguage] = useState(readLanguage);
  useEffect(() => {
    document.documentElement.lang = language;
    try {
      localStorage.setItem(preference, language);
    } catch {}
  }, [language]);

  const locale = useMemo(() => {
    const lookup = (source) => language === 'en' && Object.hasOwn(english, source) ? english[source] : source;
    const t = (source, values) => {
      const translated = lookup(source);
      return values ? translated.replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match) : translated;
    };
    const feedback = (source) => {
      if (language !== 'en' || Object.hasOwn(english, source)) return t(source);
      for (const [pattern, key, params] of feedbackPatterns) {
        const match = pattern.exec(source);
        if (match) return t(key, Object.fromEntries(params.map((name, index) => [name, t(match[index + 1])])));
      }
      return source;
    };
    return {
      language, t, feedback,
      toggleLanguage: () => setLanguage((current) => current === 'en' ? 'zh-CN' : 'en'),
    };
  }, [language]);

  return <LanguageContext.Provider value={locale}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  return useContext(LanguageContext);
}
