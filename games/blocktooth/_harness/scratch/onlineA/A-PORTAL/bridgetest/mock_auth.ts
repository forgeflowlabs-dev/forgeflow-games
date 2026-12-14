const T: any = ((window as any).__T = (window as any).__T || {});
T.calls = T.calls || [];
export const addXP = async (u: string, n: number, why: string) => { T.calls.push({ fn: "addXP", u, n, why }); };
export const setOnlineStatus = async (u: string, on: boolean, slug?: string | null) => { T.calls.push({ fn: "setOnlineStatus", u, on, slug }); };
export const submitScore = async (u: string, g: number, s: number) => { T.calls.push({ fn: "submitScore", u, g, s }); };
export const addRecentlyPlayed = (slug: string) => { T.calls.push({ fn: "addRecentlyPlayed", slug }); };
export const getCurrentSeasonWeek = () => "2026-W40";
export const getProfile = async (u: string) => ({ id: u, username: "tester_" + u, avatar_url: null, xp: 260 });
export const getLevelFromXP = (xp: number) => (xp >= 250 ? 3 : xp >= 100 ? 2 : 1);
