export declare const src: string
export declare const finished: string[]
export declare const except: string[]
export declare const finishedFiles: () => string[]
export declare const sentencesIn: (file: string) => { key: string; line: number }[]
export declare const looseTexts: (file: string) => string[]
export declare const importsOf: (file: string) => string[]
export declare const LANGUAGES: ('uk' | 'pl' | 'de')[]
export declare const wordFiles: (code: string) => string[]
export declare const wordsOf: (code: string) => Record<string, string>
export declare const saidIn: () => Map<string, string>
