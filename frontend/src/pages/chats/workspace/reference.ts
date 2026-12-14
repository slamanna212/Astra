import { createContext } from 'react';
export const Reference = createContext<null | ((text: string) => void)>(null);
