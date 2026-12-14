import { createContext } from 'react';
export const CitationScope = createContext<((href:string)=>{label:string;open:()=>void}|undefined) | null>(null);
