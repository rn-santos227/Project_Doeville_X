export const el = <T extends HTMLElement>(id: string) => document.getElementById(`paint-${id}`) as T;
export const input = (id: string) => el<HTMLInputElement>(id);
export const button = (id: string) => el<HTMLButtonElement>(id);
